#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
date -u +%FT%TZ | tee s07.clock
lab-backup status | tee s07.status
lab-backup list brain | tee s07.old
lab-backup list signal | tee s07.signal
grep -F 'PASS backup-status' s07.status
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
findmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'
f="raw/recover-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt"
lab-as brain01 bash -c '
set -euo pipefail
umask 007
set -C
p="/shared/brain/$1"
printf "HPC-Lab restore exercise %s\n" "$1" > "$p"
chmod 660 "$p"
stat -c "%u:%g:%a" "$p"
' create "$f" | tee s07.mode
echo "$f" | tee s07.path
lab-as brain01 sha256sum "/shared/brain/$f" | tee s07.hash
lab-as brain01 lab-catalog add "$f" --title '误删恢复演练样本' --note '仅限本机训练，可按本轮流程恢复'
lab-as brain01 lab-catalog verify "$f" | tee s07.catalog
grep -F 'PASS catalog-verify' s07.catalog
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
test -s s07.hash
test -s s07.mode
lab-backup run brain | tee s07.run
v=$(awk '$1=="VERSION" && $2=="brain" {print $3; exit}' s07.run)
[[ "$v" =~ ^[0-9]{8}T[0-9]+Z$ ]]
echo "$v" | tee s07.version
lab-backup list brain | tee s07.list
grep -F "$v" s07.list
lab-backup verify brain "$v" | tee s07.verify
grep -F 'PASS backup-verify' s07.verify
echo PASS s07
)
