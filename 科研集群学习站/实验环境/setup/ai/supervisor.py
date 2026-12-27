#!/usr/bin/python3 -I
"""Local AI teaching stack. Started only in HPC-Lab's private controller."""
import os,sys,time,signal,subprocess as sp,json,socket,struct,threading,socketserver,pwd,re,http.client,traceback,datetime
from pathlib import Path
import select,stat,tempfile
RUN=Path('/run')
ETC=Path('/etc/hpc-ai')
LIB=Path('/usr/local/lib/hpc-ai')
VAR=Path('/var/lib/hpc-ai')
OPT=Path('/opt/hpc-ai')
STATE=RUN/'hpc-ai-status.json'
AUTH=RUN/'hpc-ai-check.sock'
LOG=Path('/var/log/hpc-ai')
MODEL='qwen2.5:3b'
BASE=dict(PATH='/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/lib/wsl/lib',LANG='C.UTF-8',LC_ALL='C.UTF-8',TZ='UTC',PYTHONNOUSERSITE='1',PYTHONUNBUFFERED='1')
AI_UID=TRAINEE=None
drill=0
deadline={}
children={}
def secret(name):
    return (ETC/name).read_text().strip()
def call(*cmd,timeout=3):
    return sp.check_output(cmd,timeout=timeout,text=True,env=BASE,stderr=sp.DEVNULL)
def verify(user,job,pid):
    if not (re.fullmatch('(brain|signal)0[1-9]',user) and re.fullmatch('[1-9][0-9]{0,8}',job) and re.fullmatch('[1-9][0-9]{0,7}',pid)):return False
    uid=pwd.getpwnam(user).pw_uid
    if os.stat('/proc/'+pid).st_uid!=uid:return False
    # A process outside Slurm must not borrow a valid job number.
    for _ in range(32):
        proc=Path('/proc')/pid
        label=(proc/'comm').read_text().strip()
        if label.startswith('slurmstepd') and os.stat(proc/'exe').st_ino==os.stat('/usr/sbin/slurmstepd').st_ino:
            if not re.search(r'\['+job+r'[.]', (proc/'cmdline').read_bytes().replace(b'\0',b' ').decode('utf-8','ignore')):return False
            break
        pid=re.search(r'^PPid:\s+(\d+)',(proc/'status').read_text(),re.M)[1]
        if pid in ('0','1'):return False
    else:return False
    jobdata=call('/usr/bin/scontrol','-o','show','job',job)
    fields={}
    for key in ('JobId','JobState','UserId','Account','Licenses','NodeList','AllocTRES'):
        values=re.findall(r'(?:^|\s)'+key+r'=(\S+)',jobdata)
        if len(values)!=1:return False
        fields[key]=values[0]
    return (fields.get('JobId')==job and fields.get('JobState')=='RUNNING' and
            fields.get('UserId')==f'{user}({uid})' and fields.get('Account')==user[:-2] and
            fields.get('Licenses') in ('ollama','ollama:1') and
            fields.get('NodeList')=='c01' and 'gres/gpu=1' in fields.get('AllocTRES','').split(','))
def reserve(user,wire):
    """Hold a real member allocation until the metering client closes the socket."""
    if user not in ('brain01','brain02','signal01','signal02'):return
    p=pwd.getpwnam(user)
    cmd=['/usr/bin/srun','--job-name=webui','-A',user[:-2],'--gres=gpu:1',
        '--licenses=ollama:1','-N1','-n1','-c1','-t','5','--immediate=5',
        '/usr/bin/python3','-I','-c','import os,sys;print(os.environ["SLURM_JOB_ID"],os.getpid(),flush=True);sys.stdin.buffer.read(1)']
    proc=sp.Popen(cmd,user=p.pw_uid,group=p.pw_gid,extra_groups=os.getgrouplist(user,p.pw_gid),
        env=dict(BASE,HOME=p.pw_dir,USER=user,LOGNAME=user),cwd='/tmp',stdin=sp.PIPE,
        stdout=sp.PIPE,stderr=sp.DEVNULL,start_new_session=True)
    try:
        if not select.select([proc.stdout],[],[],10)[0]:return
        data=proc.stdout.readline(80).decode('ascii').strip().split()
        if len(data)!=2 or not verify(user,*data):return
        wire.sendall(('OK '+data[0]+'\n').encode())
        wire.settimeout(1)
        until=time.monotonic()+280
        while proc.poll() is None and time.monotonic()<until:
            try:wire.recv(1);break
            except socket.timeout:continue
    finally:
        proc.stdin.close()
        proc.stdout.close()
        try:proc.wait(7)
        except sp.TimeoutExpired:
            proc.terminate()
            try:proc.wait(3)
            except sp.TimeoutExpired:proc.kill();proc.wait()
class Guard(socketserver.StreamRequestHandler):
    def handle(self):
        global drill
        self.connection.settimeout(4)
        _,uid,_=struct.unpack('3i',self.connection.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
        if uid not in (AI_UID,TRAINEE):return
        ok=False
        try:
            data=json.loads(self.rfile.readline(512))
            if uid==AI_UID and isinstance(data,list) and len(data)==2 and data[0]=='reserve':
                return reserve(data[1],self.connection)
            if uid==AI_UID and isinstance(data,list) and len(data)==3:
                ok=verify(*data)
                if not ok:print('DENY job credential',flush=True)
            if uid==TRAINEE:
                if data==['drill'] and time.monotonic()>=drill:drill=time.monotonic()+78;ok=True
                if data==['clear']:drill=0;ok=True
        except Exception as exc:print('Guard',type(exc).__name__,flush=True)
        self.wfile.write(b'OK\n' if ok else b'DENY\n')
class Local(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX)
        self.sock.settimeout(4)
        self.sock.connect('/run/hpc-ai-private/ollama.sock')
def request(port,path,payload=None,token=None,timeout=5):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=timeout) if port else Local('localhost')
    try:
        headers={'Content-Type':'application/json'}
        if token:headers['Authorization']='Bearer '+token
        c.request('GET' if payload is None else 'POST',path,None if payload is None else json.dumps(payload).encode(),headers)
        r=c.getresponse()
        if r.status!=200:raise RuntimeError('HTTP '+str(r.status))
        return json.loads(r.read(4000000))
    finally:c.close()
def up(port,path='/health'):
    try:request(port,path);return 1
    except Exception:return 0
def gpu():
    def parse(s):
        try:return float(s)
        except ValueError:return None
    try:
        cols=call('/usr/lib/wsl/lib/nvidia-smi','--id=0','--query-gpu=name,memory.total,memory.used,utilization.gpu,temperature.gpu,power.draw','--format=csv,noheader,nounits').strip().split(', ')
        return dict(name=cols[0],total_mib=int(cols[1]),used_mib=int(cols[2]),util_pct=parse(cols[3]),temp_c=parse(cols[4]),power_w=parse(cols[5]))
    except Exception:return None
def snapshot():
    loaded=None;registered=False
    try:
        registered=any(m.get('name')==MODEL for m in request(0,'/api/tags')['models'])
        for m in request(0,'/api/ps')['models']:
            if m.get('name')==MODEL:loaded={k:int(m[k]) for k in ('size','size_vram')}
    except Exception:registered=False
    try:meter=json.loads((RUN/'hpc-ai/meter.json').read_text())
    except Exception:meter=None
    services=dict(ollama=int(registered),webui=int(running('proxy') and up(18745)),gateway=up(18743))
    d=dict(timestamp=int(time.time()),model=MODEL,services=services,loaded=loaded,meter=meter,gpu=gpu(),drill=int(time.monotonic()<drill))
    f=STATE.with_suffix('.part')
    f.write_text(json.dumps(d,ensure_ascii=False)+'\n')
    os.chown(f,0,pwd.getpwnam('trainee').pw_gid)
    f.chmod(0o640);f.replace(STATE)
def running(name):
    return name in children and children[name].poll() is None
def spawn(name,cmd,env=None,role=None,cwd='/',delay=10):
    if running(name) or time.monotonic()<deadline.get(name,0):return
    deadline[name]=time.monotonic()+delay
    cfg={}
    if role:
        p=pwd.getpwnam(role)
        cfg.update(user=p.pw_uid,group=p.pw_gid,extra_groups=[])
    with open(LOG/(name+'.log'),'ab') as out:
        children[name]=sp.Popen(cmd,cwd=cwd,env=dict(BASE,**(env or {})),stdin=sp.DEVNULL,stdout=out,stderr=out,start_new_session=True,**cfg)
    print('START',name,flush=True)
MEMBERS=('brain01','brain02','signal01','signal02')

def private_text(file):
    """Only the current instance's private files, created by its service owner."""
    parent=file.parent.lstat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid!=os.geteuid() or parent.st_mode & 0o022:
        raise RuntimeError('Unsafe account directory')
    flags=os.O_RDONLY|os.O_CLOEXEC|os.O_NOFOLLOW|os.O_NONBLOCK
    with os.fdopen(os.open(file,flags),'rb') as stream:
        st=os.fstat(stream.fileno())
        if (not stat.S_ISREG(st.st_mode) or st.st_uid!=os.geteuid() or st.st_nlink!=1
                or stat.S_IMODE(st.st_mode)!=0o600 or st.st_size>65536):
            raise RuntimeError('Unsafe account file')
        return stream.read(65537).decode('utf-8')

def accounts():
    values=json.loads(private_text(ETC/'accounts.json'))
    if not isinstance(values,dict) or any(not isinstance(values.get(n),str) or not values[n]
                                         for n in ('admin',*MEMBERS)):
        raise RuntimeError('Incomplete local accounts')
    return values

def web_directory(token):
    # Open WebUI 0.14.3 returns both active AND archived users without the filter.
    # Never treat a failed login, timeout or incomplete page as proof of absence.
    rows={}
    page=1
    expected=None
    while True:
        result=request(18745, f'/api/v1/users/?page={page}',token=token)
        total=result['total']
        if type(total) is not int or total<1 or total>10000 or (expected is not None and total!=expected):
            raise RuntimeError('Unstable WebUI directory')
        expected=total
        if not result['users']:raise RuntimeError('Incomplete WebUI directory')
        for row in result['users']:
            email=row['email'].casefold()
            if not email or email in rows or not row.get('id'):
                raise RuntimeError('Ambiguous WebUI directory')
            rows[email]=row
        if len(rows)>total:raise RuntimeError('Invalid WebUI directory')
        if len(rows)==total:break
        page+=1
    for name in ('admin',*MEMBERS):
        previous=rows.get(name+'@hpc.lab')
        if previous is None and name!='admin':continue
        if (not previous or previous.get('role')!=('admin' if name=='admin' else 'user')
                or previous.get('archived_at') is not None):
            raise RuntimeError('Existing WebUI role or archive status differs')
    return rows

def mark_ready(ready):
    fd,name=tempfile.mkstemp(dir=ready.parent,prefix='.accounts-ready-')
    try:
        with os.fdopen(fd,'wb') as f:
            os.fchmod(f.fileno(),0o600)
            f.write(b'OK\n')
            f.flush()
            os.fsync(f.fileno())
        os.replace(name,ready)
        directory=os.open(ready.parent,os.O_DIRECTORY|os.O_NOFOLLOW|os.O_RDONLY)
        try:os.fsync(directory)
        finally:os.close(directory)
        if private_text(ready)!='OK\n':raise RuntimeError('Invalid account marker')
    finally:
        Path(name).unlink(missing_ok=True)

def setup_web():
    ready=ETC/'accounts.ready'
    try:
        try:marker=private_text(ready)
        except FileNotFoundError:marker=''
        if marker=='OK\n':return True
        if marker not in ('','O','OK'):raise RuntimeError('Unexpected account marker')
        logins=accounts()
        def sign(n):
            return request(18745,'/api/v1/auths/signin',dict(email=n+'@hpc.lab',password=logins[n]))['token']
        token=sign('admin')
        rows=web_directory(token)
        for name in MEMBERS:
            if name+'@hpc.lab' in rows:continue
            request(18745,'/api/v1/auths/add',dict(name=name,email=name+'@hpc.lab',password=logins[name],role='user'),token,15)
            sign(name)
        # The grant initializer re-reads user IDs and validates the final exact
        # grant set. Refuse to replace an existing, different set on recovery.
        def bootstrap_request(port,path,*args,**kwargs):
            if path=='/api/v1/models/model/access/update':
                current=request(port,'/api/v1/models/all',token=token)
                if any(row['id']==MODEL and row.get('access_grants') for row in current):
                    raise RuntimeError('Preserving existing WebUI grants')
            return request(port,path,*args,**kwargs)
        import runpy
        provision=runpy.run_path(str(LIB/'web-access.py'))['provision']
        if provision(bootstrap_request,token,logins,MODEL) is not True:
            raise RuntimeError('WebUI grants not confirmed')
        mark_ready(ready)
        print('USERS_READY',flush=True)
        return True
    except Exception as e:
        # Do not log HTTP bodies, emails, tokens, passwords or upstream exception details.
        reason=str(e) if isinstance(e,RuntimeError) and re.fullmatch(r'HTTP [0-9]{3}',str(e)) else type(e).__name__
        print('Accounts waiting',reason,flush=True)
        return False
def serve():
    global AI_UID,TRAINEE
    assert os.getuid()==0 and os.uname().nodename=='control' and not os.path.samefile('/proc/self/ns/net','/proc/1/ns/net')
    AI_UID=pwd.getpwnam('hpcai').pw_uid
    TRAINEE=pwd.getpwnam('trainee').pw_uid
    os.umask(0o077)
    AUTH.unlink(missing_ok=True)
    with socketserver.ThreadingUnixStreamServer(str(AUTH),Guard) as guard:
        guard.daemon_threads=True;AUTH.chmod(0o666)
        threading.Thread(target=guard.serve_forever,daemon=True).start()
        py=['/usr/bin/python3','-I','-u',str(LIB/'transport.py')]
        llm=dict(HOME=str(VAR/'ollama'),OLLAMA_HOST='127.0.0.1:11434',OLLAMA_MODELS=str(OPT/'models'),OLLAMA_KEEP_ALIVE='5m',OLLAMA_MAX_LOADED_MODELS='1',OLLAMA_NUM_PARALLEL='1',OLLAMA_CONTEXT_LENGTH='2048',OLLAMA_NO_CLOUD='1',OLLAMA_NOHISTORY='1',LD_LIBRARY_PATH='/usr/lib/wsl/lib',CUDA_VISIBLE_DEVICES='0')
        while True:
            if (OPT/'dist/bin/ollama').exists():
                spawn('ollama',['unshare','--net','--',*py,'engine'],llm)
            spawn('meter',['/usr/local/bin/lab-ai','_serve'],dict(HOME=str(VAR/'meter'),HPC_AI_MODEL=MODEL),'hpcai')
            if (OPT/'web/bin/uvicorn').exists():
                if not running('webui'):
                    conf=json.loads((LIB/'web.json').read_text())
                    conf.update(WEBUI_SECRET_KEY=secret('web.key'),OPENAI_API_KEY=secret('meter.key'),WEBUI_ADMIN_EMAIL='admin@hpc.lab',WEBUI_ADMIN_PASSWORD=accounts()['admin'],HOME=str(VAR/'webui'),DATA_DIR=str(VAR/'webui/data'))
                    spawn('webui',[str(OPT/'web/bin/python'),'-I','-m','uvicorn','open_webui.main:app','--host','127.0.0.1','--port','18745','--no-access-log','--no-proxy-headers'],conf,'hpcweb',str(VAR/'webui'),30)
                if running('webui') and up(18745) and setup_web():spawn('proxy',py+['proxy'])
            try:snapshot()
            except Exception as e:print('Probe',type(e).__name__,flush=True)
            time.sleep(2.5)
def done(*_):raise SystemExit()
if __name__=='__main__':
    signal.signal(signal.SIGTERM,done)
    try:serve()
    finally:
        for c in children.values():
            if c.poll() is None:
                try:os.killpg(c.pid,signal.SIGTERM)
                except ProcessLookupError:pass
        end=time.monotonic()+7
        for c in children.values():
            try:c.wait(max(0.1,end-time.monotonic()))
            except sp.TimeoutExpired:
                try:os.killpg(c.pid,signal.SIGKILL)
                except ProcessLookupError:pass
