#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d06"
cd "$HOME/hpc-labs/d06"
mkdir -p data
python3 - <<'PY'
from pathlib import Path
for i in range(24):
    Path('data/%02d.bin' % i).write_bytes(bytes([i]) * 16384)
print('expected bytes', 24 * 16384)
PY
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d06"
cat > readbench.py <<'PY'
from concurrent.futures import ThreadPoolExecutor
from math import ceil
from time import perf_counter as now
def read_one(i):
    t = now()
    with open('data/%02d.bin' % i, 'rb') as f:
        opened = (now() - t) * 1000
        data = f.read()
    if data != bytes([i]) * 16384:
        raise ValueError('bad sample %d' % i)
    return len(data), opened
print('threads bytes MiB_per_s open_p95_ms')
for n in (1, 2, 4):
    start = now()
    with ThreadPoolExecutor(max_workers=n) as pool:
        result = list(pool.map(read_one, range(24)))
    elapsed = now() - start
    total = sum(b for b, _ in result)
    p95 = sorted(t for _, t in result)[ceil(0.95 * len(result)) - 1]
    print(n, total, round(total / 2**20 / elapsed, 3), round(p95, 4))
PY
python3 readbench.py | tee bench.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d06"
python3 readbench.py | tee repeat.txt
cat > history.txt <<'EOF'
4 120 5
8 80 9
16 100 85
EOF
awk '{printf "%d %.1f %.2f %d\n",$1,120*256/$2,120/$2,$3}' history.txt | sort -k2,2nr | tee ranking.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d06"
for f in bench.txt repeat.txt; do
  awk 'NR>1 && $2!=393216 {bad=1} END {exit (NR!=4 || bad)}' "$f"
done
test "$(head -n 1 ranking.txt)" = '8 384.0 1.50 9'
grep -qx '16 307.2 1.20 85' ranking.txt
echo 'PASS d06'
)
