#!/usr/bin/python3 -I
import os, pathlib, time, pwd, subprocess as sp, signal, sys, json
from datetime import datetime, timezone
root='/opt/hpc-monitor/'
lib='/usr/local/lib/hpc-monitor/'
cfg='/etc/hpc-monitor/'
store='/var/lib/hpc-monitor/'
logs=pathlib.Path('/var/log/hpc-lab')
assert os.getuid()==0 and os.uname().nodename=='control'
ids=[pwd.getpwnam(n).pw_uid for n in ('trainee','hpcmon')]
stop=False
def stopping(*args):
    global stop
    stop=True
signal.signal(signal.SIGTERM,stopping)
signal.signal(signal.SIGINT,stopping)
def guard():
    # Added to this lab's fresh private netns only. Never load a host ruleset.
    if os.stat('/proc/self/ns/net').st_ino==os.stat('/proc/1/ns/net').st_ino:sys.exit('not a private network namespace')
    if sp.run(['nft','list','table','ip','labmon'],stdout=sp.DEVNULL,stderr=sp.DEVNULL).returncode:
        rules='''add table ip labmon
add chain ip labmon local { type filter hook output priority 0; policy accept; }
add rule ip labmon local ip daddr 127.0.0.1 tcp dport { 13000, 19090, 19093, 19100 } meta skuid != { 0, %d, %d } drop
'''%tuple(ids)
        sp.run(['nft','-f','-'],input=rules,text=True,check=True)
guard()
services={
    'exporter':('trainee',['/usr/bin/python3','-I','-u',lib+'exporter.py']),
    'alertmanager':('hpcmon',[root+'alertmanager/alertmanager','--config.file='+cfg+'alertmanager.yml','--storage.path='+store+'alertmanager','--web.listen-address=127.0.0.1:19093','--cluster.listen-address=','--data.retention=120h']),
    'prometheus':('hpcmon',[root+'prometheus/prometheus','--config.file='+cfg+'prometheus.yml','--storage.tsdb.path='+store+'prometheus','--web.listen-address=127.0.0.1:19090','--storage.tsdb.retention.time=7d','--storage.tsdb.retention.size=512MB','--query.max-concurrency=6']),
    'grafana':('hpcmon',[root+'grafana/bin/grafana','server','--homepath',root+'grafana','--config',cfg+'grafana/grafana.ini'])
}
running={}
retry={}
def launch(n):
    user,cmd=services[n]
    env=dict(HOME=pwd.getpwnam(user).pw_dir,USER=user,PATH='/usr/local/bin:/usr/sbin:/usr/bin:/bin',LANG='C.UTF-8',TZ='UTC',GOMAXPROCS='2')
    with (logs/('monitor-'+n+'.log')).open('ab') as handle:
        running[n]=sp.Popen(['setpriv','--reuid='+user,'--regid='+user,'--init-groups','--no-new-privs']+cmd,
                            cwd='/',env=env,stdin=sp.DEVNULL,stdout=handle,stderr=sp.STDOUT)
    print(datetime.now(timezone.utc),n,'pid',running[n].pid,flush=True)
def watchdog():
    marker=pathlib.Path('/var/lib/hpc-lab/monitor-drill.json')
    if marker.exists() and time.time()>=json.loads(marker.read_text())['expires']:
        sp.run([lib+'drill.py','watch'],timeout=22)
try:
    while not stop:
        try:watchdog()
        except Exception as e:print('watchdog',e,flush=True)
        for n in services:
            if n in running and running[n].poll() is None:continue
            if time.monotonic()>=retry.get(n,0):
                retry[n]=time.monotonic()+8
                try:launch(n)
                except OSError as e:print(n,e,flush=True)
        time.sleep(.7)
finally:
    for p in running.values():
        if p.poll() is None:p.terminate()
    for p in running.values():
        try:p.wait(timeout=7)
        except sp.TimeoutExpired:p.kill()
