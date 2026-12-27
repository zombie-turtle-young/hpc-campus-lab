#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d18"
cd "$HOME/hpc-labs/d18"
cat > usage.csv <<'CSV'
cluster,segment,start,end,cards
A,r1,2026-03-31T23:30,2026-04-01T00:30,2
A,r2,2026-04-01T00:30,2026-04-01T01:00,1
B,r1,2026-04-02T12:00,2026-04-02T13:30,2
A,r1,2026-03-31T23:30,2026-04-01T00:30,2
CSV
nl -ba usage.csv
sha256sum usage.csv > source.sha256
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d18"
cd "$HOME/hpc-labs/d18"
cat > bill.py <<'PY'
import csv, os
from datetime import datetime
from fractions import Fraction
def t(s):
    return datetime.fromisoformat(s + '+08:00')
lo, cut, hi = map(t, ['2026-04-01T00:00', '2026-04-01T00:30', '2026-05-01T00:00'])
def bill(rows):
    seen, seconds, cents = {}, 0, Fraction(0)
    for r in rows:
        key = (r['cluster'],r['segment'])
        if key in seen:
            if seen[key] != r:
                raise ValueError('conflicting segment')
            print('DUPLICATE', *key)
            continue
        seen[key] = r
        start, end, n = t(r['start']), t(r['end']), int(r['cards'])
        if not (start < end and n > 0):
            raise ValueError('invalid record')
        for a,b,price in [(lo,cut,400),(cut,hi,600)]:
            dt = max(0, int((min(end,b)-max(start,a)).total_seconds()))
            if dt:
                seconds += n*dt
                cents += Fraction(n*dt*price, 3600)
                print(*key, 'card_seconds', n*dt, 'rate_cents', price)
    return seconds, cents
with open('usage.csv', newline='') as f:
    raw = list(csv.DictReader(f))
print('job', os.environ['SLURM_JOB_ID'])
base = bill(raw)
assert base == (16200, 2500)
print('BASE', base[0]/3600, 'card_hours', base[1], 'cents')
late = [dict(r, end='2026-04-02T14:00') if r['cluster']=='B' else r for r in raw]
assert bill(late) == (19800, 3100)
print('LATE 3100 cents')
try:
    bill(raw[:-1] + [dict(raw[-1], cards='3')])
except ValueError as exc:
    assert str(exc) == 'conflicting segment'
    print('CONFLICT held')
else:
    raise AssertionError('missing conflict')
PY
python3 -m py_compile bill.py
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d18"
cd "$HOME/hpc-labs/d18"
sha256sum -c source.sha256
rc=0
ref=$(sbatch --parsable --wait -J d18-bill -t 00:02:00 -o 'bill-%j.log' --wrap='python3 bill.py') || rc=$?
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
printf '%s\n' "$jid" > last.id
cat "bill-$jid.log"
test "$rc" = 0
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d18"
cd "$HOME/hpc-labs/d18"
jid=$(cat last.id)
sha256sum -c source.sha256
grep -Fx "job $jid" "bill-$jid.log"
grep -Fx 'BASE 4.5 card_hours 2500 cents' "bill-$jid.log"
grep -Fx 'LATE 3100 cents' "bill-$jid.log"
grep -Fx 'CONFLICT held' "bill-$jid.log"
printf '%s\n' 'PASS d18'
)
