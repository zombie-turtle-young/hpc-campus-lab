#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
sinfo -N -h -o '%N|%T|%C|%E' | tee m07.before
squeue -a -h -o '%i|%T|%R' | tee m07.queue
test ! -s m07.queue
grep -q '^c01|idle|' m07.before
grep -q '^c02|idle|' m07.before
lab-monitor status
lab-monitor alerts
echo READY_TO_DRAIN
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
test -z "$(squeue -a -h -o '%i')"
test "$(sinfo -N -h -n c02 -o '%T')" = idle
test "$(sinfo -N -h -n c01 -o '%T')" = idle
python3 - <<'PY'
import json
from pathlib import Path
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
    Path('m07.prior').write_text(json.dumps(json.load(r)))
PY
date -u +%s | tee m07.start
lab-monitor drain
trap 'lab-monitor restore' EXIT
sinfo -R | tee m07.reason
scontrol show node c02 | tee m07.drain
grep -qi 'DRAIN' m07.drain
lab-monitor wait firing | tee m07.firing
grep -F 'PASS firing' m07.firing
lab-monitor alerts | tee m07.active
sinfo -N -o '%N %T %C %E' | tee m07.impact
lab-monitor restore
trap - EXIT
lab-monitor wait resolved | tee m07.resolved
grep -F 'PASS resolved' m07.resolved
date -u +%s | tee m07.end
sinfo -N -h -o '%N|%T|%C|%E' | tee m07.after
grep -q '^c02|idle|' m07.after
lab-monitor history | tee m07.history
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY'
import json
from pathlib import Path
from urllib.request import urlopen
old=json.loads(Path('m07.prior').read_text())
with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
    events=json.load(r)
now=[e for e in events if e not in old and e.get('node')=='c02' and e['alertname']=='HpcNodeUnavailable']
for e in now:
    print(e['received_utc'],e['status'],e['node'],e['startsAt'],e['fingerprint'])
pairs=[(a,b) for i,a in enumerate(now) for b in now[i+1:]
       if a['status']=='firing' and b['status']=='resolved'
       and (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])]
assert pairs, 'Missing matching notifications for this run'
Path('m07.pair').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))
PY
grep -q '^c02|idle|' m07.after
lab-monitor alerts
echo PASS m07
)
