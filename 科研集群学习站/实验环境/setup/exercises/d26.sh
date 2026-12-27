#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d26"
cd "$HOME/hpc-labs/d26"
sinfo -N -h -o '%N | CPU=%c | GRES=%G | state=%T' > nodes.txt
test -s nodes.txt
cat nodes.txt
uname -m
for tool in nvidia-smi npu-smi; do
  command -v "$tool" || echo "$tool not in PATH"
done
)
(
set -eu
cd "$HOME/hpc-labs/d26"
cat > cards.csv <<'CSV'
platform,run,allocated,device,driver_cap,framework_cuda,import_state,matrix
NVIDIA,known,1,ok,12.4,12.1,ok,ok
NVIDIA,user,1,ok,12.4,None,ok,not_run
Ascend,known,1,ok,NA,NA,ok,ok
Ascend,user,1,ok,NA,NA,missing_library,not_run
CSV
cat cards.csv
wc -l cards.csv
)
(
set -eu
cd "$HOME/hpc-labs/d26"
cat > triage.py <<'PY'
import csv
with open('cards.csv') as f:
    rows = list(csv.DictReader(f))
result = {}
for r in rows:
    if r['run'] == 'known':
        assert r['matrix'] == 'ok'
        continue
    stage = 'review_matrix'
    if r['allocated'] != '1':
        stage = 'allocation'
    elif r['device'] != 'ok':
        stage = 'device'
    elif r['import_state'] != 'ok':
        stage = 'library_import'
    elif r['platform'] == 'NVIDIA' and r['framework_cuda'] == 'None':
        stage = 'check_framework_build'
    result[r['platform']] = stage
    print(r['platform'], stage)
assert result == {'NVIDIA':'check_framework_build','Ascend':'library_import'}
PY
python3 triage.py > triage.log
cat triage.log
echo "PASS d26"
)
