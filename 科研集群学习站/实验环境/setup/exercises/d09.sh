#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d09"
cd "$HOME/hpc-labs/d09"
cat > samples.txt <<'EOF'
10:00 0 0 NA 0
10:01 0 0 NA 0
10:02 0 0 NA 0
10:03 0 0 NA 0
10:04 0 0 NA 0
10:05 0 1 NA 0
EOF
nl -ba samples.txt
awk '$2==0 {n++} END {print "c03 failed scrapes", n}' samples.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d09"
cat > replay.py <<'PY'
import sys
from datetime import datetime
since = {}
def state(node, value, now):
    if value == '1':
        since.pop(node, None)
        return 'ok'
    if value != '0':
        raise ValueError('expected 0 or 1')
    start = since.setdefault(node, now)
    return 'firing' if (now-start).total_seconds() >= 300 else 'pending'
for row in open(sys.argv[1]):
    stamp, a, b, missing, cnt = row.split()
    now = datetime.strptime(stamp, '%H:%M')
    c = 'absent' if missing == 'NA' and int(cnt) == 0 else 'present'
    print(stamp, state('c03', a, now), state('c08', b, now), c)
PY
python3 replay.py samples.txt | tee states.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d09"
awk '$1=="10:05" {$3=0} {$5=1; print}' samples.txt > changed.txt
python3 replay.py changed.txt | tee changed-states.txt
tail -n 1 states.txt
tail -n 1 changed-states.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d09"
test "$(grep -c 'pending pending' states.txt)" -eq 5
test "$(grep -c 'firing' states.txt)" -eq 1
grep -qx '10:05 firing ok absent' states.txt
grep -qx '10:05 firing firing present' changed-states.txt
awk 'BEGIN {print "example bit/s", 250000*8}'
echo 'PASS d09'
)
