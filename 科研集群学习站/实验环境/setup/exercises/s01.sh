#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
date -u +%FT%TZ | tee s01.time
id
hostname
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol ping
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
command -v lab-storage lab-backup lab-as
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
findmnt -T /shared -o TARGET,SOURCE,FSTYPE,OPTIONS | tee s01.mount
findmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'
df -hP /shared
df -iP /shared
ss -lnt | tee s01.sockets
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
lab-storage status | tee s01.status
grep -F 'PASS storage' s01.status
for g in brain signal; do
  u="${g}01"
  lab-as "$u" id
  lab-as "$u" stat -c '%n %a %U:%G' "/shared/$g" "/shared/$g"/{raw,derived,release}
done
test -s s01.mount
echo PASS s01
)
