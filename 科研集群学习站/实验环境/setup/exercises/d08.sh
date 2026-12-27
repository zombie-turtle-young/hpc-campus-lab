#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d08"
cd "$HOME/hpc-labs/d08"
date '+local %FT%T%:z'
date -u '+UTC %FT%TZ'
cat > events.txt <<'EOF'
2026-04-02T10:13:00+08:00 A/c03 JOB A/802_EXIT
2026-04-02T02:10:01+00:00 A/c03 BMC Chassis_Warning
2026-04-02T10:12:14+08:00 A/c03 KERNEL PCIe_FATAL_0000:41:00.0
2026-04-02T02:10:00+00:00 A/c03 BMC PSU2_Critical
EOF
wc -l events.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d08"
cat > timeline.py <<'PY'
from datetime import datetime, timezone, timedelta
from pathlib import Path
import sys
china = timezone(timedelta(hours=8))
events = []
for line in Path(sys.argv[1]).read_text().splitlines():
    stamp, node, src, event = line.split()
    t = datetime.fromisoformat(stamp)
    if t.tzinfo is None:
        raise ValueError('missing timezone')
    events.append((t, node, src, event))
for t, node, src, event in sorted(events):
    print(t.astimezone(china).isoformat(), node, src, event)
PY
python3 timeline.py events.txt | tee sorted.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d08"
python3 - <<'PY' | tee gaps.txt
from datetime import datetime
times = {}
for row in open('sorted.txt'):
    t, node, source, event = row.split()
    times[event] = datetime.fromisoformat(t)
power = times['PSU2_Critical']
pcie = times['PCIe_FATAL_0000:41:00.0']
job = times['A/802_EXIT']
print('power_to_pcie', int((pcie-power).total_seconds()))
print('pcie_to_job', int((job-pcie).total_seconds()))
PY
sed '1s/+08:00//' events.txt > bad.txt
if python3 timeline.py bad.txt 2> bad.err; then
  echo 'unexpected acceptance'
  exit 1
fi
grep 'ValueError: missing timezone' bad.err
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d08"
test "$(wc -l < sorted.txt)" -eq 4
head -n 1 sorted.txt | grep -F '10:10:00+08:00 A/c03 BMC PSU2_Critical'
tail -n 1 sorted.txt | grep -F '10:13:00+08:00 A/c03 JOB A/802_EXIT'
grep -qx 'power_to_pcie 134' gaps.txt
grep -qx 'pcie_to_job 46' gaps.txt
grep -q 'missing timezone' bad.err
echo 'PASS d08'
)
