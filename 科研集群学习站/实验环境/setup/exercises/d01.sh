#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d01"
cd "$HOME/hpc-labs/d01"
date -u '+%FT%TZ' | tee utc.txt
id | tee identity.txt
uname -sr
hostname | tee login.txt
pwd
command -v sinfo scontrol srun
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d01"
scontrol ping | tee controller.txt
sinfo -h -o '%P %a %D %t %N' | tee partitions.txt
squeue -u "$(id -un)"
scontrol show config > config.txt
grep -E '^[[:space:]]*(ClusterName|AccountingStorageType|JobCompType)[[:space:]]*=' config.txt | tee accounting.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d01"
printf 'test-%s-%s\n' "$(date +%s)" "$BASHPID" > token.txt
srun -N1 -n1 --immediate=20 --time=00:01:00 --job-name=lab01 /bin/bash -ec '
  printf "%s %s %s %s %s\n" "$SLURM_JOB_ID" "$SLURM_JOB_NODELIST" "$(id -u)" "$(hostname)" "$(cat token.txt)" > worker.txt
  cat worker.txt
' | tee received.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d01"
grep -qw UP controller.txt
test -s partitions.txt
grep -q 'ClusterName' accounting.txt
cmp worker.txt received.txt
read -r job node uid host stamp < worker.txt
[[ "$job" =~ ^[0-9]+$ && -n "$node" && -n "$host" ]]
test "$uid" = "$(id -u)"
test "$stamp" = "$(cat token.txt)"
cat utc.txt accounting.txt worker.txt | tee handover.txt
echo 'PASS d01'
)
