#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
date -u +%FT%TZ
id
hostname
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config > m01.slurm
grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$' m01.slurm
command -v lab-monitor
ip -br addr
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
ss -lnt | tee m01.listen
for p in 19100 19090 19093 13000; do
  grep -E ":$p[[:space:]]" m01.listen
done
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
lab-monitor status | tee m01.status
grep -F 'PASS monitor-services' m01.status
python3 - <<'PY'
from urllib.request import urlopen
for path in ['19090/-/ready','19093/-/ready','13000/grafana/api/health']:
    with urlopen('http://127.0.0.1:'+path,timeout=5) as r:
        print(path,r.status,r.read(180).decode().strip())
        assert r.status==200
PY
echo PASS m01
)
