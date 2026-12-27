#!/usr/bin/python3 -I
"""Meter a single, local Ollama inference slot for the HPC-Lab classroom.
Linux identities come from SO_PEERCRED. HTTP requests require the dedicated
WebUI connection secret and the user email injected by its trusted backend.
No prompts, generated text, passwords or auth headers are written to the meter.
"""
from contextlib import contextmanager
import csv
import datetime as dt
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import math
import os
from pathlib import Path
import re
import socket
import socketserver
import sqlite3
import stat
import struct
import subprocess
import sys
import threading
import time

BASE = Path('/var/lib/hpc-ai/meter')
RUNTIME = Path('/run/hpc-ai')
SOCKET = RUNTIME / 'meter.sock'
REPORT = RUNTIME / 'meter.json'
KEY = Path('/etc/hpc-ai/meter.key')
BACKEND = os.environ.get('HPC_AI_OLLAMA_SOCKET','/run/hpc-ai-private/ollama.sock')
SLURM_CHECK = os.environ.get('HPC_AI_SLURM_CHECK','/usr/local/lib/hpc-ai/check-slurm')
MODEL = os.environ.get('HPC_AI_MODEL','qwen2.5:3b')
WEB_PORT = int(os.environ.get('HPC_AI_METER_PORT','18743'))
GROUPS = {'brain':20000, 'signal':12000}
USERS = {g+i:g for g in GROUPS for i in ('01','02')}
EMAIL = {u+'@hpc.lab':u for u in USERS}
RATES = {'input':2, 'output':6} # micro-yuan per token
ADMIN = 'trainee'
CTX = 2048
CAP = 256
DEFAULT = 128
USAGE = """lab-ai status | json | quota GROUP | usage [YYYY-MM] [GROUP]
lab-ai bill YYYY-MM [GROUP] | detail YYYY-MM [GROUP]
lab-ai set-quota GROUP TOKENS | pause USER | resume USER
lab-as brain01 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 5 --immediate=15 lab-ai ask '你好' --max-tokens 32
时间按 UTC。账单按成功请求统计，金额为教学试算。只使用合成文本。
"""
SCHEMA = """
CREATE TABLE IF NOT EXISTS projects(
 project TEXT PRIMARY KEY, quota INTEGER NOT NULL CHECK(quota>=0));
CREATE TABLE IF NOT EXISTS members(
 user TEXT PRIMARY KEY, enabled INTEGER NOT NULL CHECK(enabled IN(0,1)));
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY AUTOINCREMENT, created_utc TEXT NOT NULL, month TEXT NOT NULL,
 project TEXT NOT NULL, user TEXT NOT NULL, source TEXT NOT NULL, job_id TEXT NOT NULL,
 model TEXT NOT NULL, status TEXT NOT NULL,
 input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
 backend_ns INTEGER NOT NULL DEFAULT 0, amount_micros INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS by_month ON events(month, project, user);
CREATE UNIQUE INDEX IF NOT EXISTS single_slot ON events(status) WHERE status='running';
CREATE TABLE IF NOT EXISTS changes(
 id INTEGER PRIMARY KEY, created_utc TEXT NOT NULL, actor TEXT NOT NULL,
 action TEXT NOT NULL, target TEXT NOT NULL, before INTEGER NOT NULL, after INTEGER NOT NULL);
"""
class Fail(Exception):
    def __init__(self,code,message,http=400):
        self.code,self.message,self.http = code,message,http
        super().__init__(code+' '+message)

def require(test,code='INVALID',message='请用 lab-ai --help 核对格式',http=400):
    if not test:
        raise Fail(code,message,http)

def permitted(test):
    require(test,'FORBIDDEN','该操作仅限已授权的本机身份',403)

def now():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')

def encode(data):
    return json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'))

def belongs(user):
    import grp
    return user in USERS and user in grp.getgrnam('lab-'+USERS[user]).gr_mem

def slurm(user,job,licenses,pid):
    # The privileged verifier inspects job allocation and this connecting process.
    # Client-supplied environment variables alone never grant access.
    if not re.fullmatch(r'[1-9][0-9]{0,9}',job) or pid<=0:
        return False
    if licenses and not re.search(r'(?:^|,|\s)ollama(?::[1-9][0-9]*)?(?:,|\s|$)',licenses):
        return False
    try:
        proc=subprocess.run([SLURM_CHECK,user,job,str(pid)],timeout=8,
            cwd='/',stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        return proc.returncode==0
    except (OSError,subprocess.TimeoutExpired):
        return False

def reserve_web(user):
    conn=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
    try:
        conn.settimeout(16)
        conn.connect('/run/hpc-ai-check.sock')
        conn.sendall((encode(['reserve',user])+'\n').encode())
        with conn.makefile('rb') as f:
            result=re.fullmatch(rb'OK ([1-9][0-9]{0,8})\n',f.readline(64))
        if result:return conn,result[1].decode('ascii')
    except OSError:pass
    conn.close()
    raise Fail('BUSY','Slurm 暂未分配 GPU 和推理许可，请检查队列与节点状态后重试',429)

def money(micros):
    return f'{micros//1_000_000}.{micros%1_000_000:06d}'

def totals(row):
    return dict(requests=row['requests'],input_tokens=row['input_tokens'],
        output_tokens=row['output_tokens'],tokens=row['input_tokens']+row['output_tokens'],
        backend_seconds=round(row['backend_ns']/1e9,6),amount_micros=row['amount_micros'],
        amount_cny=money(row['amount_micros']),denied=row['denied'],errors=row['errors'])

def aggregate(db,month,project,user=None):
    sql="""SELECT COUNT(CASE WHEN status='ok' THEN 1 END) requests,
            COALESCE(SUM(input_tokens),0) input_tokens, COALESCE(SUM(output_tokens),0) output_tokens,
            COALESCE(SUM(backend_ns),0) backend_ns, COALESCE(SUM(amount_micros),0) amount_micros,
            COUNT(CASE WHEN status IN ('DISABLED','QUOTA','BUSY','SLURM_REQUIRED','FORBIDDEN') THEN 1 END) denied,
            COUNT(CASE WHEN status IN ('UPSTREAM','INTERRUPTED') THEN 1 END) errors
            FROM events WHERE month=? AND project=?"""
    args=[month,project]
    if user:
        sql+=' AND user=?'
        args.append(user)
    return totals(db.execute(sql,args).fetchone())

def project_state(db,project,month):
    quota=db.execute('SELECT quota FROM projects WHERE project=?',(project,)).fetchone()[0]
    values=aggregate(db,month,project)
    values.update(quota=quota,remaining=max(quota-values['tokens'],0),
        enabled_users=db.execute('SELECT count(*) FROM members WHERE enabled=1 AND user LIKE ?',
                                 (project+'%',)).fetchone()[0])
    return values

def busy(db):
    return bool(db.execute("SELECT 1 FROM events WHERE status='running'").fetchone())

def monthly(db,user,op,month,project):
    require(re.fullmatch(r'[1-9][0-9]{3}-(?:0[1-9]|1[0-2])',month))
    require(project is None or project in GROUPS)
    if user!=ADMIN:
        permitted(project is None or project==USERS[user])
        project=USERS[user]
    groups=[project] if project else list(GROUPS)
    scope=[u for u,g in USERS.items() if g in groups and (user==ADMIN or u==user)]
    if op=='usage':
        lines=[encode(dict(month=month,project=g,**aggregate(db,month,g,None if user==ADMIN else user)))
               for g in groups]
        return '\n'.join(lines)+'\nPASS ai-usage\n'
    out=io.StringIO()
    if op=='bill':
        fields='month,project,user,requests,input_tokens,output_tokens,tokens,backend_seconds,amount_micros,amount_cny'
        writer=csv.DictWriter(out,fields.split(','),lineterminator='\n',extrasaction='ignore')
        writer.writeheader()
        for u in scope:
            writer.writerow(dict(month=month,project=USERS[u],user=u,**aggregate(db,month,USERS[u],u)))
    else:
        fields='id,created_utc,project,user,source,job_id,model,status,input_tokens,output_tokens,tokens,backend_seconds,amount_micros,amount_cny'
        writer=csv.DictWriter(out,fields.split(','),lineterminator='\n',extrasaction='ignore')
        writer.writeheader()
        query='SELECT * FROM events WHERE month=? AND user IN ('+','.join('?' for _ in scope)+') ORDER BY id'
        for row in db.execute(query,[month,*scope]):
            writer.writerow(dict(row,tokens=row['input_tokens']+row['output_tokens'],
                                 backend_seconds=round(row['backend_ns']/1e9,6),
                                 amount_cny=money(row['amount_micros'])))
    require(len(out.getvalue().encode())<950_000,'TOO_LARGE','请指定单个课题组，缩小导出范围')
    return out.getvalue()

def messages(data):
    require(isinstance(data,list) and 1<=len(data)<=32,'INVALID','仅接受 1 至 32 条文本消息')
    result=[]
    for item in data:
        require(isinstance(item,dict))
        role,content=item.get('role'),item.get('content')
        require(role in ('system','user','assistant'),'INVALID','仅支持文本对话')
        if isinstance(content,list):
            require(all(isinstance(x,dict) and x.get('type')=='text'
                    and isinstance(x.get('text'),str) for x in content),'INVALID','仅支持纯文本')
            content='\n'.join(x['text'] for x in content)
        require(isinstance(content,str) and '\x00' not in content)
        result.append({'role':role,'content':content})
    require(result[-1]['role']=='user' and result[-1]['content'].strip(),
            'INVALID','需要一条非空用户消息')
    return result

class UnixHTTP(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(BACKEND)

# First-run CUDA compilation can take over two minutes. Keep the upstream
# request inside the 280 s WebUI lease and the 300 s Slurm allocation. Do
# not retry a request here: the backend might already have completed it.
UPSTREAM_SECONDS = 250

def stop_upstream(sock):
    try:
        sock.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass

def ollama(payload,emit):
    """Read the metrics directly from Ollama's final message, including streamed calls."""
    conn=UnixHTTP('localhost',timeout=min(245,UPSTREAM_SECONDS))
    timer=watch=None
    streaming=emit is not None
    text=[]
    start=time.monotonic()
    try:
        conn.request('POST','/api/chat',encode(dict(payload,stream=streaming)).encode(),
                     {'Content-Type':'application/json','Connection':'close'})
        # Connection: close can detach the response from conn.sock. A duplicate
        # descriptor lets the deadline interrupt a stalled read even after headers.
        watch=conn.sock.dup()
        timer=threading.Timer(max(0,UPSTREAM_SECONDS-(time.monotonic()-start)), stop_upstream,(watch,))
        timer.daemon=True
        timer.start()
        res=conn.getresponse()
        if res.status!=200:
            raise OSError('upstream HTTP status '+str(res.status))
        size=0
        while True:
            line=res.readline(262145) if streaming else res.read(262145)
            size+=len(line)
            if not line or size>1_000_000 or time.monotonic()-start>=UPSTREAM_SECONDS:
                raise OSError('incomplete response')
            row=json.loads(line)
            piece=row['message']['content']
            if not isinstance(piece,str):
                raise ValueError('invalid message')
            if piece:
                text.append(piece)
                if emit:emit(piece)
            if row.get('done') is True:
                return ''.join(text),row
            if not streaming:raise ValueError('incomplete response')
    finally:
        if timer is not None:
            timer.cancel()
        if watch is not None:
            watch.close()
        conn.close()

class Meter:
    def __init__(self,folder,model,backend=ollama):
        self.file=Path(folder)/'usage.sqlite3'
        self.model=model
        require(re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.:/_-]{0,150}',model),'MODEL','模型标识不合法')
        self.backend=backend
        with self.db() as db:
            db.executescript(SCHEMA)
            db.executemany('INSERT OR IGNORE INTO projects VALUES(?,?)',GROUPS.items())
            db.executemany('INSERT OR IGNORE INTO members VALUES(?,1)',[(u,) for u in USERS])
            db.execute("UPDATE events SET status='INTERRUPTED' WHERE status='running'")

    @contextmanager
    def db(self,writing=False):
        db=sqlite3.connect(self.file,timeout=6)
        db.row_factory=sqlite3.Row
        try:
            with db:
                db.execute('BEGIN IMMEDIATE' if writing else 'BEGIN')
                yield db
        finally:db.close()

    def snapshot(self,user=ADMIN):
        permitted(user==ADMIN or user in USERS)
        month=now()[:7]
        with self.db() as db:
            groups={g:project_state(db,g,month) for g in GROUPS if user==ADMIN or USERS[user]==g}
            users={u:dict(project=USERS[u],enabled=bool(on)) for u,on in
                   db.execute('SELECT user,enabled FROM members') if user==ADMIN or user==u}
            return dict(timestamp=int(time.time()),month=month,model=self.model,
                busy=int(busy(db)),groups=groups,users=users,rates_micros=RATES)

    def sync_members(self):
        global USERS
        enroll={g+'0'+str(i):g for g in GROUPS for i in range(3,10)
                if g+'0'+str(i) not in USERS and Path('/etc/hpc-portal/members',g+'0'+str(i)).is_file()}
        if enroll:
            with self.db(True) as db:
                db.executemany('INSERT OR IGNORE INTO members VALUES(?,0)',[(u,) for u in enroll])
            USERS={**USERS,**enroll}

    def publish(self):
        self.sync_members()
        snapshot=self.snapshot()
        snapshot.pop('users',None)
        temp=REPORT.with_suffix('.new')
        temp.write_text(encode(snapshot)+'\n',encoding='utf-8')
        temp.chmod(0o600)
        temp.replace(REPORT)

    def change(self,user,op,target,arg=None):
        permitted(user==ADMIN)
        with self.db(True) as db:
            require(not busy(db),'BUSY','正在生成，请稍后再次变更',429)
            if op=='set-quota':
                require(target in GROUPS and arg is not None and re.fullmatch(r'[0-9]{1,8}',arg))
                value=int(arg)
                state=project_state(db,target,now()[:7])
                old=state['quota']
                require(state['tokens']<=value<=10_000_000,'RANGE','额度须不低于已用量且不超过 10000000')
                db.execute('UPDATE projects SET quota=? WHERE project=?',(value,target))
            else:
                require(target in USERS and op in ('pause','resume'))
                value=int(op=='resume')
                old=db.execute('SELECT enabled FROM members WHERE user=?',(target,)).fetchone()[0]
                db.execute('UPDATE members SET enabled=? WHERE user=?',(value,target))
            db.execute('INSERT INTO changes(created_utc,actor,action,target,before,after) VALUES(?,?,?,?,?,?)',
                       (now(),user,op,target,old,value))
        return f'{op} {target} {old} -> {value}\nPASS ai-{op}\n'

    def infer(self,user,data,max_tokens,source,job='',pid=0,licenses='',emit=None,temperature=0.1):
        permitted(user in USERS)
        project=USERS[user]
        data=messages(data)
        require(type(max_tokens) is int and 1<=max_tokens<=CAP,'INVALID','输出上限须在 1 至 256')
        require(type(temperature) in (int,float) and 0<=temperature<=2)
        prompt_bound=96+sum(len(m['content'].encode())+24 for m in data)
        require(prompt_bound+max_tokens<=CTX,'CONTEXT','输入过长，请缩短会话或新建对话')
        valid_group=belongs(user)
        valid_job=(source=='webui' or (source=='slurm' and slurm(user,job,licenses,pid)))
        if source!='slurm' or not valid_job:job=''
        failure=None
        with self.db(True) as db:
            stamp=now()
            enabled=db.execute('SELECT enabled FROM members WHERE user=?',(user,)).fetchone()[0]
            remaining=project_state(db,project,stamp[:7])['remaining']
            # A backend context can contain at most num_ctx prompt tokens. Reserve
            # space for the configured answer as well. Don't charge the reservation.
            context=min(CTX,remaining-max_tokens)
            if not valid_group:
                failure=Fail('FORBIDDEN','课题组成员关系无效',403)
            elif not enabled:
                failure=Fail('DISABLED','此账号已暂停',403)
            elif not valid_job:
                failure=Fail('SLURM_REQUIRED','请用本人所属账户申请 --gres=gpu:1 和 --licenses=ollama:1',403)
            elif context<max(512,prompt_bound+max_tokens):
                failure=Fail('QUOTA','剩余额度不足以容纳本次上下文和输出，请查 lab-ai quota '+project,429)
            elif busy(db):
                failure=Fail('BUSY','单推理槽位正在生成，请稍后重试',429)
            idx=db.execute('''INSERT INTO events(created_utc,month,project,user,source,job_id,model,status)
                       VALUES(?,?,?,?,?,?,?,?)''',(stamp,stamp[:7],project,user,source,job,self.model,
                       failure.code if failure else 'running')).lastrowid
        if failure:raise failure
        payload=dict(model=self.model,messages=data,options=dict(num_ctx=context,
                       num_predict=max_tokens,temperature=temperature),
                       keep_alive='30s' if Path('/etc/hpc-lab/isolated').exists() else '5m')
        lease=None
        try:
            if source=='webui':
                lease,job=reserve_web(user)
                with self.db(True) as db:
                    db.execute("UPDATE events SET job_id=? WHERE id=? AND status='running'",(job,idx))
            text,final=self.backend(payload,emit)
            inputs,outputs,ns=final['prompt_eval_count'],final['eval_count'],final['total_duration']
            if (not all(type(i) is int and i>=0 for i in (inputs,outputs,ns)) or
                inputs+outputs>remaining or ns>=2**63 or inputs+outputs<=0 or
                final.get('done') is not True or not isinstance(text,str)):
                raise ValueError('invalid usage')
            amount=RATES['input']*inputs+RATES['output']*outputs
            with self.db(True) as db:
                db.execute("""UPDATE events SET status='ok', input_tokens=?, output_tokens=?,
                           backend_ns=?, amount_micros=? WHERE id=?""",(inputs,outputs,ns,amount,idx))
        except Fail as exc:
            with self.db(True) as db:
                db.execute("UPDATE events SET status=? WHERE id=? AND status='running'",(exc.code,idx))
            raise
        except Exception as exc:
            with self.db(True) as db:
                db.execute("UPDATE events SET status='UPSTREAM' WHERE id=? AND status='running'",(idx,))
            print('AI upstream failure',idx,type(exc).__name__,flush=True)
            raise Fail('UPSTREAM','模型暂不可用或缺少用量，请检查 Ollama 和本机监控',502) from exc
        finally:
            if lease:lease.close()
        info=dict(id=idx,project=project,user=user,source=source,job_id=job,model=self.model,
             input_tokens=inputs,output_tokens=outputs,tokens=inputs+outputs,
             amount_micros=amount,amount_cny=money(amount),backend_seconds=round(ns/1e9,6))
        return text,info,('length' if final.get('done_reason')=='length' else 'stop')

    def command(self,user,pid,request):
        self.sync_members()
        permitted(user==ADMIN or user in USERS)
        require(isinstance(request,dict))
        args=request.get('args')
        require(isinstance(args,list) and 1<=len(args)<=4 and all(type(i) is str for i in args))
        op=args[0]
        if op=='ask':
            permitted(user in USERS)
            require(len(args)==2 or (len(args)==4 and args[2]=='--max-tokens' and re.fullmatch(r'[0-9]{1,3}',args[3])))
            job,licenses=request.get('job',''),request.get('licenses','')
            require(type(job) is str and type(licenses) is str)
            text,info,_=self.infer(user,[{'role':'user','content':args[1]}],
                int(args[3]) if len(args)==4 else DEFAULT,'slurm',job,pid,licenses)
            text=re.sub('[\x00-\x08\x0b-\x1f\x7f-\x9f]','',text)
            return text+'\nAI_USAGE '+encode(info)+'\nPASS ai-ask\n'
        if user!=ADMIN:
            permitted(belongs(user))
        if op in ('pause','resume') and len(args)==2:return self.change(user,op,args[1])
        if op=='set-quota' and len(args)==3:return self.change(user,op,args[1],args[2])
        if op in ('json','status') and len(args)==1:
            values=self.snapshot(user)
            if op=='json':return encode(values)+'\n'
            lines=[f"MODEL {self.model} UTC {values['month']} BUSY {values['busy']}"]
            for group,d in values['groups'].items():
                lines.append(f"{group} tokens {d['tokens']} quota {d['quota']} requests {d['requests']} "
                             f"denied {d['denied']} errors {d['errors']} CNY {d['amount_cny']}")
            for account,d in values['users'].items():
                lines.append(account+' '+('enabled' if d['enabled'] else 'paused'))
            return '\n'.join(lines)+'\nPASS ai-status\n'
        if op=='quota' and len(args)==2:
            require(args[1] in GROUPS)
            permitted(user==ADMIN or USERS[user]==args[1])
            group=args[1];d=self.snapshot(user)['groups'][group]
            return f"{group} tokens {d['tokens']} quota {d['quota']} remaining {d['remaining']}\nPASS ai-quota\n"
        if op in ('usage','bill','detail'):
            require((op=='usage' and len(args)==1) or len(args) in (2,3))
            month=args[1] if len(args)>1 else now()[:7]
            with self.db() as db:return monthly(db,user,op,month,args[2] if len(args)==3 else None)
        if op=='history' and len(args)==1:
            permitted(user==ADMIN)
            with self.db() as db:
                rows=[encode(dict(r)) for r in db.execute('SELECT * FROM changes ORDER BY id DESC LIMIT 30')]
            return '\n'.join(rows)+'\nPASS ai-history\n'
        raise Fail('INVALID',USAGE)


class Local(socketserver.StreamRequestHandler):
    def handle(self):
        import pwd
        self.connection.settimeout(12)
        try:
            pid,uid,_=struct.unpack('3i',self.connection.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
            name=pwd.getpwuid(uid).pw_name
            permitted(uid>=1000)
            line=self.rfile.readline(32769)
            require(line.endswith(b'\n') and len(line)<=32768)
            task=json.loads(line)
            result=[0,self.server.meter.command(name,pid,task)]
        except Fail as e:
            result=[1,str(e)+'\n']
        except Exception as e:
            print('CLI handler',type(e).__name__,flush=True)
            result=[1,'ERROR 请求失败，请检查本机 AI 服务\n']
        try:
            self.connection.settimeout(10)
            self.wfile.write(encode(result).encode()+b'\n')
        except OSError:
            pass

class Web(BaseHTTPRequestHandler):
    server_version='HPC-Lab'
    sys_version=''
    def log_message(self,*args):
        return # No user text, cookies, request lines or auth headers in logs.

    def headers_for(self,status,content_type,size=None):
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Cache-Control','no-store')
        self.send_header('Connection','close')
        if size is not None:self.send_header('Content-Length',str(size))
        self.end_headers()
        self.close_connection=True

    def reply(self,code,obj):
        body=encode(obj).encode()
        self.headers_for(code,'application/json; charset=utf-8',len(body))
        self.wfile.write(body)

    def sse(self,chunk=None):
        if self.disconnected:return
        try:
            if not self.started:
                self.started=True
                self.headers_for(200,'text/event-stream; charset=utf-8')
            self.wfile.write(b'data: '+(encode(chunk).encode() if chunk else b'[DONE]')+b'\n\n')
            self.wfile.flush()
        except OSError:
            # Finish metering even if the downstream user closed the tab.
            self.disconnected=True

    def dispatch(self):
        self.started=False
        self.disconnected=False
        try:self.process()
        except Fail as e:self.report_error(e)
        except (json.JSONDecodeError,ValueError,TypeError,UnicodeError,RecursionError):
            self.report_error(Fail('INVALID','仅接受合法的 UTF-8 纯文本请求'))
        except OSError:pass
        except Exception as e:
            print('Web handler',type(e).__name__,flush=True)
            self.report_error(Fail('ERROR','本机计量服务异常',500))

    def report_error(self,exc):
        data={'error':dict(message=str(exc),code=exc.code,type='hpc_lab')}
        try:
            if self.started:
                self.sse(data);self.sse()
            else:self.reply(exc.http,data)
        except OSError:pass

    def process(self):
        path=self.path.split('?',1)[0].rstrip('/')
        if self.command=='GET' and path=='/health':
            with self.server.meter.db() as db:
                if db.execute("SELECT 1 FROM events WHERE status='running' AND unixepoch()-unixepoch(created_utc)>300").fetchone():
                    return self.reply(503,{'ok':False})
            return self.reply(200,{'ok':True})
        headers=self.headers.get_all('Authorization',[])
        require(len(headers)==1 and hmac.compare_digest(headers[0].encode(),self.server.secret),
                'UNAUTHORIZED','需要专用服务认证',401)
        meter=self.server.meter
        if self.command=='GET' and path=='/v1/models':
            return self.reply(200,dict(object='list',data=[dict(id=meter.model,object='model',
                                                   created=0,owned_by='hpc-lab')]))
        require(self.command=='POST' and path=='/v1/chat/completions','NOT_FOUND','接口不存在',404)
        forwarded=self.headers.get_all('X-OpenWebUI-User-Email',[])
        permitted(len(forwarded)==1)
        member=EMAIL.get(forwarded[0].strip().lower())
        permitted(member in USERS)
        require(not self.headers.get('Transfer-Encoding') and
            len(self.headers.get_all('Content-Length',[]))==1 and
            self.headers.get_content_type()=='application/json','INVALID','仅支持具有长度的 JSON')
        size=int(self.headers.get('Content-Length','0'))
        require(0<size<=65536,'INVALID','请求长度超限',413)
        req=json.loads(self.rfile.read(size).decode())
        require(isinstance(req,dict))
        require(req.get('model')==meter.model,'MODEL','只允许本机已登记模型',403)
        # WebUI may advertise built-in tools even for plain browser chats.
        # Only the normalized messages and numeric limits reach Ollama. Never
        # forward declarations, executable callbacks, or tool result messages.
        require(req.get('n') in (None,1) and not req.get('functions')
                and req.get('tool_choice') in (None,'auto','none'),
                'INVALID','仅支持单条纯文本回答，不接受强制工具调用')
        limit=req.get('max_completion_tokens') or req.get('max_tokens') or DEFAULT
        require(type(limit) is int and limit>0)
        limit=min(CAP,limit)
        temperature=req.get('temperature')
        if temperature is None:temperature=0.1
        stream=req.get('stream',False)
        require(type(stream) is bool)
        opts=req.get('stream_options') or {}
        require(isinstance(opts,dict))
        base=dict(id='chatcmpl-'+os.urandom(12).hex(),created=int(time.time()),model=meter.model,
                  object='chat.completion.chunk' if stream else 'chat.completion')
        def chunk(delta,stop=None):
            return dict(base,choices=[dict(index=0,delta=delta,finish_reason=stop)])
        def emit(token):
            if not self.started:self.sse(chunk({'role':'assistant'}))
            self.sse(chunk({'content':token}))
        text,info,reason=meter.infer(member,req.get('messages'),limit,'webui',
            emit=emit if stream else None,temperature=temperature)
        usage=dict(prompt_tokens=info['input_tokens'],completion_tokens=info['output_tokens'],
                   total_tokens=info['tokens'])
        if stream:
            if not self.started:self.sse(chunk({'role':'assistant'}))
            self.sse(chunk({},reason))
            if opts.get('include_usage'):self.sse(dict(base,choices=[],usage=usage))
            self.sse()
        else:
            self.reply(200,dict(base,choices=[dict(index=0,message=dict(role='assistant',content=text),
                                                  finish_reason=reason)],usage=usage))
    do_GET=do_POST=dispatch

class Limited:
    daemon_threads=True
    request_queue_size=24
    def process_request(self,request,address):
        if not self.slots.acquire(False):
            self.shutdown_request(request)
            return
        try:
            request.settimeout(10)
            super().process_request(request,address)
        except Exception:
            self.slots.release()
            raise
    def process_request_thread(self,*args):
        try:super().process_request_thread(*args)
        finally:self.slots.release()

class API(Limited,ThreadingHTTPServer):
    slots=threading.BoundedSemaphore(16)
    def __init__(self,meter,key,port=WEB_PORT):
        self.meter=meter
        self.secret=b'Bearer '+key
        super().__init__(('127.0.0.1',port),Web)

def serve():
    import fcntl,pwd
    permitted(pwd.getpwuid(os.geteuid()).pw_name=='hpcai')
    for directory in (BASE,RUNTIME):
        meta=directory.lstat()
        permitted(stat.S_ISDIR(meta.st_mode) and meta.st_uid==os.geteuid() and not meta.st_mode&0o022)
    os.umask(0o077)
    key=KEY.read_bytes().strip()
    require(16<=len(key)<=512 and key.isascii() and all(33<=c<=126 for c in key),
            'SECRET','请配置专用认证文件')
    class Peer(Limited,socketserver.ThreadingUnixStreamServer):
        slots=threading.BoundedSemaphore(16)
    with open(BASE/'instance.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        meter=Meter(BASE,MODEL)
        if os.path.lexists(SOCKET):
            permitted(stat.S_ISSOCK(SOCKET.lstat().st_mode))
            SOCKET.unlink()
        with Peer(str(SOCKET),Local) as local, API(meter,key) as web:
            local.meter=meter
            SOCKET.chmod(0o666)
            meter.publish()
            for server in (local,web):
                threading.Thread(target=server.serve_forever,daemon=True).start()
            print('METER_READY',MODEL,WEB_PORT,flush=True)
            while True:
                time.sleep(3)
                try:meter.publish()
                except Exception as e:print('Meter snapshot',type(e).__name__,flush=True)

def client(args):
    if not args or args in (['-h'],['--help']):
        print(USAGE)
        return 0
    if args==['_serve']:
        serve()
        return 0
    request=dict(args=args,job=os.environ.get('SLURM_JOB_ID',''),
                 licenses=os.environ.get('SLURM_JOB_LICENSES',''))
    data=encode(request).encode()+b'\n'
    require(len(data)<=32768,'INVALID','输入超限')
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as conn:
        conn.settimeout(280 if args[0]=='ask' else 166)
        conn.connect(str(SOCKET))
        conn.sendall(data)
        line=conn.makefile('rb').readline(2_000_000)
        require(line.endswith(b'\n'),'ERROR','响应不完整')
        code,out=json.loads(line)
        (sys.stderr if code else sys.stdout).write(out)
        return code

if __name__=='__main__':
    try:sys.exit(client(sys.argv[1:]))
    except Fail as e:sys.exit(str(e))
    except (OSError,ValueError,sqlite3.Error) as e:
        sys.exit('lab-ai: '+type(e).__name__+'，请检查本机计量服务与授权')
