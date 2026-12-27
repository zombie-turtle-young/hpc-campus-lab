#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d03"
cd "$HOME/hpc-labs/d03"
ps -u "$(id -un)" -o pid,ppid,stat,comm | sed -n '1,12p'
python3 - <<'PY' | tee memory.txt
from pathlib import Path
data = bytearray(2 * 1024 * 1024)
for line in Path('/proc/self/status').read_text().splitlines():
    if line.startswith(('Name:', 'Pid:', 'State:', 'VmRSS:', 'VmHWM:')):
        print(line)
PY
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d03"
python3 - <<'PY' | tee live.txt
import time
def sample():
    with open('/proc/pressure/io') as f:
        return {s.split()[0]: int(s.split('total=')[1]) for s in f}
try:
    a = sample()
    t = time.monotonic()
    time.sleep(1)
    b = sample()
    dt = time.monotonic() - t
    for k in ('some', 'full'):
        d = b[k] - a[k]
        print(k, 'delta_us', d, 'percent', round(d / dt / 10000, 3))
except (OSError, KeyError, ValueError, IndexError) as exc:
    print('PSI unavailable:', exc)
PY
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d03"
cat > window.tsv <<'EOF'
some 10000000 28000000
full 2000000 5000000
EOF
awk '{
  if ($3 < $2) exit 2
  sec = ($3 - $2) / 1000000
  printf "%s %.0f %.0f%%\n", $1, sec, 100 * sec / 60
}' window.tsv | tee replay.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d03"
grep -q '^VmRSS:' memory.txt
grep -q '^VmHWM:' memory.txt
grep -Eq '^(some delta_us|PSI unavailable:)' live.txt
grep -qx 'some 18 30%' replay.txt
grep -qx 'full 3 5%' replay.txt
cat live.txt replay.txt
echo 'PASS d03'
)
