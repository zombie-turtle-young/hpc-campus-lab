#!/usr/bin/python3 -I
"""Only the root broker and the supervisor can run this bounded exercise."""
import os,sys,subprocess as sp,time,pathlib,json,secrets,fcntl,re,datetime
if os.geteuid()!=0 or os.uname().nodename!='control':sys.exit('Only inside HPC-Lab')
base=pathlib.Path('/var/lib/hpc-lab')
marker=base/'monitor-drill.json'
def run(*args):
    return sp.check_output(args,timeout=6,text=True,stderr=sp.STDOUT).strip()
def audit(label,d):
    with open(base/'teaching-audit.jsonl','a') as f:
        print(json.dumps([datetime.datetime.now(datetime.timezone.utc).isoformat(),'monitor',label,d['reason']]),file=f)
def node():
    text=run('scontrol','show','node','c02','-o')
    fields=dict(re.findall(r'(\w+)=([^\s]+)',text))
    assert fields['NodeName']=='c02'
    return fields
def change(mode):
    if mode not in ['drain','restore','watch']:return 2
    previous=json.loads(marker.read_text()) if marker.exists() else None
    if mode=='watch' and (not previous or time.time()<previous['expires']):return
    if not previous and mode=='restore':
        print('没有本次演练标记，不更改节点。');return
    if run('scontrol','show','config').split('ClusterName',1)[1].splitlines()[0].split('=')[-1].strip()!='hpc-lab':
        raise ValueError('Wrong cluster')
    info=node()
    if mode=='drain':
        if previous:sys.exit('已有演练记录，请先排查并执行 lab-monitor restore。')
        if info.get('State')!='IDLE' or info.get('CPUAlloc')!='0' or run('squeue','-ah','-o','%i'):
            sys.exit('需要空队列且 c02 为 IDLE。未改动节点，请稍后再试。')
        d=dict(reason='HPC-Lab-drill-'+secrets.token_hex(5),began=time.time(),expires=time.time()+120)
        tmp=marker.with_suffix('.new')
        tmp.write_text(json.dumps(d)+'\n')
        os.chmod(tmp,0o644)
        tmp.replace(marker)
        run('scontrol','update','NodeName=c02','State=DRAIN','Reason='+d['reason'])
        audit('DRAIN',d)
        print('DRAIN c02', d['reason'], '120s 自动回退。用 lab-monitor restore 提前恢复。')
    else:
        if 'DRAIN' in info['State'] and info.get('Reason')==previous['reason']:
            if 'DOWN' in info['State'] or 'NOT_RESPONDING' in info['State']:
                sys.exit('节点出现其他故障，保留状态，请检查 slurmd。')
            run('scontrol','update','NodeName=c02','State=RESUME')
            if 'DRAIN' in node()['State']:sys.exit('恢复未生效，请复核 sinfo -R。')
            audit('AUTO_RESUME' if mode=='watch' else 'RESUME',previous)
            print('RESUME c02',previous['reason'])
        elif 'DRAIN' in info['State']:
            audit('SKIP_OTHER_REASON',previous)
            print('原因与演练记录不同，未更改节点，请联系维护负责人。')
            marker.unlink()
            return 1
        else:print('c02 已离开 DRAIN，未发出状态变更。')
        marker.unlink()
if __name__=='__main__':
    with open('/run/hpc-lab/drill.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        try:sys.exit(change(sys.argv[1]))
        except sp.CalledProcessError as e:sys.exit(e.output)
