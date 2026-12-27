#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
findmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'
df -hP /shared
lab-storage quota brain | tee s06.brain
lab-storage quota signal | tee s06.signal
lab-storage alerts | tee s06.before
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
findmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'
python3 - <<'PY'
from pathlib import Path
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
    Path('s06.prior').write_bytes(r.read())
PY
date -u +%FT%TZ
lab-storage exercise brain | tee s06.exercise
grep -F 'PASS quota' s06.exercise
date -u +%FT%TZ
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
lab-storage alerts | tee s06.after
lab-monitor history | tee s06.history
lab-storage quota brain | tee s06.recheck
python3 - <<'PY'
import json,time
from pathlib import Path
from urllib.request import urlopen
old=json.loads(Path('s06.prior').read_text())
for i in range(15):
    with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
        events=json.load(r)
    now=[e for e in events if e not in old and e['alertname']=='HpcStorageQuotaHigh'
         and (e.get('project')=='brain-test' or 'brain-test' in e['summary'])]
    pairs=[(a,b) for i,a in enumerate(now) for b in now[i+1:]
           if a['status']=='firing' and b['status']=='resolved'
           and (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])]
    if pairs:
        break
    time.sleep(1)
assert pairs, 'No matching notifications this round'
Path('s06.events').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))
for e in pairs[-1]:
    print(e['received_utc'],e['alertname'],e['status'],e['summary'])
PY
echo PASS s06
)
