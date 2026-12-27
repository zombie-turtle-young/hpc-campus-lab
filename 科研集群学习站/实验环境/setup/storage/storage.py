#!/usr/bin/python3 -I
"""HPC-Lab private storage supervisor and allowlisted administrative operations."""
import os, time, json, sys, datetime as dt, errno, fcntl, socket, signal, subprocess as sp, secrets
from pathlib import Path
from urllib.request import urlopen
ROOT=Path('/srv/hpc-storage')
LIB=Path('/usr/local/lib/hpc-storage')
STATE=Path('/run/hpc-lab/storage-status.json')
BACKUP=Path('/var/lib/hpc-storage/backups/status.json')
IDS={'brain':301,'signal':302,'brain-test':391,'signal-test':392}
MAX={'brain':128,'signal':96}
M=1024*1024
def run(*cmd,timeout=8):
    return sp.check_output(cmd,timeout=timeout,encoding='utf-8',stderr=sp.STDOUT).strip()
def project_usage():
    if run('findmnt','-n','-o','FSTYPE','-M',ROOT)!='xfs':raise ValueError('Missing XFS')
    rows=run('/usr/sbin/xfs_quota','-x','-c','report -pbnN',ROOT)
    result={}
    for row in rows.splitlines():
        fields=row.split()
        for name,i in IDS.items():
            if fields and fields[0]=='#'+str(i):
                result[name]=dict(id=i,used=int(fields[1])*1024,limit=int(fields[3])*1024)
    if len(result)!=len(IDS) or any(q['limit']<=0 for q in result.values()):raise ValueError('Incomplete XFS project limits')
    return result
def healthy():
    src=run('findmnt','-n','-o','SOURCE,FSTYPE','-M','/shared').split()
    if src!=['127.0.0.1:/','nfs4']:raise ValueError('Missing /shared NFSv4 mount')
    with socket.create_connection(('127.0.0.1',2049),timeout=1):pass
    run('/usr/bin/stat','-f','/shared',timeout=3)
def read():
    now=time.time()
    r=dict(timestamp=int(now),groups={},nfs_up=0,errors=[],quota={})
    try:healthy();r['nfs_up']=1
    except Exception:r['errors'].append('NFS mount or connection unavailable')
    try:r['quota']=project_usage()
    except Exception:r['errors'].append('XFS quota unavailable')
    try:state=json.loads(BACKUP.read_text())['groups']
    except Exception:state={};r['errors'].append('Backup status unavailable')
    for g in MAX:
        item={k:v for k,v in state.get(g,{}).items() if k not in ('last_error',)}
        if r['nfs_up']:
            try:
                health=json.loads(run('/usr/local/bin/lab-catalog','_health',g,timeout=12))
                if health['project']!=g:raise ValueError()
                item.update(health)
            except Exception:r['errors'].append(g+' catalog unavailable')
        r['groups'][g]=item
    return r
def save(r):
    tmp=STATE.with_suffix('.tmp')
    tmp.write_text(json.dumps(r,ensure_ascii=False)+'\n')
    tmp.chmod(0o644);tmp.replace(STATE)
def live():
    data=json.loads(STATE.read_text())
    if time.time()-data['timestamp']>25:raise ValueError('存储采集超过 25 秒未更新')
    return data
def status():
    r=read()
    print('NFS4 127.0.0.1:/ → /shared', 'UP' if r['nfs_up'] else 'DOWN')
    print('XFS prjquota',ROOT)
    bad=bool(r['errors'])
    for g,q in r['quota'].items():print(g, 'project',q['id'],'used_KiB',q['used']//1024,'hard_MiB',q['limit']//M)
    for g,s in r['groups'].items():
        print(g,'catalog',s.get('registered'), 'verified',s.get('ok'),'backup',s.get('last_result'),'last_auto',s.get('last_auto_utc'))
        bad|=s.get('last_result')!='ok' or time.time()-s.get('last_auto_epoch',0)>420 or s.get('registered')!=s.get('ok')
    for msg in r['errors']:print('WARN',msg)
    print('WARN storage' if bad else 'PASS storage')
    return int(bad)
def api(port,path):
    with urlopen('http://127.0.0.1:'+str(port)+path,timeout=4) as f:return json.load(f)
def alarms(group=None,name=None):
    return [a for a in api(19093,'/api/v2/alerts') if a['labels']['alertname'].startswith('HpcStorage') and
            (group is None or (a['labels'].get('project')==group and a['labels']['alertname']==name))]
def wait(g,target,rule='HpcStorageIntegrity',since=None):
    end=time.monotonic()+65
    while time.monotonic()<end:
        events=[e for e in api(19100,'/events') if e.get('project')==g and e['alertname']==rule]
        if events and events[-1]['status']==target:
            last=events[-1]
            if (since is None or last['received_utc']>=since) and bool(alarms(g,rule))==(target=='firing'):
                if target=='firing' or any(e['status']=='firing' and e['startsAt']==last['startsAt'] and e['fingerprint']==last['fingerprint'] for e in events):
                    print(last['received_utc'],rule,g,target,last['fingerprint'],last['startsAt'])
                    print('PASS',target);return
        time.sleep(1)
    raise ValueError('未等到对应通知，请核对 lab-storage alerts 和 lab-monitor history')
def fill(g):
    # Run with the real project member UID. Never change a real project limit.
    import pwd
    if pwd.getpwuid(os.geteuid()).pw_name!=g+'01':raise ValueError('wrong role')
    project=g+'-test'
    path=Path('/shared')/project/('quota-'+secrets.token_hex(12))
    rule='HpcStorageQuotaHigh'
    stamp=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_DSYNC,0o600)
    try:
        wrote=0
        try:
            for _ in range(64):
                wrote+=os.write(fd,b'q'*(256*1024))
            os.fsync(fd)
        except OSError as e:
            if e.errno not in (errno.EDQUOT,errno.ENOSPC):raise
            print(errno.errorcode[e.errno],e.errno,'written',wrote,'bytes',project)
        else:raise ValueError('No quota refusal returned')
        print('FULL',project,flush=True)
        if sys.stdin.readline()!='release\n':raise ValueError('control session ended')
    finally:
        try:os.close(fd)
        finally:path.unlink(missing_ok=True)
def exercise(g):
    healthy()
    test=g+'-test';rule='HpcStorageQuotaHigh'
    before=project_usage()[test]
    if before['used']>65536 or before['limit']!=12*M:raise ValueError('测试配额区非空或限额与初始值不同，请先复核。')
    user=g+'01'
    since=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    cmd=['setpriv','--reuid='+user,'--regid='+user,'--init-groups','--no-new-privs','/usr/bin/python3','-I','-u',str(LIB/'storage.py'),'_fill',g]
    with sp.Popen(cmd,stdin=sp.PIPE,stdout=sp.PIPE,text=True) as child:
        try:
            for line in child.stdout:
                print(line.strip())
                if line.startswith('FULL '):break
            else:raise ValueError('写满验证中断，请检查 NFS 和项目配额')
            current=project_usage()[test]
            fs=os.statvfs(ROOT)
            print('XFS',current,'volume_free_bytes',fs.f_bavail*fs.f_frsize,'free_inodes',fs.f_favail)
            if current['used']<current['limit']*0.85 or fs.f_bavail*fs.f_frsize<32*M or fs.f_favail<512:
                raise ValueError('无法确认是项目硬限额，请检查整卷空间、inode 和项目用量。')
            wait(test,'firing',rule,since)
        finally:
            if child.poll() is None:
                try:child.stdin.write('release\n');child.stdin.flush()
                except BrokenPipeError:pass
                child.wait(timeout=12)
        if child.returncode:raise ValueError('检查测试区清理状态')
    wait(test,'resolved',rule,since)
    after=project_usage()[test]
    print('AFTER',after)
    if after['used']>65536:raise ValueError('测试项目未释放，请复查')
    print('PASS quota')
def serve():
    next_backup=0
    proc=None
    def stop(*_):raise SystemExit()
    signal.signal(signal.SIGTERM,stop)
    try:
        while True:
            try:
                if time.monotonic()>=next_backup and (proc is None or proc.poll() is not None):
                    proc=sp.Popen([str(LIB/'backup.py'),'tick'],stdin=sp.DEVNULL)
                    next_backup=time.monotonic()+30
                save(read())
            except Exception as e:print('storage loop',type(e).__name__,str(e)[:130],flush=True)
            time.sleep(3)
    finally:
        if proc and proc.poll() is None:
            try:proc.wait(timeout=12)
            except sp.TimeoutExpired:proc.terminate()
def main(a):
    if os.uname().nodename!='control':raise ValueError('HPC-Lab only')
    if len(a)==2 and a[0]=='_fill' and a[1] in MAX:return fill(a[1])
    if os.geteuid()!=0:raise ValueError('Use lab-storage via the teaching broker')
    if a==['_serve']:return serve()
    if a==['status']:return status()
    if a==['json']:print(json.dumps(live()));return
    if a==['alerts']:
        current=alarms()
        print('Active storage alerts',len(current))
        for item in current:print(item['labels']['alertname'],item['labels'].get('project','-'),item['status']['state'],item['annotations'].get('summary'))
        return
    if len(a)==3 and a[0]=='wait' and a[1] in MAX and a[2] in ('firing','resolved'):return wait(a[1],a[2])
    if len(a)==2 and a[0]=='quota' and a[1] in IDS:
        g=a[1]; q=project_usage()[g]
        print(g,'project',q['id'],'used_KiB',q['used']//1024,'hard_MiB',q['limit']//M)
        print('PASS quota-read');return
    if len(a) in (2,3) and a[1] in MAX:
        g=a[1]
        with open('/run/hpc-lab/storage-change.lock','a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            if a[0]=='exercise' and len(a)==2:return exercise(g)
            if a[0]=='set-quota' and len(a)==3 and a[2].isascii() and a[2].isdigit():
                size=int(a[2]);q=project_usage()[g]
                if not 32<=size<=MAX[g] or q['used']+M>size*M:raise ValueError('限额须在 32 至 '+str(MAX[g])+' MiB，且至少保留 1 MiB 余量')
                run('/usr/sbin/xfs_quota','-x','-c',f'limit -p bhard={size}m {IDS[g]}',ROOT)
                if project_usage()[g]['limit']!=size*M:raise ValueError('限额回读失败')
                print('PASS quota-update',g,q['limit']//M,'->',size,'MiB');return
    raise ValueError('lab-storage status | json | alerts | quota GROUP | set-quota GROUP MiB | exercise GROUP | wait GROUP firing/resolved')
if __name__=='__main__':
    try:sys.exit(main(sys.argv[1:]))
    except Exception as exc:sys.exit('storage: '+str(exc)[:320])
