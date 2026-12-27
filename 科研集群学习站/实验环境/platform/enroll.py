"""Controller entry point. Only enrollment and GPU account TRES need root."""
import os,sys,time,subprocess as sp,signal,socket,socketserver,pwd,grp,re,json,struct,fcntl,traceback,secrets
from pathlib import Path
LIB=Path(__file__).resolve().parent
RUN=Path('/run/hpc-portal')
CONF=Path('/etc/hpc-portal')
SOCK=RUN/'worker.sock'
ENV={'PATH':'/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin','LANG':'C.UTF-8','LC_ALL':'C.UTF-8','TZ':'UTC'}
def ensure(ok,msg):
    if not ok:raise ValueError(msg)
def execute(*cmd):
    r=sp.run(cmd,cwd='/',env=ENV,capture_output=True,text=True,timeout=35,stdin=sp.DEVNULL)
    ensure(r.returncode==0,'命令未通过，检查账户关联与 SlurmDBD 状态。')
    return r.stdout.strip()
def gpuquota(group,count):
    ensure(group in ('brain','signal') and type(count)is int and count in (0,1),'单卡平台配额只能为 0 或 1。')
    query=['cluster=hpc-lab','name='+group]
    key='gres/gpu='+str(count)
    execute('sacctmgr','-i','modify','account','where',*query,'set','GrpTRES='+key)
    state=execute('sacctmgr','-nP','show','assoc','where','cluster=hpc-lab','account='+group,'format=Account,User,GrpTRES')
    row=next((r for r in state.splitlines() if r.startswith(group+'||')),'')
    ensure(key in row.split('|')[-1].split(',') and 'cpu=' in row,'GPU 配额回读未通过，请复核组限制。')
    return '已核对 Slurm 组配额 '+row
def provision(u):
    ensure(isinstance(u,str) and re.fullmatch(r'(brain|signal)0[3-9]',u),'身份不属于扩展教学账户。')
    group=u[:-2]
    target=CONF/'members'/u
    plan=CONF/'plans'/u
    def assoc():
        return execute('sacctmgr','-nP','show','assoc','where','cluster=hpc-lab','user='+u,'format=User,Account')
    def exists(f):
        try:f(u);return True
        except KeyError:return False
    if not plan.exists():
        ensure(not exists(pwd.getpwnam) and not exists(grp.getgrnam) and not os.path.lexists('/home/'+u) and not assoc(),'检测到同名身份，已停止自动接管。')
        plan.touch(exist_ok=False,mode=0o600)
    if not exists(pwd.getpwnam):
        execute('/usr/sbin/useradd','-m','-U','-s','/bin/bash','-G','lab-'+group,u)
    member=pwd.getpwnam(u)
    home=Path('/home')/u
    ensure(member.pw_uid>=1000 and member.pw_dir==str(home) and not home.is_symlink() and home.stat().st_uid==member.pw_uid and member.pw_gid==grp.getgrnam(u).gr_gid and u in grp.getgrnam('lab-'+group).gr_mem,'Linux 账户与课题组核对失败。')
    home.chmod(0o700)
    if not assoc():
        execute('sacctmgr','-i','add','user',u,'cluster=hpc-lab','account='+group,'DefaultAccount='+group)
    ensure(assoc()==u+'|'+group,'Slurm 关联不唯一，请人工核对。')
    if not target.exists():
        target.write_text(str(member.pw_uid)+'\n')
        target.chmod(0o644)
    ensure(target.read_text().strip()==str(member.pw_uid),'UID 记录不一致。')
    return u
def drop(name):
    p=pwd.getpwnam(name)
    os.initgroups(name,p.pw_gid);os.setgid(p.pw_gid);os.setuid(p.pw_uid)
    os.environ.clear();os.environ.update(ENV,HOME=p.pw_dir,USER=name,LOGNAME=name)
    os.chdir(p.pw_dir)
    import ctypes
    ensure(ctypes.CDLL(None).prctl(38,1,0,0,0)==0,'无法启用进程权限限制。')
def work(op,args):
    if op in ('enroll','gpulimit'):
        with open(RUN/'provision.lock','a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            return (provision if op=='enroll' else gpuquota)(*args)
    drop('trainee')
    sys.path.insert(0,str(LIB))
    import resources,billing
    if op=='report':
        result=billing.report(*args)
        return result
    if op=='csv':return billing.csv_text(billing.report(*args))
    if op=='snapshot':billing.snapshot();return 'ok'
    if op=='policy':
        u,mode,accelerator=args
        ensure(re.fullmatch(r'(brain|signal)0[1-9]',u) and mode in ('disable','enable','grant','revoke'),'账户操作无效。')
        status=json.loads(execute('lab-ai','json'))['users'][u]['enabled']
        want=mode=='grant' or (mode=='enable' and accelerator)
        if bool(status)!=bool(want):
            execute('lab-ai','resume' if want else 'pause',u)
        if mode in ('disable','enable'):
            try:execute('lab-admin','submit',u,'pause' if mode=='disable' else 'resume')
            except Exception:
                if bool(status)!=bool(want):execute('lab-ai','resume' if status else 'pause',u)
                raise
        return 'ok'
    if op=='overview':
        result=resources.overview()
        raw=execute('sacctmgr','-nP','show','assoc','where','cluster=hpc-lab','format=Account,User,GrpTRES')
        for g,s in result['groups'].items():
            row=next((r for r in raw.splitlines() if r.startswith(g+'||')),'')
            cap=re.search(r'gres/gpu=(\d+)',row)
            s['gpu']=int(cap[1]) if cap else 1
        return result
    ensure(op in ('submit','jobs','output','cancel','storage','set_quota'),'未登记的教学动作。')
    return getattr(resources,op)(*args)
class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        uid=struct.unpack('3i',self.request.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
        if uid!=pwd.getpwnam('hpcportal').pw_uid:return
        self.request.settimeout(15)
        try:
            op,args=json.loads(self.rfile.readline(8192))
            ans={'result':work(op,args)}
        except (ValueError,RuntimeError) as e:ans={'error':str(e)[:220]}
        except Exception as e:
            print('WORKER',type(e).__name__,flush=True)
            traceback.print_exc(limit=4)
            ans={'error':'集群服务暂时不可用，请核对巡检状态和操作记录。'}
        self.wfile.write(json.dumps(ans,ensure_ascii=False,allow_nan=False).encode()+b'\n')
class Private(socketserver.ForkingUnixStreamServer):
    max_children=16
    request_queue_size=32
def main():
    assert os.getuid()==0 and os.uname().nodename=='control' and not os.path.samefile('/proc/1/ns/net','/proc/self/ns/net')
    os.umask(0o077)
    keeper=int(Path('/run/hpc-lab/keeper').read_text())
    lock=open(RUN/'service.lock','w')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    # Public correlation ID only. Never use it as a credential or session token.
    launch_id=secrets.token_hex(16)
    receipt=RUN/'launch.id'
    receipt.unlink(missing_ok=True)
    (RUN/'service.pid').write_text(str(os.getpid()))
    SOCK.unlink(missing_ok=True)
    gate=pwd.getpwnam('hpcportal')
    with Private(str(SOCK),Handler) as internal:
        os.chown(SOCK,gate.pw_uid,gate.pw_gid);SOCK.chmod(0o600)
        # Only the browser endpoint binds in WSL's host namespace.
        with open('/proc/self/ns/net','rb',buffering=0) as old, open('/proc/1/ns/net','rb',buffering=0) as host:
            os.setns(host.fileno(),os.CLONE_NEWNET)
            listener=socket.socket()
            listener.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            listener.bind(('127.0.0.1',18746));listener.listen(48)
            os.setns(old.fileno(),os.CLONE_NEWNET)
        def finish(*args):raise SystemExit()
        signal.signal(signal.SIGTERM,finish)
        child=sp.Popen(['/usr/bin/python3','-I','-B','-u',str(LIB/'server.py'),str(listener.fileno())],
             pass_fds=[listener.fileno()],cwd=gate.pw_dir,user=gate.pw_uid,group=gate.pw_gid,extra_groups=[],
             env=dict(ENV,HOME=gate.pw_dir,USER='hpcportal',HPC_PORTAL_LAUNCH_ID=launch_id),stdin=sp.DEVNULL)
        listener.close()
        try:
            with receipt.open('x',encoding='ascii') as f:
                f.write(f'{os.getpid()} {launch_id}\n')
            internal.timeout=1
            while child.poll() is None and Path('/proc',str(keeper),'ns/net').exists():
                internal.handle_request()
                # Manual handle_request loops do not call ForkingMixIn.service_actions.
                # Reap finished requests even during a continuous stream of polls.
                internal.service_actions()
        finally:
            receipt.unlink(missing_ok=True)
            child.terminate()
            try:child.wait(6)
            except sp.TimeoutExpired:child.kill();child.wait()
            SOCK.unlink(missing_ok=True)
if __name__=='__main__':main()
