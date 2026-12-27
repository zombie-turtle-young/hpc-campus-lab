#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d21"
cd "$HOME/hpc-labs/d21"
mkdir -p share/D4 work/demo-B2
printf 'onset\tvalue\n4\t12\n8\t13\n' > share/D4/events.tsv
sha256sum share/D4/events.tsv > INPUT.sha256
{ uname -m; python3 -V; command -v python3; } > environment.txt
cat environment.txt INPUT.sha256
)
(
set -eu
cd "$HOME/hpc-labs/d21"
cat > route.py <<'PY'
from pathlib import Path
import csv, sys
mounts = {}
for rule in sys.argv[1:]:
    src, dest, mode = rule.split(':')
    mounts[dest] = (Path(src), mode)
if '/in' not in mounts:
    print('MISSING /in/events.tsv')
    sys.exit(3)
src, r = mounts['/in']
dst, w = mounts['/out']
if (r, w) != ('ro', 'rw') or src.resolve() == dst.resolve():
    sys.exit('CHECK BIND MODES OR PATHS')
with (src / 'events.tsv').open() as f:
    total = sum(int(row['value']) for row in csv.DictReader(f, delimiter='\t'))
(dst / 'result.txt').write_text(str(total) + '\n')
print('SUM', total)
PY
if python3 route.py share/D4:/data:ro work/demo-B2:/out:rw; then
  echo 'unexpected success'; exit 1
else
  rc=$?
  test "$rc" -eq 3
  echo "expected rc=$rc"
fi
)
(
set -eu
cd "$HOME/hpc-labs/d21"
python3 route.py share/D4:/in:ro work/demo-B2:/out:rw
test "$(cat work/demo-B2/result.txt)" = 25
sha256sum -c INPUT.sha256
sha256sum route.py environment.txt work/demo-B2/result.txt > RUN.sha256
sha256sum -c RUN.sha256
echo "PASS d21"
)
