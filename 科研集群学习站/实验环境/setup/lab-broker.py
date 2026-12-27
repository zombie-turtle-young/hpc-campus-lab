#!/usr/bin/python3 -I
"""Local fixed-role teaching service. Socket and peer UID restrict access to trainee."""
import datetime,grp,json,os,pwd,socket,socketserver,struct,subprocess as sp,sys,fcntl,resource
PATH='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
SOCK='/run/hpc-lab/teaching.sock'
USERS=('brain01','brain02','signal01','signal02')
def account(u):
    return (u in USERS or (u[:-2] in GROUPS and u[-2:] in ('03','04','05','06','07','08','09')
            and os.path.isfile('/etc/hpc-portal/members/'+u)))
GROUPS={'brain':2,'signal':1}
TRAINEE=pwd.getpwnam('trainee')
BASE=dict(PATH=PATH,TZ='UTC',LC_ALL='C.UTF-8',LANG='C.UTF-8')
def audit(tag,argv,rc):
    with open('/var/lib/hpc-lab/teaching-audit.jsonl','a',encoding='utf-8') as f:
        f.write(json.dumps([datetime.datetime.now(datetime.timezone.utc).isoformat(),tag,argv,rc],ensure_ascii=True)+'\n')
def do(cmd,timeout=30,env=None):
    try:
        with sp.Popen(cmd,env=env or BASE,cwd='/',stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.PIPE,start_new_session=True) as p:
            try:out,err=p.communicate(timeout=timeout)
            except sp.TimeoutExpired:
                import signal
                try:os.killpg(p.pid,signal.SIGKILL)
                except ProcessLookupError:pass
                p.communicate()
                return [124,'','超过执行时限，请用 squeue 复核是否已提交作业。\n']
        return [p.returncode,out[:1000000].decode(errors='replace'),err[:50000].decode(errors='replace')]
    except OSError as e:return [1,'',str(e)+'\n']
def admin(a):
    if a in (['monitor','drain'],['monitor','restore']):
        return do(['/usr/local/lib/hpc-monitor/drill.py',a[1]])
    if a==['status']:
        text=''
        for args in (['mariadb','--protocol=socket','--batch','-e','SELECT VERSION() AS MariaDB, @@skip_networking AS socket_only; SELECT COUNT(*) AS recorded_jobs FROM slurm_acct_db.\x60hpc-lab_job_table\x60;'],
                     ['sacctmgr','-nP','show','cluster','format=Cluster,ControlHost,ControlPort'],['scontrol','ping'],['sinfo','-N'],
                     ['sacctmgr','-nP','show','assoc','format=Cluster,Account,User,GrpTRES,QOS,DefaultQOS'],
                     ['sacctmgr','-nP','show','qos','format=Name,MaxTRESPerJob,MaxWall,Flags']):
            rc,out,err=do(args)
            text+=out+err
            if rc:return [rc,text,'']
        return [0,text+'PASS accounting-services\n','']
    if a[:1]==['project'] and (a[1:] in (['status'],['history'],['verify']) or
          (len(a)==4 and a[1] in ('grant','revoke','check') and a[2] in USERS and a[3] in GROUPS)):
        return do(['/usr/local/sbin/hpc-project']+a[1:])
    if len(a)==3 and a[0]=='quota' and a[1] in GROUPS and a[2] in ('1','2','3','4'):
        g,c=a[1:]
        r=do(['sacctmgr','-i','modify','account','where','cluster=hpc-lab','name='+g,'set','GrpTRES=cpu='+c])
        verify=do(['sacctmgr','-nP','show','assoc','where','cluster=hpc-lab','account='+g,'format=Account,User,GrpTRES'])
        if verify[0]==0 and any(line.startswith(g+'||cpu='+c) for line in verify[1].splitlines()):
            return [0,verify[1],'']
        return [1,verify[1],r[1]+r[2]+'配额未生效，请检查关联。\n']
    if len(a)==3 and a[0]=='submit' and account(a[1]) and a[2] in ('pause','resume'):
        u=a[1]
        q=['sacctmgr','-nP','show','assoc','where','Cluster=hpc-lab','Account='+u[:-2],'User='+u,'format=Account,User,MaxSubmitJobs']
        before=do(q)
        if before[0] or before[1].strip().split('|')[-1] not in ('','0'):
            return [1,before[1],'请先复核已有的非默认提交限额。\n']
        v='0' if a[2]=='pause' else '-1'
        r=do(['sacctmgr','-i','modify','user','where','cluster=hpc-lab','account='+u[:-2],'name='+u,'set','MaxSubmitJobs='+v])
        after=do(q)
        if after[0]==0 and after[1].strip()==u[:-2]+'|'+u+'|'+('0' if v=='0' else ''):
            return [0,after[1],'']
        return [1,after[1],r[1]+r[2]+'请检查提交限额。\n']
    if a==['history']:
        return do(['tail','-n','25','/var/lib/hpc-lab/teaching-audit.jsonl'])
    return [2,'','lab-admin status | project status/verify/history | project check/grant/revoke USER PROJECT | quota brain|signal 1..4 | submit USER pause|resume | history\n']
def dispatch(a):
    if not isinstance(a,list) or not a or len(a)>120 or any(type(x)!=str or '\x00' in x for x in a):raise ValueError('bad input')
    if a[0] in ('lab-backup','lab-storage'):
        tool=a[0][4:]
        if len(a)<2 or a[1].startswith('_') or a[1]=='tick':return [2,'','请使用公开的实训子命令。\n']
        r=do(['/usr/bin/python3','-I','/usr/local/lib/hpc-storage/'+tool+'.py']+a[1:],timeout=166)
        if a[1] in ('set-quota','exercise','restore','run','verify'):audit(tool,a[1:4],r[0])
        return r
    if a[0]=='lab-as' and len(a)>=3 and account(a[1]):
        u=pwd.getpwnam(a[1])
        assert u.pw_uid>=1000 and u.pw_dir=='/home/'+a[1] and u.pw_uid!=TRAINEE.pw_uid
        env=dict(BASE,HOME=u.pw_dir,SHELL='/bin/bash',USER=u.pw_name,LOGNAME=u.pw_name)
        # Leave non-inference commands at their previous time limit.
        inference=(a[2]=='srun' and any(a[k:k+2]==['lab-ai','ask'] for k in range(3,len(a)-1)))
        r=do(['/usr/bin/setpriv','--reuid='+a[1],'--regid='+a[1],'--init-groups','--no-new-privs','/usr/bin/env','-C',u.pw_dir,'--']+a[2:],timeout=330 if inference else 180,env=env)
        audit('role',[u.pw_name,os.path.basename(a[2])[:80]],r[0])
        return r
    if a[0]=='lab-admin':
        with open('/run/hpc-lab/admin.lock','a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            r=admin(a[1:])
            if r[0]!=2:audit('admin',a[1:],r[0])
            return r
    return [2,'','可用身份 brain01、brain02、signal01、signal02。示例 lab-as brain01 id\n']
class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(10)
        _,uid,_=struct.unpack('3i',self.connection.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
        if uid!=TRAINEE.pw_uid:return
        try:r=dispatch(json.loads(self.rfile.readline(65536)))
        except Exception as e:r=[1,'','操作失败 '+str(e)[:130]+'\n']
        self.wfile.write(json.dumps(r,ensure_ascii=False).encode()+b'\n')
class S(socketserver.ForkingMixIn,socketserver.UnixStreamServer):
    max_children=10
if __name__=='__main__':
    assert os.getuid()==0 and socket.gethostname()=='control'
    os.umask(0o077)
    if os.path.exists(SOCK):os.unlink(SOCK)
    with S(SOCK,Handler) as server:
        os.chown(SOCK,TRAINEE.pw_uid,TRAINEE.pw_gid)
        os.chmod(SOCK,0o600)
        server.serve_forever()
