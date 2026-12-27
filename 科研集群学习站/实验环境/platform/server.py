"""Local teaching portal. No shell endpoint. Session identity determines every scope."""
import datetime as dt,os,pwd,sys,sqlite3,json,time,threading,hashlib,secrets,re,socket,traceback
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from http.cookies import SimpleCookie
from contextlib import contextmanager
from urllib.parse import urlsplit,parse_qs
BASE=Path(__file__).resolve().parent
STATE=Path('/var/lib/hpc-portal/private')
PASS=STATE/'bootstrap.json'
LOCAL='127.0.0.1:18746'
ORIGIN='http://'+LOCAL
GROUPS=('brain','signal')
DOOR=threading.RLock()
LOGINS=threading.Semaphore(2)
BAD={}
def now():return dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
class Fault(Exception):
    def __init__(self,msg,code=400):self.code=code;super().__init__(msg)
def check(test,msg='请求字段不正确。',code=400):
    if not test:raise Fault(msg,code)
def allow(test):check(test,'当前身份没有此操作权限。',403)
def text(s,n=160):
    check(isinstance(s,str) and 0<len(s.strip())<=n and not re.search(r'[\x00-\x08\x0b-\x1f\x7f]',s.strip()),'请输入 1 到 '+str(n)+' 个有效字符。')
    return s.strip()
def num(s):check(type(s)is int and 0<=s<=10_000_000,'需要合法整数。');return s
def group(s):check(s in GROUPS,'请选择课题组。');return s
def valid_pass(s):check(isinstance(s,str) and 12<=len(s)<=72 and s.strip() and '\0' not in s,'密码长度为 12 到 72 个字符。');return s
def derive(password,salt=None):
    salt=salt or secrets.token_hex(16)
    with LOGINS:
        key=hashlib.scrypt(password.encode(),salt=bytes.fromhex(salt),n=16384,r=8,p=1)
    return salt+'.'+key.hex()
def verifies(password,stored):
    return secrets.compare_digest(derive(password,stored.split('.')[0]),stored)
def digest(token):return hashlib.sha256(token.encode()).hexdigest()
@contextmanager
def db():
    d=sqlite3.connect(STATE/'portal.db',timeout=22);d.row_factory=sqlite3.Row
    d.execute('PRAGMA foreign_keys=ON')
    try:
        with d:yield d
    finally:d.close()
def audit(d,name,group,op,detail):
    d.execute('insert into events(at,name,org,action,detail) values(?,?,?,?,?)',(now(),name,group,op,detail[:300]))
def bootstrap():
    with db() as d:
        d.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,role TEXT,org TEXT,linux TEXT UNIQUE,active INTEGER,accelerator INTEGER,pw TEXT);
        CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,name TEXT REFERENCES users(name),csrf TEXT,expires INTEGER);
        CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY,type TEXT,name TEXT,org TEXT,resource TEXT,value INTEGER,reason TEXT,status TEXT,at TEXT,reviewer TEXT DEFAULT '',comment TEXT DEFAULT '',pw TEXT DEFAULT '',seat TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT,name TEXT,org TEXT,action TEXT,detail TEXT);
        """)
        if not d.execute('select count(*) from users').fetchone()[0]:
            raw={n:secrets.token_urlsafe(17) for n in ('admin','brain01','brain02','signal01','signal02')}
            for name,password in raw.items():
                admin=name=='admin'
                d.execute('insert into users values(?,?,?,?,1,?,?)',(name,'admin' if admin else ('leader' if name.endswith('01') else 'user'),'' if admin else name[:-2],None if admin else name,1,derive(password)))
            PASS.write_text(json.dumps(raw));PASS.chmod(0o600)
            audit(d,'admin','','初始化','已关联两个课题组和四个已有 Linux 账户。')
        d.execute('delete from sessions where expires<=?',(int(time.time()),))
def worker(op,*args):
    try:
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(200)
            client.connect('/run/hpc-portal/worker.sock')
            client.sendall(json.dumps([op,args],ensure_ascii=False).encode()+b'\n')
            with client.makefile('rb') as f:reply=json.loads(f.readline(16_000_000))
    except (ValueError,OSError):raise Fault('服务暂时没有响应，请先刷新并核对状态。',503)
    if 'error' in reply:raise Fault(reply['error'],409)
    return reply['result']
def sample():
    while True:
        try:worker('snapshot')
        except Exception as e:print('存储采样异常',type(e).__name__,flush=True)
        time.sleep(300)
def public(row):
    return dict(name=row['name'],group=row['org'],role=row['role'],active=bool(row['active']),accelerator=bool(row['accelerator']),linux=row['linux'] or '')
def scope(u,alias=''):
    if u['role']=='admin':return '1',[]
    key='org' if u['role']=='leader' else 'name'
    return alias+key+'=?',[u[key]]
def actor(d,u,target=None,org=None):
    if u['role']!='admin':
        allow(not target or target==u['linux']);allow(not org or org==u['org'])
        return u
    if not target:target=group(org)+'01'
    row=d.execute('select * from users where linux=?',(text(target,32),)).fetchone()
    check(row and (not org or row['org']==org),'请选择组内成员。')
    return row
def canreview(u,r):
    return (u['name']!=r['name'] and (r['status']=='admin' and u['role']=='admin'
          or r['status']=='leader' and u['role']=='leader' and r['org']==u['org']))
def policy(g,k,v,apply=False):
    group(g);num(v)
    limits={'cpu':(1,4),'gpu':(0,1),'storage':(32,128 if g=='brain' else 96),'tokens':(0,10000000)}
    check(k in tuple(limits),'配额项目无效。')
    lo,hi=limits[k]
    check(lo<=v<=hi,f'额度须在 {lo} 至 {hi} 之间。')
    if apply:return worker('gpulimit',g,v) if k=='gpu' else worker('set_quota',g,k,v)
def ask(d,kind,name,org,resource,value,reason,pw=''):
    check(not d.execute("select id from requests where type=? and name=? and resource=? and status in ('leader','admin')",(kind,name,resource)).fetchone(),'已有待处理的同类申请。',409)
    stage='admin' if kind=='quota' else 'leader'
    r=d.execute('insert into requests(type,name,org,resource,value,reason,status,at,pw) values(?,?,?,?,?,?,?,?,?)',
            (kind,name,org,resource,value,text(reason),stage,now(),pw))
    audit(d,name,org,'提交申请',f"#{r.lastrowid} {kind} {resource} {value or ''}")
    return dict(message='申请已提交，等待'+('管理员' if stage=='admin' else '本组负责人')+'审批。',id=r.lastrowid)
def review(d,u,data):
    rid=num(data.get('id'));decision=data.get('approve');memo=text(data.get('comment'))
    check(type(decision)is bool)
    r=d.execute('select * from requests where id=?',(rid,)).fetchone()
    allow(r and canreview(u,r))
    state='rejected' if not decision else ('admin' if r['status']=='leader' else 'approved')
    g,n,kind=r['org'],r['name'],r['type']
    result=''
    if state=='approved':
        if kind=='account':
            check(not d.execute('select 1 from users where name=?',(n,)).fetchone(),'账户名已存在。')
            seat=r['seat']
            if not seat:
                taken={row[0] for row in d.execute("select linux from users union select seat from requests where seat!=''")}
                seat=next((g+f'0{i}' for i in range(3,10) if g+f'0{i}' not in taken),None)
                check(seat,'本组教学 UID 已用完。',409)
                d.execute('update requests set seat=? where id=?',(seat,rid));d.commit()
            worker('enroll',seat)
            d.execute("insert into users values(?,'user',?,?,1,0,?)",(n,g,seat,r['pw']))
            result='已开通 '+n+' → '+seat+'，具备计算与共享存储权限。'
        elif kind=='accelerator':
            row=d.execute('select * from users where name=? and org=?',(n,g)).fetchone()
            check(row and row['active'],'该账户当前已停用。')
            worker('policy',row['linux'],'grant',True)
            d.execute('update users set accelerator=1 where name=?',(n,))
            result='GPU 与本地模型权限已生效。'
        elif kind=='quota':
            result=policy(g,r['resource'],r['value'],True)
    d.execute("update requests set status=?,reviewer=?,comment=?,pw=case when ?='admin' then pw else '' end where id=?",
        (state,u['name'],memo,state,rid))
    audit(d,u['name'],g,'审批 '+state,f'#{rid} {n} {kind} {memo} {result}')
    return dict(message=result or ('已驳回。' if state=='rejected' else '初审通过，等待管理员复核。'))
def limited(key):
    recent=[x for x in BAD.get(key,[]) if x>time.time()-60]
    if len(BAD)>300:BAD.clear()
    BAD[key]=recent
    check(len(recent)<10,'尝试过于频繁，请稍后再试。',429)
    recent.append(time.time())
class Handler(BaseHTTPRequestHandler):
    server_version='HPC-Lab';sys_version=''
    def log_message(self,*args):pass
    def setup(self):
        super().setup();self.connection.settimeout(12)
    def send(self,body,status=200,mime='application/json; charset=utf-8',extra=None):
        if not isinstance(body,bytes):body=json.dumps(body,ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        css=" 'unsafe-inline'" if self.path.split('?')[0]=='/guide' else ''
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self'"+css+"; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; object-src 'none'; base-uri 'none'")
        for k,v in (extra or {}).items():self.send_header(k,v)
        self.end_headers();self.wfile.write(body)
    def run(self):
        try:return self.route()
        except Fault as e:self.send({'error':str(e)},e.code)
        except (BrokenPipeError,ConnectionResetError):pass
        except (TypeError,ValueError,KeyError,UnicodeDecodeError):
            self.send({'error':'请求格式错误，请检查必填项。'},400)
        except Exception:
            traceback.print_exc(limit=6)
            self.send({'error':'平台内部异常，请检查服务日志。'},500)
    do_POST=do_GET=run
    def route(self):
        check(self.headers.get_all('Host')==[LOCAL],'请使用 http://'+LOCAL,403)
        link=urlsplit(self.path);path=link.path;post=self.command=='POST'
        if not post and not path.startswith('/api/'):
            if path in ('/','/index.html'):path='/index.html'
            names={'index.html':'text/html; charset=utf-8','styles.css':'text/css; charset=utf-8','app.js':'text/javascript; charset=utf-8','mark.svg':'image/svg+xml'}
            if path=='/guide':return self.send((BASE/'guide.html').read_bytes(),mime=names['index.html'])
            check(path[1:] in names,'无此页面。',404)
            return self.send((BASE/'public'/path[1:]).read_bytes(),mime=names[path[1:]])
        check(path.startswith('/api/'),'无此接口。',404)
        op=path[5:]
        if not post and op=='health':return self.send(dict(ok=True,launch_id=self.server.launch_id))
        if post:
            allow(self.headers.get('X-Portal')=='1' and self.headers.get('Origin') in (None,ORIGIN))
            check(self.headers.get_content_type()=='application/json' and not self.headers.get('Transfer-Encoding'))
            size=int(self.headers.get('Content-Length','0'));check(0<size<=8192)
            data=json.loads(self.rfile.read(size).decode());check(type(data)is dict)
        else:data={k:v[0] for k,v in parse_qs(link.query,max_num_fields=12).items()}
        raw=SimpleCookie(self.headers.get('Cookie',''))
        # Browsers share cookies across ports. Derive the name from the configured
        # listener, never a request header. Two lab sessions can then coexist.
        cookie_name='hpc_portal_'+LOCAL.rsplit(':',1)[1]
        sid=digest(raw[cookie_name].value) if cookie_name in raw else ''
        extra={}
        with db() as d:
            if post and op in ('login','register'):
                name=text(data.get('name'),20)
                check(re.fullmatch('[a-z][a-z0-9_]{2,19}',name),'用户名须 3 至 20 位，以小写字母开头，只含小写字母、数字或下划线。')
                pw=valid_pass(data.get('password'))
                if op=='register':
                    limited('register')
                    check(not re.fullmatch('(brain|signal)[0-9]+|admin|trainee|root',name),'该名称已保留。')
                    with DOOR:
                        check(not d.execute('select 1 from users where name=?',(name,)).fetchone(),'该名称已使用。')
                        result=ask(d,'account',name,group(data['group']),'',0,data['reason'],derive(pw))
                        d.commit()
                    return self.send(result)
                limited('login:'+name)
                u=d.execute('select * from users where name=?',(name,)).fetchone()
                check(u and u['active'] and verifies(pw,u['pw']),'用户名或密码错误，或账户尚未获准登录。',401)
                BAD.pop('login:'+name,None)
                token=secrets.token_urlsafe(32);csrf=secrets.token_urlsafe(24)
                d.execute('delete from sessions where id=? or expires<=?',(sid,int(time.time())))
                d.execute('insert into sessions values(?,?,?,?)',(digest(token),name,csrf,int(time.time())+28800))
                audit(d,name,u['org'],'登录','统一工作台');d.commit()
                extra['Set-Cookie']=cookie_name+'='+token+'; Path=/api; HttpOnly; SameSite=Strict; Max-Age=28800'
                return self.send(dict(user=public(u),csrf=csrf),extra=extra)
            def session():
                u=d.execute("select u.*,s.csrf from sessions s join users u on s.name=u.name where s.id=? and s.expires>? and u.active=1",(sid,int(time.time()))).fetchone()
                check(u,'请登录或重新验证身份。',401)
                if post:allow(secrets.compare_digest(u['csrf'],self.headers.get('X-CSRF','')))
                return u
            if post:
                with DOOR:
                    u=session()
                    if op=='logout':
                        d.execute('delete from sessions where id=?',(sid,))
                        extra['Set-Cookie']=cookie_name+'=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0'
                        obj=dict(message='已退出。')
                    else:obj=change(d,u,op,data,sid)
                    d.commit()
            else:
                u=session()
                if op=='me':obj=dict(user=public(u),csrf=u['csrf'])
                else:obj=query(d,u,op,data)
                if op=='export':
                    d.commit()
                    extra['Content-Disposition']='attachment; filename="HPC-'+data['month']+'-'+(data.get('group') or u['org'] or 'all')+'.csv"'
                    return self.send(obj.encode('utf-8-sig'),mime='text/csv; charset=utf-8',extra=extra)
        self.send(obj,extra=extra)

def jobs(d,u):
    clause,params=scope(u)
    people=[r[0] for r in d.execute('select linux from users where linux is not null and '+clause,params)]
    return worker('jobs',people)
def findjob(d,u,ident):
    ident=str(ident)
    item=next((j for j in jobs(d,u) if j['id']==ident),None)
    check(item,'作业不存在、超出 7 天窗口或不在你的管理范围内。',404)
    return item
def query(d,u,op,data):
    clause,params=scope(u)
    if op=='users':
        return dict(items=[public(r) for r in d.execute('select * from users where '+clause+' order by org,linux',params)])
    if op=='requests':
        rows=[]
        for row in d.execute('select id,type,name,org,resource,value,reason,status,at,reviewer,comment from requests where '+clause+' order by id desc limit 250',params):
            v=dict(row);v['group']=v.pop('org');v['can_review']=canreview(u,row);rows.append(v)
        return dict(items=rows)
    if op=='audit':
        rows=[]
        for row in d.execute('select at,name,org,action,detail from events where '+clause+' order by id desc limit 180',params):
            v=dict(row);v['group']=v.pop('org');rows.append(v)
        return dict(items=rows)
    if op=='overview':
        report=worker('overview')
        if u['role']!='admin':report['groups']={u['org']:report['groups'][u['org']]}
        return report
    if op=='jobs':return dict(items=jobs(d,u))
    if op=='output':
        row=findjob(d,u,data['id'])
        return dict(output=worker('output',row['user'],row['id']))
    if op=='storage':
        who=actor(d,u,data.get('user'),data.get('group') or u['org'] or 'brain')
        return worker('storage',who['linux'],'list','')
    if op in ('billing','export'):
        month=data.get('month') or now()[:7];data['month']=month
        check(isinstance(month,str) and re.fullmatch(r'20\d\d-(?:0[1-9]|1[0-2])',month),'请按 YYYY-MM 选择账期。')
        g=data.get('group') or u['org'] or None
        if g:group(g)
        allow(u['role']=='admin' or g==u['org'])
        obj=worker('csv' if op=='export' else 'report',month,g,u['linux'] if u['role']=='user' else None)
        if op=='export':audit(d,u['name'],g or '','导出账单',month+' '+(g or '全平台')+' '+u['role'])
        return obj
    raise Fault('无此接口。',404)
def change(d,u,op,data,sid):
    n,g,role=u['name'],u['org'],u['role']
    admin=role=='admin'
    key=data.get('resource')
    if op=='password':
        check(verifies(valid_pass(data.get('old')),u['pw']),'当前密码不正确。',403)
        new=valid_pass(data.get('password'))
        check(new!=data.get('old'),'请输入不同的新密码。')
        d.execute('update users set pw=? where name=?',(derive(new),n))
        d.execute('delete from sessions where name=? and id!=?',(n,sid))
        raw=json.loads(PASS.read_text())
        if n in raw:
            raw.pop(n)
            tmp=PASS.with_suffix('.new')
            tmp.write_text(json.dumps(raw));tmp.chmod(0o600);tmp.replace(PASS)
        audit(d,n,g,'修改密码','已注销其他会话')
        return dict(message='密码已更新。')
    if op=='request':
        kind=data.get('type')
        if kind=='accelerator':
            allow(role=='user' and not u['accelerator'])
            return ask(d,kind,n,g,'gpu',1,data['reason'])
        allow(kind=='quota' and role=='leader')
        v=data.get('value')
        policy(g,key,v)
        return ask(d,kind,n,g,key,v,data['reason'])
    if op=='review':return review(d,u,data)
    if op=='member':
        allow(admin)
        target=d.execute('select * from users where name=?',(text(data.get('name'),20),)).fetchone()
        mode=data.get('action')
        check(target and target['role']!='admin' and mode in ('grant','revoke','enable','disable'),'请选择非管理员成员与操作。')
        flag='active' if mode in ('enable','disable') else 'accelerator'
        val=int(mode in ('grant','enable'))
        check(val!=target[flag] and (flag=='active' or target['active']),'操作与当前状态不匹配。')
        worker('policy',target['linux'],mode,bool(target['accelerator']))
        d.execute('update users set '+flag+'=? where name=?',(val,target['name']))
        if mode=='disable':d.execute('delete from sessions where name=?',(target['name'],))
        audit(d,n,target['org'],'成员 '+mode,target['name']+' / '+target['linux'])
        return dict(message='成员状态已更新。已运行的作业可在作业页单独处理。')
    if op=='quota':
        allow(admin)
        org=group(data['group'])
        value=data.get('value')
        result=policy(org,key,value,True)
        audit(d,n,org,'调整配额',f'{key} → {value}')
        return dict(message=result or '配额已生效。')
    if op=='submit':
        who=actor(d,u,data.get('user'))
        allow(who['active'])
        kind=data.get('kind')
        check(kind in ('cpu','gpu','ai'),'作业类型不正确。')
        cpus=num(data.get('cpus',1));seconds=num(data.get('seconds',10))
        check(1<=cpus<=2 and 5<=seconds<=90,'核数或演示时长超出范围。')
        if kind!='cpu':allow(who['accelerator'])
        stat=worker('overview');cap=stat['groups'][who['org']]
        check(cpus<=min(cap['cpu'] or 0,2 if who['org']=='brain' else 1),'申请核数超过组额度或单作业限制。')
        if kind!='cpu':
            check(cap['gpu']>0 and stat['gpu'],'本组 GPU 配额为零或显卡暂不可用。',409)
        if kind=='ai':
            check(stat['services']['ollama'] and stat['services']['gateway'],'请先确认模型和网关启动。',409)
            check(cap['tokens']>cap['used_tokens'],'本组本月模型额度已用完。',409)
        prompt=text(data.get('prompt'),300) if kind=='ai' else ''
        jid=worker('submit',who['linux'],kind,cpus,seconds,prompt)
        audit(d,n,who['org'],'提交作业',f"#{jid} · {kind} · {who['linux']}")
        return dict(id=jid,message='已提交 Slurm 作业 '+jid)
    if op=='cancel':
        job=findjob(d,u,data.get('id'))
        msg=worker('cancel',job['user'],job['id'])
        audit(d,n,job['group'],'申请取消作业','#'+job['id']+' '+job['user'])
        return dict(message=msg)
    if op=='storage':
        who=actor(d,u,data.get('user'),data.get('group') or g or 'brain')
        action=data.get('action')
        allow(who['active'] and (action in ('list','create') or (role!='user' and action in ('versions','backup','verify','restore'))))
        ref=data.get('ref') or ''
        check(isinstance(ref,str) and len(ref)<=160)
        result=worker('storage',who['linux'],action,ref)
        if action not in ('list','versions'):
            audit(d,n,who['org'],'存储 '+action,who['linux']+' '+ref)
            if action in ('create','restore'):
                try:worker('snapshot')
                except Fault:result['message']+=' 采样待重试。'
        return result
    raise Fault('无此操作。',404)
if __name__=='__main__':
    assert pwd.getpwuid(os.getuid()).pw_name=='hpcportal' and os.uname().nodename=='control'
    launch_id=os.environ.pop('HPC_PORTAL_LAUNCH_ID','')
    if not re.fullmatch('[0-9a-f]{32}',launch_id):raise RuntimeError('Missing portal launch ID')
    os.umask(0o077)
    bootstrap()
    threading.Thread(target=sample,daemon=True).start()
    http=ThreadingHTTPServer(('127.0.0.1',18746),Handler,bind_and_activate=False)
    http.launch_id=launch_id
    http.socket.close();http.socket=socket.socket(fileno=int(sys.argv[1]))
    print('PORTAL_READY',flush=True)
    http.serve_forever()
