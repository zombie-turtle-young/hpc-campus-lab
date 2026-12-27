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
lab-gpu json > g02.json
python3 - <<'PY'
import json
d=json.load(open('g02.json'))
g=d.get('gpu')
assert g and g['total_mib']>0, 'GPU telemetry missing'
print('device',g.get('name'))
print('MiB total used free',g['total_mib'],g['used_mib'],g['total_mib']-g['used_mib'])
assert 0<=g['used_mib']<=g['total_mib']
print('util_pct temp_c power_w',g.get('util_pct'),g.get('temp_c'),g.get('power_w'))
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
lab-gpu json > g02.model.json
python3 - <<'PY'
import json
d=json.load(open('g02.model.json'))
assert d['services']['ollama']==1
print('model',d['model'])
m=d.get('loaded')
if m is None:
    print('No loaded model reported. Recheck immediately after g03.')
else:
    print('size MiB',round(m['size']/2**20,2),'VRAM MiB',round(m['size_vram']/2**20,2))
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
sinfo -Nh -o '%N|%T|%G|%C'
scontrol show node c01 -o | tr ' ' '\n' | grep -F 'Gres=gpu:1'
lab-as brain01 srun -A brain -N1 -n1 --gres=gpu:1 -t 1 --immediate=15 nvidia-smi --query-gpu=name,memory.total --format=csv
scontrol show licenses | tee g02.licenses
grep -E 'LicenseName=ollama([[:space:]]|$)' g02.licenses
grep -E 'Total=1([[:space:]]|$)' g02.licenses
squeue -ah -o '%i|%u|%T|%R'
echo PASS g02
)
