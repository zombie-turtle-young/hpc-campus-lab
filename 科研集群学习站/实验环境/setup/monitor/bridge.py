#!/usr/bin/python3 -I
"""Frame local read-only HTTP results over WSL stdio. No network port on Windows."""
import sys,os,json,http.client,base64,threading,urllib.parse,runpy
from concurrent.futures import ThreadPoolExecutor
if os.getuid()==0 or os.environ.get('USER')!='trainee':sys.exit(1)
metrics=runpy.run_path('/usr/local/lib/hpc-monitor/cli.py')['report']
output=threading.Lock()
def handle(req):
    try:
        path=req['url']
        if path=='/terminal/monitor':
            content=json.dumps(metrics(),ensure_ascii=False).encode()
            status,headers=200,{'content-type':'application/json; charset=utf-8'}
        else:
            method=req['method']
            assert path.startswith('/grafana/') and (method=='GET' or (method=='POST' and path.split('?')[0] in ('/grafana/api/ds/query','/grafana/ofrep/v1/evaluate/flags')))
            assert not any(c in path for c in '\r\n\\') and '..' not in urllib.parse.unquote(path.split('?')[0]).split('/')
            c=http.client.HTTPConnection('127.0.0.1',13000,timeout=25)
            try:
                fields={'Host':'127.0.0.1:18742','Accept-Encoding':'gzip','Origin':'http://127.0.0.1:18742','X-Forwarded-Proto':'http','Content-Type':'application/json','Accept':req['accept']}
                c.request(method,path,base64.b64decode(req['body']) if method=='POST' else None,fields)
                r=c.getresponse()
                headers={k.lower():v for k,v in r.getheaders() if k.lower() in ('content-type','content-encoding','location','vary','etag','cache-control')}
                content=r.read(32000000)
                status=r.status
            finally:c.close()
    except Exception:
        status,headers,content=502,{'content-type':'text/plain'},b'Check lab-monitor status'
    result=dict(id=req['id'],status=status,headers=headers,body=base64.b64encode(content).decode())
    with output:print(json.dumps(result,separators=(',',':')),flush=True)
with ThreadPoolExecutor(max_workers=10) as pool:
    for line in sys.stdin.buffer:
        pool.submit(handle,json.loads(line))
