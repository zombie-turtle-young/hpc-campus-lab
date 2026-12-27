#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d07"
cd "$HOME/hpc-labs/d07"
ip -br link | tee interfaces.txt
ip -s link show dev lo
if [[ -d /sys/class/infiniband ]]; then
  ls -1 /sys/class/infiniband
else
  echo 'No local InfiniBand class exposed'
fi
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d07"
python3 - <<'PY' | tee loopback.txt
from pathlib import Path
import time
p = Path('/sys/class/net/lo/statistics/tx_bytes')
a = int(p.read_text())
t = time.monotonic()
time.sleep(1)
b = int(p.read_text())
dt = time.monotonic() - t
print('start', a, 'end', b, 'seconds', round(dt, 3))
if b < a:
    print('counter reset')
else:
    print('bits_per_s', round((b - a) * 8 / dt, 2))
PY
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d07"
cat > window.txt <<'EOF'
A/802 RoCEv2 p1 E17 60 200 650 100 9 85
EOF
awk '{
  if (NF!=10 || $7<$6 || $5<=0 || $8<=0) exit 2
  bytesGB=$7-$6
  rate=bytesGB*8/$5
  print $1,$2,$3,$4,bytesGB,rate,100*rate/$8,$10-$9
}' window.txt | tee path.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d07"
awk '{$7=10; print}' window.txt > reset.txt
awk '$7<$6 {print "DISCARD", $1, $4}' reset.txt | tee verdict.txt
grep -Eq '^lo[[:space:]]' interfaces.txt
grep -Eq '^(bits_per_s|counter reset)' loopback.txt
grep -qx 'A/802 RoCEv2 p1 E17 450 60 60 76' path.txt
grep -qx 'DISCARD A/802 E17' verdict.txt
echo 'PASS d07'
)
