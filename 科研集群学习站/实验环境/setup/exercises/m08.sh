#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
test -s m07.pair || { echo '请先完成第 7 课'; exit 1; }
python3 - <<'PY' | tee m08.timeline
from pathlib import Path
from datetime import datetime
import json
a,b=json.loads(Path('m07.pair').read_text())
def utc(value):
    return datetime.fromisoformat(value.replace('Z','+00:00'))
assert (a['status'],b['status'])==('firing','resolved')
assert a['startsAt']==b['startsAt'] and a['fingerprint']==b['fingerprint']
print('Node',a['node'],'Alert',a['alertname'])
print('Start',a['startsAt'],'End',b['endsAt'])
print('Firing delivered',a['received_utc'])
print('Resolved delivered',b['received_utc'])
print('Notification interval (s)',(utc(b['received_utc'])-utc(a['received_utc'])).total_seconds())
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY' | tee m08.range
import json,urllib.parse,urllib.request,datetime
from pathlib import Path
start=int(Path('m07.start').read_text())-10
end=int(Path('m07.end').read_text())
assert 0<end-start<240
params={'query':'hpc_node_available{job="hpc-lab"}','start':start,'end':end,'step':'2s'}
u='http://127.0.0.1:19090/api/v1/query_range?'+urllib.parse.urlencode(params)
with urllib.request.urlopen(u,timeout=5) as f:
    data=json.load(f)['data']['result']
nodes={}
for series in data:
    n=series['metric']['node']
    nodes[n]=[float(v) for t,v in series['values']]
    print(n,[(datetime.datetime.fromtimestamp(t,datetime.timezone.utc).strftime('%H:%M:%S'),v) for t,v in series['values']])
assert 0 in nodes['c02'] and nodes['c02'][-1]==1
assert min(nodes['c01'])==1
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
test "$(sinfo -N -h -n c02 -o '%T')" = idle
srun -A training -N1 -n1 -c1 -w c02 --immediate=15 -t 1 \
  bash -c 'echo "$SLURM_JOB_ID $(hostname) $(id -un)"' </dev/null | tee m08.probe
grep -Eq '^[0-9]+ c02 trainee$' m08.probe
test -s m08.range
lab-monitor alerts
echo PASS m08
)
