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
lab-gpu json > g04.services
lab-ai json > g04.before
python3 - <<'PY'
import json
d=json.load(open('g04.services'))
for k in ('webui','gateway','ollama'):
    print(k,d['services'].get(k))
    assert d['services'].get(k)==1
m=json.load(open('g04.before'))
print(m['month'],m['groups']['signal'])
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
m=$(date -u +%Y-%m)
lab-ai detail "$m" signal > g04.previous.csv
date -u +%FT%TZ
lab-ai usage "$m" signal
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
m=$(date -u +%Y-%m)
lab-ai detail "$m" signal > g04.current.csv
lab-gpu json > g04.recheck
python3 - <<'PY'
import csv,json
def rows(n):
    with open(n,encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
prior={r['id'] for r in rows('g04.previous.csv')}
new=[r for r in rows('g04.current.csv') if r['id'] not in prior and r['user']=='signal01']
for r in new:
    print(*(r[k] for k in ('created_utc','source','status','user','job_id','tokens','amount_cny')))
web=[r for r in new if r['source']=='webui' and r['status']=='ok']
if web:assert all(r['job_id'].isdigit() for r in web), 'Missing Slurm job ID'
else:print('No successful WebUI call observed; browser check remains manual.')
s=json.load(open('g04.recheck'))['services']
assert s['webui']==s['gateway']==s['ollama']==1
print('Service probes OK. Verify browser conversation separately.')
PY
echo PASS g04
)
