#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
test "$(id -un)" = trainee
date -u '+%FT%TZ' | tee a01.utc
hostname
scontrol ping | tee a01.control
sinfo -N -h -o '%N %P %c %T' | tee a01.nodes
grep -qw UP a01.control
grep -qw c01 a01.nodes
grep -qw c02 a01.nodes
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
scontrol show config > a01.config
grep -E '^(ClusterName|AccountingStorageType|AccountingStorageEnforce|AccountingStorageHost|AccountingStoragePort|JobAcctGatherType)[[:space:]]*=' a01.config
grep -Eq '^AccountingStorageType[[:space:]]*=.*slurmdbd' a01.config
lab-admin status | tee a01.status
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
sacctmgr -nP show cluster format=Cluster | tee a01.cluster
sacctmgr -nP show assoc where cluster=hpc-lab format=Account,User | tee a01.assoc
grep -Fxq hpc-lab a01.cluster
grep -Fxq 'training|trainee' a01.assoc
grep -Fxq 'brain|brain01' a01.assoc
grep -Fxq 'signal|signal01' a01.assoc
echo 'PASS a01'
)
