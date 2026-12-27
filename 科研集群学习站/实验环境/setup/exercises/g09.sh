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
m=$(date -u +%Y-%m)
echo "$m" | tee g09.month
lab-ai usage "$m"
lab-ai json > g09.meta
python3 - <<'PY'
import json
d=json.load(open('g09.meta'))
print(d['rates_micros'])
assert d['rates_micros']=={'input':2,'output':6}
assert not d['busy']
for g in ('brain','signal'):
    assert d['groups'][g]['requests']>0, 'missing successful '+g+' request'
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
m=$(cat g09.month)
[[ "$m" =~ ^[0-9]{4}-[0-9]{2}$ ]]
lab-ai bill "$m" > g09.bill.csv
lab-ai detail "$m" > g09.detail.csv
for p in brain signal; do
  lab-ai bill "$m" "$p" > "g09.$p.csv"
done
cat g09.bill.csv
head -1 g09.detail.csv
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
python3 - <<'PY' | tee g09.check
import csv
from decimal import Decimal
from pathlib import Path
def read(s):
    with open('g09.'+s+'.csv',encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
m=Path('g09.month').read_text().strip()
bill,detail=read('bill'),read('detail')
import json
assert len(bill)==len({r['user'] for r in bill}) and {r['user'] for r in bill}==set(json.load(open('g09.meta'))['users'])
assert len({r['id'] for r in detail})==len(detail)
agg={r['user']:[0,0,0,0] for r in bill}
for r in detail:
    assert r['created_utc'][:7]==m and r['user'][:-2]==r['project']
    assert r['status']!='running', 'wait until the request ends'
    i,o,c=map(int,[r['input_tokens'],r['output_tokens'],r['amount_micros']])
    assert i+o==int(r['tokens']) and c==2*i+6*o
    assert Decimal(r['amount_cny'])*1000000==c
    if r['status']!='ok':
        assert i==o==c==0
        continue
    agg[r['user']]=[a+b for a,b in zip(agg[r['user']],[1,i,o,c])]
for r in bill:
    n,i,o,c=agg[r['user']]
    assert r['month']==m and r['user'][:-2]==r['project']
    assert [n,i,o,i+o,c]==[int(r[k]) for k in ['requests','input_tokens','output_tokens','tokens','amount_micros']]
    assert Decimal(r['amount_cny'])*1000000==c
for p in ['brain','signal']:
    part=read(p)
    assert len(part)>=2 and part==[r for r in bill if r['project']==p]
    total=sum(int(r['amount_micros']) for r in part)
    print(m,p,'CNY',format(Decimal(total)/1000000,'.6f'))
print('PASS ai-reconcile')
PY
echo PASS g09
)
