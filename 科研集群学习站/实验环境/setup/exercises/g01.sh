#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
id
hostname
uname -r
nproc
grep -m1 'model name' /proc/cpuinfo || true
free -h
df -hP /
scontrol ping | tee g01.ping
grep -Fq 'is UP' g01.ping
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
command -v lab-gpu lab-ai lab-monitor lab-as srun
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
lab-gpu status | tee g01.status
lab-gpu json > g01.gpu.json
python3 - <<'PY'
import json
d=json.load(open('g01.gpu.json'))
print('model',d.get('model'),'services',d.get('services'))
for key in ('ollama','gateway','webui'):
    assert d['services'].get(key)==1, key+' unavailable'
assert d.get('model'), 'model name missing'
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
lab-ai status
lab-ai json > g01.meter.json
python3 - <<'PY'
import json
from datetime import datetime,timezone
d=json.load(open('g01.meter.json'))
assert d['month']==datetime.now(timezone.utc).strftime('%Y-%m')
for p in ('brain','signal'):
    g=d['groups'][p]
    print(p,d['month'],'quota',g['quota'],'used',g['tokens'])
    assert 0<=g['tokens']<=g['quota']
    for i in ('01','02'):
        u=d['users'][p+i]
        assert u['project']==p
        print(p+i, 'enabled',u['enabled'])
PY
echo PASS g01
)
