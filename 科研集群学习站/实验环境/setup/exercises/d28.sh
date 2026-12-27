#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d28"
cd "$HOME/hpc-labs/d28"
python3 - <<'PY'
import csv
with open('requests.csv','w',newline='') as f:
    w = csv.writer(f)
    w.writerow(['pool','id','status','tokens'])
    for pool, fail, total in [('A',1,9000),('B',2,12000)]:
        unit, remainder = divmod(total,100-fail)
        for i in range(100):
            status = 'failed' if i < fail else ('late' if i < 4 else 'ok')
            tokens = 0 if i < fail else unit + int(i-fail < remainder)
            w.writerow([pool, i, status, tokens])
PY
printf 'pool,unexpected_access\nA,0\nB,1\n' > isolation.csv
printf 'project,id,attempt,state\nP1,R7,1,timeout\nP1,R7,2,ok\n' > retry.csv
wc -l requests.csv
head -n 6 requests.csv
)
(
set -eu
cd "$HOME/hpc-labs/d28"
cat > service.py <<'PY'
import csv
with open('isolation.csv') as f:
    blocked = {r['pool']: int(r['unexpected_access']) for r in csv.DictReader(f)}
with open('requests.csv') as f:
    rows = list(csv.DictReader(f))
for pool in ['A','B']:
    group = [r for r in rows if r['pool']==pool]
    assert len(group) == len({r['id'] for r in group}) == 100
    good = sum(r['status']=='ok' for r in group)
    tokens = sum(int(r['tokens']) for r in group)
    rate = good / len(group)
    decision = 'RETEST' if rate >= .95 and blocked[pool] == 0 else 'HOLD'
    print(pool, f'{rate:.0%}', good/100, tokens, decision)
PY
python3 service.py > decision.txt
cat decision.txt
)
(
set -eu
cd "$HOME/hpc-labs/d28"
grep -Fxq 'A 96% 0.96 9000 RETEST' decision.txt
grep -Fxq 'B 96% 0.96 12000 HOLD' decision.txt
python3 - <<'PY'
import csv
with open('retry.csv') as f:
    rows = sorted(csv.DictReader(f), key=lambda r:int(r['attempt']))
final = {(r['project'],r['id']):r['state'] for r in rows}
billed = sum(state=='ok' for state in final.values())
assert (len(rows),len(final),billed) == (2,1,1)
print('attempts',len(rows),'logical',len(final),'billable',billed)
PY
echo "PASS d28"
)
