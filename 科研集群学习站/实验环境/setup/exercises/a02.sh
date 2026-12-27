#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
: > a02.uids
for u in brain01 brain02 signal01 signal02; do
  lab-as "$u" id
  lab-as "$u" id -u >> a02.uids
  lab-as "$u" pwd
done
test "$(sort -u a02.uids | wc -l)" -eq 4
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
sacctmgr -nP show user format=User,DefaultAccount | tee a02.defaults
sacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,QOS,DefaultQOS,GrpTRES | tee a02.assoc
sacctmgr -nP show qos format=Name,MaxTRESPerJob,MaxWall,Flags | tee a02.qos
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
for u in brain01 brain02 signal01 signal02; do
  group=${u%??}
  grep -Fxq "$u|$group" a02.defaults
  awk -F'|' -v u="$u" -v a="$group" '
    $2==u {n++; if($1==a) ok++}
    END {exit !(n==1 && ok==1)}' a02.assoc
  lab-as "$u" id -nG | tr ' ' '\n' | grep -Fxq "lab-$group"
  echo "$u -> $group OK"
done
grep -q '^brainq|' a02.qos
grep -q '^signalq|' a02.qos
echo 'PASS a02'
)
