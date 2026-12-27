#!/usr/bin/python3 -I
"""Offline HPC classroom. Unix peer credentials bind the actor to a project.
Only the isolated file helper touches the share. Only hpccatalog opens SQLite.
"""
import argparse
import contextlib
import datetime as dt
import errno
import hashlib
import json
import os
from pathlib import Path
import socket
import socketserver
import sqlite3
import stat
import struct
import subprocess as sp
import sys
import time
import unicodedata

BASE = Path('/var/lib/hpc-storage/catalog')
SHARE = Path('/shared')
SOCK = '/run/hpc-lab/catalog.sock'
OWNER = 'hpccatalog'
PROJECTS = ('brain', 'signal')
MEMBERS = {p+'0'+str(i):p for p in PROJECTS for i in range(1,10)}
CATEGORIES = ('raw', 'derived', 'release')
LIMIT = 256
HELP = """从实训终端运行 lab-as brain01 lab-catalog 子命令。
  sample                         创建三份合成样本，保留已有同内容文件
  add raw/demo.txt --title 标题 [--note 说明]
  update raw/demo.txt [--title 新标题] [--note 新说明]
  list | show 相对路径 | history [相对路径] | verify [相对路径]
四个角色只可编目自己课题组的 raw、derived、release 目录。
同一内容重复登记时保留原有元数据。修改内容须经复核后另存新路径。
仅存放教学数据，标题、说明和路径不得含个人或敏感信息。"""


def ensure(ok, message):
    if not ok:
        raise ValueError(message)


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='microseconds').replace('+00:00','Z')


def validate_text(text, limit, empty=False):
    ensure(isinstance(text,str) and len(text)<=limit and (empty or text.strip())
           and all(unicodedata.category(c)[0]!='C' and c not in '\u2028\u2029' for c in text),
           '字段为空、过长或含控制字符')
    return text


def relative(path):
    validate_text(path,220)
    parts=path.split('/')
    ensure(2<=len(parts)<=12 and parts[0] in CATEGORIES and '\\' not in path
           and len(path.encode('utf-8'))<=220 and all(p and p.strip()==p and not p.startswith('.') for p in parts),
           '仅允许 raw/、derived/、release/ 下的项目相对路径，不接受隐藏文件及跨目录路径')
    return path


class Parser(argparse.ArgumentParser):
    def error(self,message):
        raise ValueError('参数错误。用 lab-catalog --help 查看命令格式。')


def parse(args):
    ensure(isinstance(args,list) and 1<=len(args)<=7 and all(type(s)==str for s in args),'命令格式错误')
    op=args[0]
    ensure(op in ('sample','add','update','list','show','history','verify'),'未知子命令')
    a=Parser(add_help=False,allow_abbrev=False)
    if op in ('show','add','update'):
        a.add_argument('path',type=relative)
    elif op in ('history','verify'):
        a.add_argument('path',nargs='?',default=None,type=relative)
    if op in ('add','update'):
        a.add_argument('--title',required=op=='add',type=lambda s:validate_text(s,80))
        a.add_argument('--note',type=lambda s:validate_text(s,240,True))
    out=vars(a.parse_args(args[1:]))
    if op=='update':
        ensure(out['title'] is not None or out['note'] is not None,'请指定需要更新的字段')
    return {'op':op,**out}


def examples(project):
    return {
        'raw/demo.txt':f'HPC-Lab synthetic numbers\nproject={project}\nvalues=10,20,30\n'.encode(),
        'derived/demo-summary.txt':f'HPC-Lab synthetic summary\nproject={project}\ncount=3\nmean=20\n'.encode(),
        'release/demo-report.txt':f'HPC-Lab internal demonstration\nproject={project}\n3 synthetic values, mean 20.\n'.encode()
    }


def stamp(s):
    return s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns


def examine(project,path,create=None):
    """Open all components relative to pinned directories. Never follow links."""
    relative(path)
    parts=path.split('/')
    flags=os.O_DIRECTORY|os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC
    result={'path':path}
    try:
        with contextlib.ExitStack() as cleanup:
            d=os.open(SHARE/project,flags)
            cleanup.callback(os.close,d)
            device=os.fstat(d).st_dev
            for name in parts[:-1]:
                d=os.open(name,flags,dir_fd=d)
                cleanup.callback(os.close,d)
                if os.fstat(d).st_dev!=device:
                    return dict(result,result='UNSAFE')
            name=parts[-1]
            created=False
            if create is not None:
                try:
                    fd=os.open(name,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o660,dir_fd=d)
                except FileExistsError:
                    pass
                else:
                    with os.fdopen(fd,'wb') as f:
                        os.fchmod(f.fileno(),0o660)
                        f.write(create)
                        f.flush()
                        os.fsync(f.fileno())
                    created=True
            info=os.stat(name,dir_fd=d,follow_symlinks=False)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink!=1 or info.st_dev!=device:
                return dict(result,result='UNSAFE')
            fd=os.open(name,os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_NOCTTY,dir_fd=d)
            with os.fdopen(fd,'rb') as f:
                before=os.fstat(fd)
                if stamp(before)!=stamp(info) or not stat.S_ISREG(before.st_mode) or before.st_nlink!=1:
                    return dict(result,result='UNSTABLE')
                h=hashlib.sha256()
                seen=0
                for chunk in iter(lambda:f.read(1024*1024),b''):
                    h.update(chunk)
                    seen+=len(chunk)
                    if seen>before.st_size:
                        return dict(result,result='UNSTABLE')
                after=os.fstat(fd)
                final=os.stat(name,dir_fd=d,follow_symlinks=False)
                if (seen!=before.st_size or stamp(before)!=stamp(after) or stamp(after)!=stamp(final)
                        or after.st_nlink!=1 or final.st_nlink!=1):
                    return dict(result,result='UNSTABLE')
            status='OK'
            if create is not None:
                status=('CREATED' if created else 'UNCHANGED') if h.digest()==hashlib.sha256(create).digest() else 'EXISTS_DIFFERENT'
            return dict(result,result=status,size=seen,sha256=h.hexdigest())
    except FileNotFoundError:
        return dict(result,result='MISSING')
    except PermissionError:
        return dict(result,result='DENIED')
    except OSError as e:
        label={errno.ELOOP:'UNSAFE',errno.ENOTDIR:'UNSAFE',errno.ENOSPC:'NO_SPACE',
               errno.EDQUOT:'QUOTA',errno.EROFS:'READ_ONLY'}.get(e.errno,'IO_ERROR')
        return dict(result,result=label,errno=e.errno)


SCHEMA="""
CREATE TABLE IF NOT EXISTS entries (
 path TEXT PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL,
 sha256 TEXT NOT NULL, size INTEGER NOT NULL, version INTEGER NOT NULL, actor TEXT NOT NULL,
 registered_by TEXT NOT NULL, created_utc TEXT NOT NULL, updated_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS versions (
 path TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL,
 sha256 TEXT NOT NULL, size INTEGER NOT NULL, version INTEGER NOT NULL, actor TEXT NOT NULL,
 registered_by TEXT NOT NULL, created_utc TEXT NOT NULL, updated_utc TEXT NOT NULL,
 PRIMARY KEY(path,version));
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY, at_utc TEXT NOT NULL, actor TEXT NOT NULL, operation TEXT NOT NULL,
 path TEXT, result TEXT NOT NULL, version INTEGER);
PRAGMA user_version=1;
"""


def transact(db,actor,request,observed):
    op=request['op']
    path=request.get('path')
    cond=' WHERE path=?' if path else ''
    values=(path,) if path else ()
    def query(sql):
        return [dict(x) for x in db.execute(sql,values)]
    def log(p,result,version=None):
        db.execute('INSERT INTO audit(at_utc,actor,operation,path,result,version) VALUES (?,?,?,?,?,?)',
                    (now(),actor,op,p,result,version))
    def done(rows,passed=True):
        return {'ok':bool(passed),'rows':rows}
    if op=='paths':
        return query('SELECT path,registered_by FROM entries'+cond+' ORDER BY path')
    if op=='sample':
        for row in observed:
            log(row['path'],row['result'])
        return done(observed,all(x['result'] in ('CREATED','UNCHANGED') for x in observed))
    if op=='history':
        vs=query('SELECT * FROM versions'+cond+' ORDER BY rowid DESC LIMIT 100')
        audits=query('SELECT * FROM audit'+cond+' ORDER BY id DESC LIMIT 100')
        return done([dict(type='version',**x) for x in reversed(vs)]+[dict(type='audit',**x) for x in reversed(audits)])
    entries=query('SELECT * FROM entries'+cond+' ORDER BY path')
    if op in ('list','show'):
        if path and not entries:
            return done([dict(path=path,result='UNREGISTERED')],False)
        return done(entries)
    if op in ('verify','health'):
        indexed={x['path']:x for x in observed}
        rows=[]
        totals=dict(registered=len(entries),ok=0,missing=0,changed=0,errors=0,checked_utc=now())
        for old in entries:
            p=old['path']
            actual=indexed.get(p,{'result':'IO_ERROR'})
            result=actual['result']
            if result=='OK' and (old['sha256']!=actual['sha256'] or old['size']!=actual['size']):
                result='CHANGED'
            totals[{'OK':'ok','CHANGED':'changed','MISSING':'missing'}.get(result,'errors')]+=1
            if op=='verify':
                rows.append(dict(path=p,result=result,version=old['version'],expected_sha256=old['sha256'],
                                 actual_sha256=actual.get('sha256'),size=actual.get('size')))
                log(p,result,old['version'])
        if op=='health':
            return totals
        if not entries:
            result='UNREGISTERED' if path else 'EMPTY'
            log(path,result)
            return done([dict(path=path,result=result)],False)
        return done(rows,totals['ok']==len(entries))
    ensure(op in ('add','update'),'未知编目操作')
    current=entries[0] if entries else None
    actual=observed[0]
    def reject(code):
        log(path,code,current['version'] if current else None)
        return done([dict(path=path,result=code)],False)
    if not current and op=='update':
        return reject('UNREGISTERED')
    if actual['result']!='OK':
        return reject(actual['result'])
    if current and (current['sha256']!=actual['sha256'] or current['size']!=actual['size']):
        return reject('CHANGED')
    when=now()
    if current:
        title=current['title'] if request['title'] is None else request['title']
        note=current['note'] if request['note'] is None else request['note']
        if op=='add' or (title,note)==(current['title'],current['note']):
            log(path,'UNCHANGED',current['version'])
            return done([dict(result='UNCHANGED',**current)])
        db.execute('UPDATE entries SET title=?,note=?,version=version+1,actor=?,updated_utc=? WHERE path=?',
                   (title,note,actor,when,path))
    else:
        if db.execute('SELECT count(*) FROM entries').fetchone()[0]>=LIMIT:
            return reject('CATALOG_FULL')
        db.execute('INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                   (path,path.split('/')[0],request['title'],request['note'] or '',actual['sha256'],
                    actual['size'],1,actor,actor,when,when))
    db.execute('INSERT INTO versions SELECT * FROM entries WHERE path=?',(path,))
    row=query('SELECT * FROM entries WHERE path=?')[0]
    result='UPDATED' if current else 'REGISTERED'
    log(path,result,row['version'])
    return done([dict(result=result,**row)])


def database(project,request,actor=None,observed=None):
    path=BASE/project/'catalog.sqlite3'
    op=request['op']
    if op=='init':
        with contextlib.closing(sqlite3.connect(path)) as db,db:
            db.executescript(SCHEMA)
            ensure(db.execute('PRAGMA quick_check').fetchone()[0]=='ok','目录库检查失败')
            return True
    mode='ro' if op in ('paths','health','list','show','history') else 'rw'
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode='+mode,uri=True)) as db,db:
        db.row_factory=sqlite3.Row
        db.execute('PRAGMA trusted_schema=OFF')
        return transact(db,actor,request,observed or [])


def helper(mode):
    import pwd
    identity=pwd.getpwuid(os.geteuid()).pw_name
    message=json.load(sys.stdin)
    p=message['project']
    ensure(p in PROJECTS,'项目不匹配')
    if mode=='_db':
        ensure(identity==OWNER,'拒绝访问')
        return database(**message)
    ensure(MEMBERS.get(identity)==p,'拒绝访问')
    if message.get('sample'):
        return [examine(p,name,content) for name,content in examples(p).items()]
    return [examine(p,relative(name)) for name in message['paths']]


def child(user,mode,project,**kwargs):
    ensure((mode=='_db' and user==OWNER) or (mode=='_files' and MEMBERS.get(user)==project),'身份错误')
    arg=['/usr/bin/setpriv','--reuid='+user,'--regid='+user,'--init-groups','--no-new-privs',
         '/usr/bin/python3','-I',str(Path(__file__).resolve()),mode]
    proc=sp.run(arg,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','TZ':'UTC'},cwd='/',
                input=json.dumps(dict(project=project,**kwargs)).encode(),capture_output=True,timeout=45)
    ensure(proc.returncode==0,'编目助手失败，请检查服务身份、共享挂载和目录数据库')
    return json.loads(proc.stdout)


@contextlib.contextmanager
def locked(project):
    import fcntl
    fd=os.open(BASE/project,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        deadline=time.monotonic()+12
        while True:
            try:
                fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
                break
            except BlockingIOError:
                ensure(time.monotonic()<deadline,'正在备份或核验，请稍后重试')
                time.sleep(.1)
        yield
    finally:
        os.close(fd)


def dispatch(uid,args):
    import pwd,grp
    if uid==0:
        ensure(isinstance(args,list) and len(args)==2 and args[0]=='_health' and args[1] in PROJECTS,'仅限本机只读监控')
        project=args[1]
        actor=None
        request={'op':'health'}
    else:
        actor=pwd.getpwuid(uid).pw_name
        project=MEMBERS.get(actor)
        ensure(project and uid>=1000 and actor in grp.getgrnam('lab-'+project).gr_mem,'仅限所属课题组的在组用户')
        request=parse(args)
    with locked(project):
        op=request['op']
        ensure(os.path.ismount(SHARE),'共享目录未挂载，请先检查 NFS 状态')
        observed=[]
        if op=='sample':
            observed=child(actor,'_files',project,sample=True)
        elif op in ('add','update'):
            observed=child(actor,'_files',project,paths=[request['path']])
        elif op in ('verify','health'):
            rows=child(OWNER,'_db',project,request={'op':'paths','path':request.get('path')})
            groups={}
            for row in rows:
                role=actor or row['registered_by']
                ensure(MEMBERS.get(role)==project,'登记身份不匹配')
                groups.setdefault(role,[]).append(relative(row['path']))
            for role,paths in groups.items():
                observed.extend(child(role,'_files',project,paths=paths))
        data=child(OWNER,'_db',project,request=request,actor=actor,observed=observed)
        if op=='health':
            return [0,[dict(project=project,**data)]]
        return [0 if data['ok'] else 1,[dict(project=project,**r) for r in data['rows']]]


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(5)
        _,uid,_=struct.unpack('3i',self.connection.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
        try:
            raw=self.rfile.readline(8192)
            ensure(raw.endswith(b'\n'),'请求不完整')
            result=dispatch(uid,json.loads(raw))
        except (ValueError,OSError,KeyError,TypeError,sp.TimeoutExpired,RecursionError) as e:
            result=[2,[{'result':'ERROR','message':str(e)[:200]}]]
        try:
            self.wfile.write(json.dumps(result,ensure_ascii=False).encode('utf-8')+b'\n')
        except OSError:
            pass


def serve():
    import pwd
    ensure(os.getuid()==0 and os.uname().nodename=='control','专用实验服务')
    ensure(pwd.getpwnam(OWNER).pw_uid>0,'编目身份异常')
    for project in PROJECTS:
        with locked(project):
            child(OWNER,'_db',project,request={'op':'init'})
    if os.path.lexists(SOCK):
        ensure(stat.S_ISSOCK(os.lstat(SOCK).st_mode),'控制端口路径异常')
        os.unlink(SOCK)
    class Server(socketserver.ForkingMixIn,socketserver.UnixStreamServer):
        max_children=8
    with Server(SOCK,Handler) as server:
        os.chmod(SOCK,0o666)
        print('CATALOG_READY',flush=True)
        server.serve_forever()


def client(args):
    if not args or args in (['-h'],['--help']):
        print(HELP)
        return 0
    if args[0]=='_health':
        ensure(os.getuid()==0,'仅供本机只读监控使用')
    else:
        parse(args)
    line=json.dumps(args,ensure_ascii=False).encode()+b'\n'
    ensure(len(line)<8192,'请求过长')
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(155)
        s.connect(SOCK)
        s.sendall(line)
        rc,rows=json.loads(s.makefile('rb').readline(1_500_000))
    for row in rows:
        print(json.dumps(row,ensure_ascii=False))
    if args[0]!='_health':
        print(('FAIL' if rc else 'PASS')+' catalog-'+args[0])
    return rc


if __name__=='__main__':
    os.umask(0o077)
    args=sys.argv[1:]
    try:
        if args==['_serve']:
            serve()
        elif args in (['_files'],['_db']):
            print(json.dumps(helper(args[0])))
        else:
            sys.exit(client(args))
    except (ValueError,OSError,sqlite3.Error,sp.SubprocessError) as e:
        sys.exit('lab-catalog: '+str(e)[:200])
