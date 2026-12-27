#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d10"
cd "$HOME/hpc-labs/d10"
{
  date -u '+%FT%TZ'
  hostname
  scontrol ping
  sinfo -N -h -o '%N %T %P'
  df -PT .
} > live.txt
cat live.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d10"
cat > checks.csv <<'EOF'
Cluster,Node,Up,Event
A,c03,0,PCIE_FATAL
A,c08,1,IO_SLOW
A,c09,,NONE
B,c03,1,NONE
B,c08,0,NONE
B,c09,1,NONE
EOF
awk -F, 'NR>1 {print $1 "/" $2}' checks.csv | sort | uniq -c
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d10"
cat > inspect_nodes.py <<'PY'
import csv, sys
from collections import Counter
seen = set()
counts = Counter()
with open(sys.argv[1], newline='') as fh:
    for row in csv.DictReader(fh):
        key = row['Cluster'] + '/' + row['Node']
        if key in seen:
            raise ValueError('duplicate ' + key)
        seen.add(key)
        up, event = row['Up'], row['Event']
        if event == 'PCIE_FATAL': state = 'escalate'
        elif up not in ('0','1'): state = 'unknown'
        elif up == '0': state = 'scrape_failed'
        elif event != 'NONE': state = 'follow_up'
        else: state = 'ok'
        print(key, state, event)
        counts[state] += 1
for state in ('escalate','unknown','scrape_failed','follow_up','ok'):
    print('count', state, counts[state])
PY
python3 inspect_nodes.py checks.csv | tee report.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d10"
sed 's/^A,c09,,NONE$/A,c09,1,NONE/' checks.csv > whatif.csv
python3 inspect_nodes.py whatif.csv | tee whatif.txt
grep -qw UP live.txt
test "$(grep -c '^[AB]/' report.txt)" -eq 6
for flag in escalate unknown scrape_failed follow_up; do
  grep -qx "count $flag 1" report.txt
done
grep -qx 'count ok 2' report.txt
grep -qx 'count unknown 0' whatif.txt
grep -qx 'count ok 3' whatif.txt
grep -qx 'A/c03 escalate PCIE_FATAL' whatif.txt
grep -qx 'B/c03 ok NONE' whatif.txt
sha256sum live.txt checks.csv report.txt > evidence.sha256
sha256sum -c evidence.sha256
echo 'PASS d10'
)
