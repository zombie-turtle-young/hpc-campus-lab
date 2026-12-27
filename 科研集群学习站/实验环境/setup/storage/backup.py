#!/usr/bin/python3 -I
"""HPC-Lab, local XFS -> private version copies. The broker never accepts paths to roots."""
import base64
import contextlib
import datetime as dt
import errno
import fcntl
import functools
import grp
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import sqlite3
import stat
import sys
import tempfile
import time


VOLUME = Path('/srv/hpc-storage')
BASE = Path('/var/lib/hpc-storage')
CATALOG = BASE / 'catalog'
VAULT = BASE / 'backups'
STATE = VAULT / 'status.json'
LOG = VAULT / 'audit.jsonl'
CATEGORIES = ('raw', 'derived', 'release')
MIB = 1024 * 1024
QUOTA = {'brain': 128 * MIB, 'signal': 96 * MIB}
PER_GROUP = 512 * MIB
MAX_DB = 32 * MIB
MAX_PATHS = 4096
RETAIN = {'manual': 10, 'auto': 8}
INTERVAL = 300
VERSION = re.compile(r'[0-9]{8}T[0-9]{12}Z\Z')
PRIVATE = os.O_NOFOLLOW | os.O_CLOEXEC
DIR = os.O_RDONLY | os.O_DIRECTORY | PRIVATE
READ = os.O_RDONLY | os.O_NONBLOCK | PRIVATE
ACL = 'system.posix_acl_access'
NO_ACL = {errno.ENODATA, errno.EOPNOTSUPP}
FMT = 'hpc-lab-backup-1'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def utc(epoch):
    return dt.datetime.fromtimestamp(epoch, dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def version_id():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')


def components(path):
    """Only independent POSIX components, never resolve '..' or duplicate slashes."""
    require(type(path) is str and 1 <= len(path.encode('utf-8')) <= 1024, '文件路径长度无效')
    names = path.split('/')
    require(2 <= len(names) <= 16 and names[0] in CATEGORIES, '路径应从 raw/、derived/ 或 release/ 开始')
    for name in names:
        require(name not in ('', '.', '..') and name.isprintable() and '\\' not in name
                and len(name.encode('utf-8')) <= 255, '文件名包含非法路径分量')
    return names


@functools.lru_cache(maxsize=2)
def ids(group):
    return (grp.getgrnam('lab-' + group).gr_gid,
            {entry.pw_uid: entry.pw_name for entry in pwd.getpwall()
             if entry.pw_name[:-2] in QUOTA and entry.pw_name[-2:] in ('01','02','03','04','05','06','07','08','09')
             and (entry.pw_name[-2:] in ('01','02') or Path('/etc/hpc-portal/members',entry.pw_name).is_file())})


def check_member(group, uid, gid, mode):
    expected, users = ids(group)
    require(uid in users and uid >= 1000 and gid == expected,
            '文件属主或组与项目不匹配，请人工复核')
    require(0 <= mode <= 0o777, '不支持含特殊权限位的文件')


def check_restore_owner(group, record):
    gid, users = ids(group)
    name = users[record['uid']]
    account = pwd.getpwnam(name)
    require(account.pw_uid == record['uid'] and gid == record['gid']
            and gid in os.getgrouplist(name, account.pw_gid),
            '原属主已不具备该组资格。请先核实协作授权，无法直接恢复')


def private_directory(path):
    path.mkdir(mode=0o700, exist_ok=True)
    st = path.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and st.st_mode & 0o077 == 0,
            '备份目录必须是 root 专用的 0700 目录')


@contextlib.contextmanager
def opened(name, flags, at=None):
    fd = os.open(name, flags, dir_fd=at)
    try:
        yield fd
    finally:
        os.close(fd)


@contextlib.contextmanager
def locked(path):
    with opened(path, DIR) as fd:
        deadline = time.monotonic() + 8
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise TimeoutError('备份或编目正忙，请稍后重试')
                time.sleep(.1)
        yield fd


def sync_dir(path):
    with opened(path, DIR) as fd:
        os.fsync(fd)


def check_mount():
    # A missing mount must not turn into a successful empty backup.
    with open('/proc/self/mountinfo', encoding='utf-8') as stream:
        rows = [r.split(' - ', 1) for r in stream if r.split()[4] == str(VOLUME)]
    require(rows and rows[-1][1].split()[0] == 'xfs', '未找到实验 XFS 挂载，停止备份或恢复')
    major, minor = map(int, rows[-1][0].split()[2].split(':'))
    return os.makedev(major, minor)


@contextlib.contextmanager
def source_root(group):
    volume_dev = check_mount()
    with opened(VOLUME, DIR) as base, opened(group, DIR, base) as root:
        st = os.fstat(root)
        gid, _ = ids(group)
        require(st.st_dev == volume_dev and st.st_uid == 0 and st.st_gid == gid
                and st.st_mode & 0o022 == 0, '项目根目录权限或挂载异常')
        yield root


def identity(st):
    return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns,
            st.st_uid, st.st_gid, st.st_mode, st.st_nlink)


def acl_of(fd):
    try:
        return base64.b64encode(os.getxattr(fd, ACL)).decode('ascii')
    except OSError as exc:
        if exc.errno not in NO_ACL:
            raise
        return ''


def acl_to(fd, value):
    if value:
        os.setxattr(fd, ACL, base64.b64decode(value, validate=True))
    else:
        try:
            os.removexattr(fd, ACL)
        except OSError as exc:
            if exc.errno not in NO_ACL:
                raise


def digest(fd, size, output=None):
    """Hash exactly size bytes, optionally streaming into an independent inode."""
    h = hashlib.sha256()
    remaining = size
    while remaining:
        buf = os.read(fd, min(remaining, MIB))
        require(buf, '读取过程中内容发生变化')
        h.update(buf)
        remaining -= len(buf)
        if output is not None:
            view = memoryview(buf)
            while view:
                written = os.write(output, view)
                require(written > 0, '写入未完成')
                view = view[written:]
    require(not os.read(fd, 1), '读取过程中大小发生变化')
    return h.hexdigest()


def regular(st):
    return stat.S_ISREG(st.st_mode) and st.st_nlink == 1


def inventory(root, group, stage=None):
    """Traverse by descriptor. Ignore no links, sockets or devices: fail the version."""
    result, stamp = [], {}
    initial, total = os.fstat(root), 0

    def walk(parent, prefix):
        nonlocal total
        names = CATEGORIES if not prefix else sorted(os.listdir(parent))
        before = identity(os.fstat(parent))
        for name in names:
            require(len(stamp) < MAX_PATHS, '单组目录和文件总数超过教学上限')
            path = prefix + name
            if prefix:
                components(path)
            st = os.stat(name, dir_fd=parent, follow_symlinks=False)
            stamp[path] = identity(st)
            require(st.st_dev == initial.st_dev, '拒绝跨文件系统遍历')
            if stat.S_ISDIR(st.st_mode):
                require(st.st_gid == initial.st_gid, '子目录属组与项目不匹配')
                with opened(name, DIR, parent) as child:
                    require(identity(os.fstat(child)) == stamp[path], '目录在扫描时被替换')
                    walk(child, path+'/')
                continue
            require(prefix and regular(st), '只允许普通单链接文件，检测到链接或特殊文件')
            mode = stat.S_IMODE(st.st_mode)
            check_member(group, st.st_uid, st.st_gid, mode)
            total += st.st_size
            require(total <= QUOTA[group], '超出允许的逻辑备份容量，请检查稀疏文件与配额')
            if stage is None:
                continue
            with opened(name, READ, parent) as fd:
                require(identity(os.fstat(fd)) == stamp[path], '文件在读取前被替换')
                acl = acl_of(fd)
                target = stage / 'payload' / f'{len(result):06d}'
                with target.open('xb', buffering=0) as out:
                    tag = digest(fd, st.st_size, out.fileno())
                    os.fsync(out.fileno())
                require(identity(os.fstat(fd)) == stamp[path], '文件在读取中发生变化')
            result.append(dict(path=path, size=st.st_size, sha256=tag, uid=st.st_uid,
                               gid=st.st_gid, mode=mode, acl=acl, mtime_ns=st.st_mtime_ns))
        require(before == identity(os.fstat(parent)), '目录在扫描时发生变化')

    walk(root, '')
    return stamp, result, total


def db_valid(path):
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1', uri=True)) as db:
        db.execute('PRAGMA trusted_schema=OFF')
        require(db.execute('PRAGMA quick_check').fetchall() == [('ok',)], '编目数据库快照校验失败')


def copy_catalog(group, stage):
    source = CATALOG / group / 'catalog.sqlite3'
    try:
        st = source.lstat()
    except FileNotFoundError:
        return None
    require(regular(st) and st.st_uid == pwd.getpwnam('hpccatalog').pw_uid
            and st.st_size <= MAX_DB, '编目库身份、类型或大小异常')
    target = stage / 'catalog.sqlite3'
    with contextlib.closing(sqlite3.connect(source.as_uri()+'?mode=ro', uri=True, timeout=2)) as src:
        src.execute('PRAGMA trusted_schema=OFF')
        with contextlib.closing(sqlite3.connect(target)) as dst:
            src.backup(dst)
    size = target.stat().st_size
    require(size <= MAX_DB, '编目快照超出 32 MiB 教学上限')
    with opened(target, os.O_RDWR | PRIVATE) as fd:
        os.fsync(fd)
        return dict(size=size, sha256=digest(fd, size))


def raw_json(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))+'\n').encode()


def new_file(path, data):
    with path.open('xb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


def atomic_update(path, value):
    fd, tmp = tempfile.mkstemp(prefix='.state-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(raw_json(value))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        sync_dir(path.parent)
    finally:
        Path(tmp).unlink(missing_ok=True)


def read_bytes(path, limit):
    with opened(path, READ) as fd:
        st = os.fstat(fd)
        require(regular(st) and st.st_uid == 0 and st.st_size <= limit,
                '备份文件类型、大小或属主异常')
        with os.fdopen(os.dup(fd), 'rb') as src:
            return src.read(limit + 1)


def manifest(folder, group, version):
    require(VERSION.fullmatch(version), '版本编号无效')
    st = folder.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0, '版本目录异常')
    raw = read_bytes(folder/'manifest.json', 12*MIB)
    require(hashlib.sha256(raw).hexdigest().encode() == read_bytes(folder/'manifest.sha256', 66).strip(),
            '清单校验未通过')
    m = json.loads(raw)
    require(m['schema'] == FMT and m['version'] == version and m['group'] == group
            and m['kind'] in RETAIN and len(m['files']) <= MAX_PATHS,
            '版本、项目或清单格式不匹配')
    return m


def checked_copy(folder, record, name, output=None):
    size = record['size']
    require(type(size) is int and 0 <= size <= max(QUOTA.values()), '无效的备份文件大小')
    with opened(folder / name, READ) as fd:
        data = os.fstat(fd)
        require(regular(data) and data.st_uid == 0 and data.st_size == size
                and digest(fd, size, output) == record['sha256'], '备份文件校验失败')


def verify(folder, group, version):
    m = manifest(folder, group, version)
    payload = folder/'payload'
    st = payload.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0, '载荷目录异常')
    expected = {'manifest.json', 'manifest.sha256', 'payload'}
    if m['catalog'] is not None:
        expected.add('catalog.sqlite3')
        checked_copy(folder, m['catalog'], 'catalog.sqlite3')
        db_valid(folder/'catalog.sqlite3')
    require(set(os.listdir(folder)) == expected, '快照目录文件不符')
    require(set(os.listdir(payload)) == {f'{i:06d}' for i in range(len(m['files']))},
            '快照载荷缺失或多出文件')
    paths = set()
    total = 0
    for index, entry in enumerate(m['files']):
        name = entry['path']
        components(name)
        require(name not in paths, '快照中存在重复路径')
        paths.add(name)
        check_member(group, entry['uid'], entry['gid'], entry['mode'])
        base64.b64decode(entry['acl'], validate=True)
        checked_copy(payload, entry, f'{index:06d}')
        total += entry['size']
    require(total == m['bytes'] and total <= QUOTA[group], '快照容量不符')
    return m


def restore(group, version, path, destination):
    components(path)
    names = components(destination)
    require(names[0] == path.split('/')[0], '恢复副本须保留原数据分类')
    folder = VAULT / group / version
    m = verify(folder, group, version)
    matches = [(i, x) for i, x in enumerate(m['files']) if x['path'] == path]
    require(len(matches) == 1, '所选版本中没有该文件')
    index, record = matches[0]
    check_restore_owner(group, record)
    with source_root(group) as root, contextlib.ExitStack() as stack:
        parent = root
        root_stat = os.fstat(root)
        for name in names[:-1]:
            parent = stack.enter_context(opened(name, DIR, parent))
            st = os.fstat(parent)
            require(st.st_dev == root_stat.st_dev and st.st_gid == root_stat.st_gid,
                    '目标目录不属于本项目')
        leaf = names[-1]
        try:
            os.stat(leaf, dir_fd=parent, follow_symlinks=False)
        except FileNotFoundError:
            pass
        else:
            raise FileExistsError('目标已存在。请先隔离原件或指定同分类的新文件名')
        # XFS O_TMPFILE inherits the project ID. Publish only after all checks.
        fd = os.open('.', os.O_TMPFILE | os.O_RDWR | os.O_CLOEXEC, 0o600, dir_fd=parent)
        try:
            checked_copy(folder/'payload', record, f'{index:06d}', fd)
            os.lseek(fd, 0, os.SEEK_SET)
            require(digest(fd, record['size']) == record['sha256'], '恢复目标回读失败')
            os.fchown(fd, record['uid'], record['gid'])
            acl_to(fd, record['acl'])
            os.fchmod(fd, record['mode'])
            os.utime(fd, ns=(record['mtime_ns'], record['mtime_ns']))
            os.fsync(fd)
            st = os.fstat(fd)
            require(st.st_nlink == 0 and st.st_uid == record['uid'] and st.st_gid == record['gid']
                    and stat.S_IMODE(st.st_mode) == record['mode'] and acl_of(fd) == record['acl'],
                    '恢复权限复核失败')
            # Revalidate the path against the held directory before linking.
            check = root
            for part in names[:-1]:
                check = stack.enter_context(opened(part, DIR, check))
            require(os.path.samestat(os.fstat(parent), os.fstat(check)), '恢复目录发生变化')
            check_restore_owner(group, record)
            os.link(f'/proc/self/fd/{fd}', leaf, dst_dir_fd=parent, follow_symlinks=True)
            os.fsync(parent)
        finally:
            os.close(fd)
    return record['sha256']


def versions(group):
    path = VAULT / group
    return [manifest(p, group, p.name) for p in sorted(path.iterdir(), reverse=True)
            if VERSION.fullmatch(p.name)]


def footprint(folder):
    # Filesystem blocks include small files and the catalog. No followed links.
    return sum(p.lstat().st_blocks * 512 for p in (folder, *folder.rglob('*')))


def trim(group, records):
    path = VAULT / group
    seen = set()
    keep = set()
    used = 0
    counts = {k: 0 for k in RETAIN}
    # Preserve the newest verified copy of each kind even under space pressure.
    for first in (True, False):
        for m in records:
            kind, v = m['kind'], m['version']
            if first and kind in seen or not first and v in keep:
                continue
            if counts[kind] >= RETAIN[kind]:
                continue
            size = footprint(path/v)
            if not first and used + size > PER_GROUP:
                continue
            keep.add(v)
            counts[kind] += 1
            used += size
            seen.add(kind)
    removed = []
    for m in records:
        version = m['version']
        if version not in keep:
            require(VERSION.fullmatch(version), '无效轮转对象')
            target = path / version
            retired = path / ('.retired-' + version)
            target.rename(retired)
            shutil.rmtree(retired)
            removed.append(version)
    sync_dir(path)
    return removed


def create(group, kind):
    version = version_id()
    path = VAULT / group
    for orphan in path.iterdir():
        if re.fullmatch(r'\.(?:pending|retired)-[0-9]{8}T[0-9]{12}Z', orphan.name):
            st = orphan.lstat()
            require(st.st_uid == 0 and stat.S_ISDIR(st.st_mode), '不安全的临时目录')
            shutil.rmtree(orphan)
    require(shutil.disk_usage(path).free > 256*MIB + QUOTA[group] + MAX_DB + 32*MIB,
            '本机备份库剩余空间不足。旧版本已保留')
    old = versions(group)
    require(not any(v['version'] == version for v in old), '版本冲突，请稍后重试')
    target = path / version
    stage = path / ('.pending-' + version)
    stage.mkdir(mode=0o700)
    try:
        (stage/'payload').mkdir(mode=0o700)
        with locked(CATALOG / group), source_root(group) as root:
            before, entries, size = inventory(root, group, stage)
            catalog = copy_catalog(group, stage)
            after, _, _ = inventory(root, group)
            require(before == after, '复制期间文件清单发生变化，请暂停写入并重试')
        now = int(time.time())
        meta = dict(schema=FMT, group=group, kind=kind, version=version, created_epoch=now,
                    created_utc=utc(now), catalog=catalog, files=entries, bytes=size)
        raw = raw_json(meta)
        new_file(stage/'manifest.json', raw)
        new_file(stage/'manifest.sha256', hashlib.sha256(raw).hexdigest().encode()+b'\n')
        sync_dir(stage/'payload')
        sync_dir(stage)
        verify(stage, group, version)
        stage.rename(target)
        sync_dir(path)
    finally:
        if stage.exists():
            shutil.rmtree(stage)
    removed = trim(group, [meta, *old])
    return meta, removed


def audit(action, group, result, **fields):
    item = dict(utc=utc(time.time()), action=action, group=group, result=result, **fields)
    if LOG.exists() and LOG.lstat().st_size > 2*MIB:
        LOG.replace(VAULT/'audit.jsonl.1')
    fd = os.open(LOG, os.O_WRONLY | os.O_APPEND | os.O_CREAT | PRIVATE, 0o600)
    with os.fdopen(fd, 'ab') as f:
        f.write(raw_json(item))
        f.flush()
        os.fsync(f.fileno())


def initial_status():
    return dict(interval_seconds=INTERVAL, retention=RETAIN, max_bytes_per_group=PER_GROUP,
                groups={g: dict(versions=0, latest=None, latest_utc=None, last_auto_utc=None,
                                last_auto_epoch=0, last_success_epoch=0, last_verify_epoch=0,
                                last_result='none', last_error='', bytes=0, files=0, catalog=False)
                        for g in QUOTA})


def status():
    if not STATE.exists():
        return initial_status()
    return json.loads(read_bytes(STATE, 128*1024))


def refresh(group, row):
    records = versions(group)
    row['versions'] = len(records)
    if records:
        latest = records[0]
        row.update(latest=latest['version'], latest_utc=latest['created_utc'],
                   last_success_epoch=latest['created_epoch'], bytes=latest['bytes'],
                   files=len(latest['files']), catalog=latest['catalog'] is not None)
        auto = next((m for m in records if m['kind']=='auto'), None)
        row.update(last_auto_utc=auto['created_utc'] if auto else None,
                   last_auto_epoch=auto['created_epoch'] if auto else 0)
    else:
        row.update(initial_status()['groups'][group])


def print_status(state):
    print('INTERVAL_SECONDS', INTERVAL, 'MANUAL_MAX', RETAIN['manual'], 'AUTO_MAX', RETAIN['auto'])
    print('GROUP VERSIONS LATEST LAST_AUTO_UTC LAST_RESULT FILES BYTES CATALOG')
    for group, s in state['groups'].items():
        print(group, s['versions'], s['latest'] or '-', s['last_auto_utc'] or '-',
              s['last_result'], s['files'], s['bytes'], 'yes' if s['catalog'] else 'no')
        if s['last_error']:
            print('ERROR', group, s['last_error'])


def summary(meta):
    print('VERSION', meta['group'], meta['version'], meta['kind'], meta['created_utc'],
          'FILES', len(meta['files']), 'BYTES', meta['bytes'],
          'CATALOG', 'yes' if meta['catalog'] else 'no')


def execute(action, group, args, state):
    row = state['groups'][group]
    if action=='list':
        for meta in versions(group):
            summary(meta)
        return
    if action=='tick' and 0 <= time.time()-row['last_auto_epoch'] < INTERVAL:
        return
    detail = {}
    try:
        if action in ('run','tick'):
            meta, removed = create(group, 'auto' if action=='tick' else 'manual')
            detail.update(version=meta['version'], rotated=removed)
            refresh(group, row)
            row.update(last_verify_epoch=int(time.time()), last_result='ok', last_error='')
            summary(meta)
            print('SHA256 VERIFIED')
        elif action=='verify':
            version = args[0]
            detail['version'] = version
            meta = verify(VAULT/group/version, group, version)
            row['last_verify_epoch'] = int(time.time())
            summary(meta)
            print('SHA256 VERIFIED')
        elif action=='restore':
            version, path = args[:2]
            new_path = args[2] if len(args)>2 else path
            detail.update(version=version, path=path, destination=new_path)
            digest_hex = restore(group, version, path, new_path)
            detail['sha256'] = digest_hex
            print('RESTORED', group, version, new_path)
            print('SHA256', digest_hex)
        audit(action, group, 'ok', **detail)
    except Exception as exc:
        error = ' '.join(str(exc).split())[:220]
        if action in ('run', 'tick', 'verify'):
            row.update(last_result='error', last_error=error)
        audit(action, group, 'error', reason=error, **detail)
        raise
    finally:
        atomic_update(STATE, state)


def parse(argv):
    usage = ('lab-backup status [--json] | run GROUP | list GROUP | verify GROUP VERSION | '
             'restore GROUP VERSION raw/file [raw/copy]')
    if argv in (['status'], ['status','--json'], ['tick']):
        return argv[0], None, argv[1:]
    require(len(argv)>=2 and argv[1] in QUOTA, usage)
    action, group, *tail = argv
    require(len(tail) in {'run':(0,), 'list':(0,), 'verify':(1,), 'restore':(2,3)}.get(action, ()), usage)
    if tail:
        require(VERSION.fullmatch(tail[0]), '版本号必须取自 lab-backup list GROUP')
    for path in tail[1:]:
        components(path)
    return action, group, tail


def main(argv):
    require(os.geteuid()==0, '请在实训终端中使用 lab-backup')
    os.umask(0o077)
    action, group, args = parse(argv)
    private_directory(VAULT)
    if action=='status':
        data = status()
        if args:
            print(json.dumps(data, ensure_ascii=False))
            return
        print_status(data)
    else:
        with locked(VAULT):
            for g in QUOTA:
                private_directory(VAULT/g)
            state = status()
            if action=='tick':
                failed = []
                for g in QUOTA:
                    try:
                        execute(action, g, args, state)
                    except Exception as exc:
                        failed.append(f'{g} {exc}')
                require(not failed, ' / '.join(failed))
            else:
                execute(action, group, args, state)
    print('PASS backup-'+action)


if __name__=='__main__':
    try:
        main(sys.argv[1:])
    except Exception as error:
        print('BACKUP_ERROR', ' '.join(str(error).split())[:420], file=sys.stderr)
        sys.exit(1)
