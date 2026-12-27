"""HPC-Lab portal resources. Only the server chooses the authenticated Unix identity."""
import datetime as dt
import grp
import json
import os
import pwd
import re
import secrets
import subprocess
import threading
import urllib.request

_ENV = dict(PATH='/usr/local/bin:/usr/bin:/bin', HOME='/home/trainee',
            USER='trainee', LOGNAME='trainee', LC_ALL='C.UTF-8', TZ='UTC')
_GROUPS = {'brain': 128, 'signal': 96}
_KINDS = ('cpu', 'gpu', 'ai')
_LOCKS = {g: threading.Lock() for g in _GROUPS}
_VERSION = r'[0-9]{8}T[0-9]{12}Z'
_NAMES = ','.join('portal-' + k for k in _KINDS)


def _role(user):
    if type(user) is not str or not re.fullmatch(r'(brain|signal)0[1-9]', user):
        raise ValueError('未知实验账号')
    group = user[:-2]
    try:
        account = pwd.getpwnam(user)
        allowed = user in grp.getgrnam('lab-' + group).gr_mem
    except KeyError:
        raise ValueError('账号尚未在 Linux 开通') from None
    if not allowed or account.pw_uid < 1000 or account.pw_dir != '/home/' + user:
        raise ValueError('当前账号未获本课题组授权')
    return group


def _number(value, lo, hi, name):
    if type(value) is not int or not lo <= value <= hi:
        raise ValueError(f'{name}须为 {lo} 至 {hi} 的整数')


def _run(*argv, timeout=14):
    try:
        proc = subprocess.run(argv, cwd='/', env=_ENV, stdin=subprocess.DEVNULL,
                              capture_output=True, encoding='utf-8', errors='replace', timeout=timeout)
    except subprocess.TimeoutExpired:
        raise RuntimeError('操作超时，请先刷新检查实际结果，避免重复执行') from None
    except OSError:
        raise RuntimeError('实验命令不可用，请检查本机服务') from None
    if proc.returncode:
        reason = (proc.stderr or proc.stdout).strip().splitlines()
        message = reason[-1][:220] if reason else '服务暂不可用'
        raise RuntimeError(f'{os.path.basename(argv[0])} 操作失败，请核对权限、配额与服务。{message}')
    return proc.stdout.strip()


def _as(user, *argv, timeout=20):
    return _run('/usr/local/bin/lab-as', user, *argv, timeout=timeout)


def _json(*args):
    try:
        return json.loads(_run(*args, timeout=5))
    except (ValueError, RuntimeError):
        return {}


def overview():
    """Report missing telemetry as null instead of a zero quota or a healthy sensor."""
    nodes = []
    limits = {}
    try:
        for row in _run('/usr/bin/sinfo', '-Nh', '-o', '%N|%T|%C|%G').splitlines():
            name, state, cpus, gres = row.split('|')
            nodes.append(dict(name=name, state=state, cpus=cpus, gres='–' if gres == '(null)' else gres))
        for row in _run('/usr/bin/sacctmgr', '-nP', 'show', 'assoc', 'where', 'cluster=hpc-lab',
                        'format=Account,User,GrpTRES').splitlines():
            g, user, tres = row.split('|')
            m = re.search(r'(?:^|,)cpu=([0-9]+)(?:,|$)', tres)
            if g in _GROUPS and not user and m:
                limits[g] = int(m[1])
    except (RuntimeError, ValueError):
        pass
    status = _json('/usr/local/bin/lab-gpu', 'json')
    storage = _json('/usr/local/bin/lab-storage', 'json')
    ai = _json('/usr/local/bin/lab-ai', 'json')
    services = {k: int(bool(status.get('services', {}).get(k))) for k in ('ollama', 'webui', 'gateway')}
    services['nfs'] = int(bool(storage.get('nfs_up')))
    groups = {}
    for g in _GROUPS:
        disk = storage.get('quota', {}).get(g, {})
        # The exporter snapshot can predate a just-approved XFS quota.
        try:
            current = _run('/usr/local/bin/lab-storage','quota',g)
            pair = re.search(r'used_KiB\s+(\d+)\s+hard_MiB\s+(\d+)',current)
            if pair:disk=dict(used=int(pair[1])*1024,limit=int(pair[2])*1048576)
        except RuntimeError:pass
        meter = ai.get('groups', {}).get(g, {})
        groups[g] = dict(cpu=limits.get(g),
                         storage_mib=disk['limit'] // 1048576 if 'limit' in disk else None,
                         used_mib=round(disk['used'] / 1048576, 3) if 'used' in disk else None,
                         tokens=meter.get('quota'), used_tokens=meter.get('tokens'))
    try:
        url = 'http://127.0.0.1:19093/api/v2/alerts?active=true&silenced=false&inhibited=false'
        with urllib.request.urlopen(url, timeout=2) as response:
            alerts = len(json.load(response))
    except (OSError, ValueError):
        alerts = None
    return dict(nodes=nodes, services=services, gpu=status.get('gpu') or {}, groups=groups, alerts=alerts)


# Fixed script goes to sbatch over stdin. User text never becomes executable source,
# a Slurm option, a path, or part of the recorded submit command.
_BATCH = """#!/usr/bin/python3 -I
import os, time, math, subprocess
env=os.environ
kind=env['PORTAL_KIND']
seconds=int(env['PORTAL_SECONDS'])
print('Slurm',env['SLURM_JOB_ID'],env.get('SLURMD_NODENAME'),kind,'CPU',env.get('SLURM_CPUS_PER_TASK'),flush=True)
if kind=='ai':
    prompt=env.pop('PORTAL_PROMPT')
    binary='/usr/local/bin/lab-ai'
    os.execv(binary,[binary,'ask',prompt,'--max-tokens','96'])
deadline=time.monotonic()+seconds
if kind=='gpu':
    binary='/usr/local/bin/nvidia-smi'
    for sample in range(2):
        subprocess.run([binary,'--id=0','--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu','--format=csv'],check=True)
        if not sample: time.sleep(max(0,deadline-time.monotonic()))
else:
    sample=[10.,12.,11.,15.,18.,14.,13.,19.]
    avg=sum(sample)/len(sample)
    rms=math.sqrt(sum(x*x for x in sample)/len(sample))
    print('Synthetic data, n =',len(sample),'mean =',avg,'RMS =',round(rms,4),flush=True)
    time.sleep(max(0,deadline-time.monotonic()))
print('PASS portal-'+kind)
"""

_QUEUE = """
import os,stat,subprocess,sys
kind,cpus,seconds,prompt,script=sys.argv[1:]
os.umask(0o077)
user=os.environ['USER']
root='/home/'+user+'/.portal-jobs'
os.makedirs(root,mode=0o700,exist_ok=True)
info=os.lstat(root)
if not stat.S_ISDIR(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode&0o077:
    sys.exit('日志目录权限异常')
cmd=['/usr/bin/sbatch','--parsable','--partition=lab','--account='+user[:-2],
     '--job-name=portal-'+kind,'-N1','-n1','--cpus-per-task='+cpus,'--time=5' if kind=='ai' else '--time=4',
     '--chdir='+root,'--output='+root+'/%j.log','--open-mode=truncate']
if kind in ('gpu','ai'):cmd+=['--gres=gpu:1','--licenses=ollama:1']
env=dict(os.environ,PORTAL_KIND=kind,PORTAL_SECONDS=seconds,PORTAL_PROMPT=prompt,SLURM_UMASK='0077')
sys.exit(subprocess.run(cmd,input=script.encode(),env=env).returncode)
"""


def submit(user, kind, cpus, seconds, prompt):
    group = _role(user)
    if kind not in _KINDS:
        raise ValueError('只提供 CPU、GPU 检查和 AI 推理模板')
    _number(cpus, 1, 2, 'CPU')
    _number(seconds, 5, 90, '时长')
    if group == 'signal' and cpus > 1:
        raise ValueError('signalq 规定单作业最多申请 1 个 CPU')
    if kind == 'ai':
        if (type(prompt) is not str or not prompt.strip() or len(prompt) > 300
                or any(not c.isprintable() and c not in '\r\n\t' for c in prompt)):
            raise ValueError('请输入 1 至 300 字的合成教学问题')
    else:
        prompt = ''
    result = _as(user, '/usr/bin/python3', '-I', '-c', _QUEUE, kind, str(cpus), str(seconds), prompt, _BATCH)
    jobid = result.partition(';')[0]
    if not re.fullmatch(r'[1-9][0-9]{0,8}', jobid):
        raise RuntimeError('未取得有效作业号，请先刷新队列核对提交状态')
    return jobid


def jobs(users):
    allowed = {user: _role(user) for user in users}
    if not allowed:
        return []
    data = _run('/usr/bin/sacct', '-nPX', '-S', 'now-7days', '-u', ','.join(sorted(allowed)),
                '--name=' + _NAMES, '-o', 'JobIDRaw,User,Account,JobName,State,Elapsed,NodeList')
    result = {}

    def accept(fields, actor=None):
        if len(fields) != 7:
            return
        jobid, user, group, name, state, elapsed, node = fields
        if (actor is not None and user != actor) or allowed.get(user) != group:
            return
        if not re.fullmatch(r'[1-9][0-9]{0,8}', jobid) or name not in _NAMES.split(',') or not state.strip():
            return
        if elapsed.count(':') == 1:
            elapsed = '00:' + elapsed.zfill(5)
        result[jobid] = dict(id=jobid, user=user, group=group, kind=name[7:],
                             state=state.split()[0], elapsed=elapsed, node=node.strip() or '–')

    for line in data.splitlines():
        accept(line.split('|'))

    # The controller sees submissions and completions before SlurmDBD. PrivateData=jobs
    # requires a separate query under each authorized UID, including for group views.
    cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=7)).strftime('%Y-%m-%dT%H:%M:%S')
    for actor in allowed:
        try:
            queue = _as(actor, '/usr/bin/squeue', '-h', '--states=all', '--user=' + actor,
                        '--name=' + _NAMES, '-o', '%i|%u|%a|%j|%T|%M|%N|%V', timeout=4)
        except RuntimeError:
            # Preserve the account ledger if the controller is briefly unavailable.
            continue
        for line in queue.splitlines():
            fields = line.split('|')
            if len(fields) == 8 and re.fullmatch(r'[0-9-]{10}T[0-9:]{8}', fields[7]) and fields[7] >= cutoff:
                accept(fields[:7], actor)
    return sorted(result.values(), key=lambda j: int(j['id']), reverse=True)


def _owned(user, jobid):
    if type(jobid) is not str or not re.fullmatch(r'[1-9][0-9]{0,8}', jobid):
        raise ValueError('作业号无效')
    for job in jobs([user]):
        if job['id'] == jobid:
            return job
    raise ValueError('未找到本人近 7 天的平台作业，请核对账号或稍后刷新')


_READ = """
import os,stat,sys
d=os.open('.portal-jobs',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
try:
    f=os.open(sys.argv[1]+'.log',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_NOCTTY,dir_fd=d)
except FileNotFoundError:
    sys.exit('作业尚未写出日志')
st=os.fstat(f)
if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_nlink!=1:
    sys.exit('拒绝读取异常日志')
os.lseek(f,max(0,st.st_size-32768),os.SEEK_SET)
sys.stdout.buffer.write(os.read(f,32768))
"""


def output(user, jobid):
    job = _owned(user, jobid)
    if job['state'] == 'PENDING':
        return '排队中，尚未生成日志。'
    return _as(user, '/usr/bin/python3', '-I', '-c', _READ, jobid) or '日志暂时为空，请稍后刷新。'


def cancel(user, jobid):
    job = _owned(user, jobid)
    if job['state'] not in ('PENDING', 'RUNNING', 'SUSPENDED', 'CONFIGURING'):
        raise ValueError('当前作业状态不可取消')
    _as(user, '/usr/bin/scancel', jobid)
    return f'已向 Slurm 发送作业 {jobid} 的取消请求，请刷新核对最终状态。'


# Never accept a browser-supplied path for creation, enumeration or destination.
_FILES = r"""
import os,grp,pwd,json,stat,sys
group,create=sys.argv[1:]
flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW
if not os.path.ismount('/shared'):sys.exit('NFS 未挂载')
gid=grp.getgrnam('lab-'+group).gr_gid
root=os.open('/shared/'+group,flags)
if os.fstat(root).st_gid!=gid:sys.exit('项目目录不匹配')
items=[]
for category in ('raw','derived','release'):
    d=os.open(category,flags,dir_fd=root)
    if os.fstat(d).st_gid!=gid:sys.exit('目录组别不匹配')
    if create and category=='raw':
        fd=os.open(create,os.O_CREAT|os.O_WRONLY|os.O_EXCL|os.O_NOFOLLOW,0o640,dir_fd=d)
        with os.fdopen(fd,'wb') as f:
            f.write(('sample,synthetic_value\n' + ''.join(f'S{i:02d},{(i*i+7)%29}\n' for i in range(1,13))).encode())
            f.flush()
            os.fsync(f.fileno())
    for name in os.listdir(d):
        if name.startswith('.') or not name.isprintable():continue
        try:
            st=os.stat(name,dir_fd=d,follow_symlinks=False)
            if not stat.S_ISREG(st.st_mode) or st.st_gid!=gid or st.st_nlink!=1:continue
            path=category+'/'+name
            items.append(dict(id=path,name=path,size=st.st_size,owner=pwd.getpwuid(st.st_uid).pw_name))
        except (FileNotFoundError,KeyError):continue
    os.close(d)
print(json.dumps(items))
"""


def _catalog(user, *args):
    rows = _as(user, '/usr/local/bin/lab-catalog', *args, timeout=45)
    return {item['path']: item for item in (json.loads(line) for line in rows.splitlines()
            if line.startswith('{')) if item.get('project') == user[:-2] and 'path' in item}


def _versions(group):
    versions = []
    for row in _run('/usr/local/bin/lab-backup', 'list', group, timeout=35).splitlines():
        fields = row.split()
        if len(fields) == 11 and fields[:2] == ['VERSION', group] and re.fullmatch(_VERSION, fields[2]):
            _, _, version, kind, date, _, count, _, size, _, _ = fields
            label = '手动' if kind == 'manual' else '自动'
            versions.append(dict(id=version, name=f'{label} {date} · {count} 份文件', size=int(size), owner=group))
    return sorted(versions, key=lambda v: v['id'], reverse=True)


def _stamp():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ') + '-' + secrets.token_hex(4)


def _file_list(user, name=''):
    items = json.loads(_as(user, '/usr/bin/python3', '-I', '-c', _FILES, user[:-2], name))
    if name:
        _catalog(user, 'add', 'raw/' + name, '--title', '平台合成样本', '--note', '仅含合成教学数值')
    catalog = _catalog(user, 'list')
    for item in items:
        meta = catalog.get(item['name'], {})
        item.update(sha256=meta.get('sha256'), title=meta.get('title'))
    return sorted(items, key=lambda r: (r['owner'] == user, r['name']), reverse=True)


def storage(user, action, ref=''):
    group = _role(user)
    if action not in ('list', 'create', 'backup', 'versions', 'verify', 'restore') or type(ref) is not str:
        raise ValueError('不支持的存储操作')
    if len(ref) > 150 or (ref and action not in ('verify', 'restore')):
        raise ValueError('备份引用无效')
    with _LOCKS[group]:
        if action in ('list', 'create'):
            name = f'portal-{user}-{_stamp()}.csv' if action == 'create' else ''
            items = _file_list(user, name)
            message = (f'已创建并编目 raw/{name}' if name else
                       f'/shared/{group} 下共 {len(items)} 份文件，已编目 {sum(bool(i["sha256"]) for i in items)} 份。')
            return dict(items=items, message=message)
        if action == 'backup':
            response = _run('/usr/local/bin/lab-backup', 'run', group, timeout=175)
            result = re.search(r'^VERSION \S+ (\S+) ', response, re.M)
            if not result:
                raise RuntimeError('备份返回格式异常，请刷新版本列表')
            return dict(items=_versions(group), message='手动备份已完成 ' + result[1], version=result[1])
        versions = _versions(group)
        if action == 'versions':
            return dict(items=versions, message=f'当前课题组共 {len(versions)} 个备份版本。')
        version, sep, path = ref.partition('|')
        if not version and not sep and versions:
            version = versions[0]['id']
        if not any(v['id'] == version for v in versions):
            raise ValueError('请选择本组仍保留的备份版本')
        if action == 'verify':
            if sep:
                raise ValueError('版本校验只需版本号')
            result = _run('/usr/local/bin/lab-backup', 'verify', group, version, timeout=175)
            if 'SHA256 VERIFIED' not in result:
                raise RuntimeError('未获得完整性校验结果')
            return dict(items=versions, message=f'备份 {version} 的 SHA-256 校验通过。', version=version)
        # Catalog records survive accidental deletion. Never overwrite the source.
        pattern = re.compile(r'raw/portal-' + user + '-(' + _VERSION + r')-[a-f0-9]{8}\.csv')
        catalog = _catalog(user, 'list')
        candidates = [p for p, row in catalog.items() if (match := pattern.fullmatch(p))
                      and match[1] <= version and row.get('registered_by') == user]
        if not sep:
            path = max(candidates, default='')
        if path not in candidates:
            raise ValueError('请选择本人创建合成样本后的备份版本')
        dest = f'raw/restored-{user}-{_stamp()}.csv'
        result = _run('/usr/local/bin/lab-backup', 'restore', group, version, path, dest, timeout=175)
        if 'SHA256 ' + catalog[path]['sha256'] not in result:
            raise RuntimeError('恢复副本与原始编目校验值不符，请人工核对 ' + dest)
        _catalog(user, 'add', dest, '--title', '合成样本恢复副本', '--note', version + ' ' + path)
        _catalog(user, 'verify', dest)
        return dict(items=_file_list(user), message=f'已恢复 {path} 至 {dest} 并校验 SHA-256，原件不变。',
                    version=version, restored=dest)


def set_quota(group, resource, value):
    """Administrative route only. Each existing broker enforces live usage limits."""
    if type(group) is not str or group not in _GROUPS:
        raise ValueError('无效课题组')
    if resource == 'cpu':
        _number(value, 1, 4, 'CPU 配额')
        cmd = ('/usr/local/bin/lab-admin', 'quota')
    elif resource == 'storage':
        _number(value, 32, _GROUPS[group], '存储配额 MiB')
        cmd = ('/usr/local/bin/lab-storage', 'set-quota')
    elif resource == 'tokens':
        _number(value, 0, 10000000, '月度令牌配额')
        cmd = ('/usr/local/bin/lab-ai', 'set-quota')
    else:
        raise ValueError('无效资源类型')
    with _LOCKS[group]:
        _run(*cmd, group, str(value), timeout=45)
        return f'已更新 {group} 的 {resource} 配额为 {value}。'
