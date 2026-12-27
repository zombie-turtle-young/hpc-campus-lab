#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
scontrol show config | grep '^AccountingStorageEnforce'
sacctmgr -nP show assoc where user=brain01 format=Account,User
sacctmgr -nP show qos where name=signalq format=Name,MaxTRESPerJob,MaxWall,Flags | tee a05.qos
grep -qi 'DenyOnLimit' a05.qos
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
rc=0
lab-as brain01 sbatch --parsable -J wrong-account -A signal \
  -n1 -c1 -t 00:01:00 --wrap='hostname' > a05.account 2>&1 || rc=$?
cat a05.account
echo "exit=$rc"
test "$rc" -ne 0
grep -Eiq 'account|association' a05.account
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
rc=0
lab-as signal01 sbatch --parsable -J too-large -A signal \
  -n1 -c2 -t 00:01:00 --wrap='hostname' > a05.limit 2>&1 || rc=$?
cat a05.limit
echo "exit=$rc"
test "$rc" -ne 0
grep -Eiq 'qos|limit|policy|violat' a05.limit
grep -Eiq 'account|association' a05.account
ref=$(lab-as signal01 sbatch --parsable --wait -J valid-size \
  -A signal -n1 -c1 -t 00:01:00 --wrap='id -un')
j=${ref%%;*}
[[ "$j" =~ ^[0-9]+$ ]]
lab-as signal01 cat "slurm-$j.out" | tee a05.ok
grep -Fxq signal01 a05.ok
echo 'PASS a05'
)
