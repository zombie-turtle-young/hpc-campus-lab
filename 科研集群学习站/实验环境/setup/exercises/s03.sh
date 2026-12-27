#!/bin/bash
set -e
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
sinfo -N -h -o '%N|%T|%C' | tee s03.nodes
sacctmgr -nP show assoc where account=brain format=Account,User | tee s03.assoc
for u in brain01 brain02; do
  grep -Fx "brain|$u" s03.assoc
done
grep -q '^c01|idle|' s03.nodes
grep -q '^c02|idle|' s03.nodes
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
f="derived/node-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt"
lab-as brain01 srun -A brain -J nfs-put -w c01 -N1 -n1 -c1 -t 1 --immediate=15 bash -c '
set -euo pipefail
set -C
umask 007
p="/shared/brain/$1"
findmnt -n -T /shared -o FSTYPE | grep -Ex "nfs4?"
findmnt -n -T /shared -o SOURCE
echo "JOB $SLURM_JOB_ID $(hostname) $(id -un)"
printf "synthetic result from %s job %s\n" "$(hostname)" "$SLURM_JOB_ID" > "$p"
chmod 660 "$p"
sha256sum "$p"
' transfer "$f" | tee s03.put
echo "$f" | tee s03.path
grep -E '^JOB [0-9]+ c01 brain01$' s03.put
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
f=$(cat s03.path)
[[ "$f" =~ ^derived/node-[a-f0-9]{32}\.txt$ ]]
lab-as brain02 srun -A brain -J nfs-get -w c02 -N1 -n1 -c1 -t 1 --immediate=15 bash -c '
set -euo pipefail
p="/shared/brain/$1"
findmnt -n -T /shared -o FSTYPE | grep -Ex "nfs4?"
findmnt -n -T /shared -o SOURCE
echo "JOB $SLURM_JOB_ID $(hostname) $(id -un)"
cat "$p"
sha256sum "$p"
' transfer "$f" | tee s03.get
grep -E '^JOB [0-9]+ c02 brain02$' s03.get
grep -F 'synthetic result from c01 job' s03.get
a=$(awk 'length($1)==64 {print $1}' s03.put)
b=$(awk 'length($1)==64 {print $1}' s03.get)
[[ "$a" =~ ^[a-f0-9]{64}$ ]]
test "$a" = "$b"
echo "SAME SHA256 $a"
echo PASS s03
)
