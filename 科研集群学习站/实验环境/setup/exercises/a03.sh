#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
lab-admin project status | tee a03.before
ls -ld /srv/projects/brain /srv/projects/signal
getfacl -p /srv/projects/brain
lab-admin project check brain01 brain | tee a03.owner
lab-admin project check signal02 brain | tee a03.other
grep -wq ALLOW a03.owner
grep -wq DENY a03.other
lab-as brain01 cat /srv/projects/brain/.lab-proof
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
lab-admin project check signal02 brain > a03.check
grep -wq DENY a03.check
trap 'lab-admin project revoke signal02 brain' EXIT
lab-admin project grant signal02 brain
lab-as signal02 id
lab-as signal02 cat /srv/projects/brain/.lab-proof
lab-admin project check signal02 brain | tee a03.granted
grep -wq ALLOW a03.granted
sacctmgr -nP show assoc where user=signal02 format=Account,User > a03.billing
grep -Fxq 'signal|signal02' a03.billing
! grep -Fxq 'brain|signal02' a03.billing || exit 1
lab-admin project revoke signal02 brain
trap - EXIT
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
grep -wq ALLOW a03.granted
lab-admin project check signal02 brain | tee a03.revoked
grep -wq DENY a03.revoked
if lab-as signal02 cat /srv/projects/brain/.lab-proof; then
  echo 'Unexpected read after revocation' >&2
  exit 1
fi
lab-as signal02 cat /srv/projects/signal/.lab-proof
lab-admin project verify | tee a03.final
grep -Fq 'PASS project-verify' a03.final
echo 'PASS a03'
)
