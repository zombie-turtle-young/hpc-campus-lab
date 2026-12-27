#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
sacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,GrpTRES | tee a07.before
grep -Fxq 'brain||cpu=2' a07.before
grep -Fxq 'signal||cpu=1' a07.before
for u in brain01 brain02; do
  busy=$(lab-as "$u" squeue -h -u "$u" -o '%i')
  if [[ -n "$busy" ]]; then echo "Wait for $busy"; exit 1; fi
done
lab-admin project status > a07.members
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
sacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES > a07.start
grep -Fxq 'brain||cpu=2' a07.start
trap 'lab-admin quota brain 2' EXIT
lab-admin quota brain 1
sacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES | tee a07.lower
grep -Fxq 'brain||cpu=1' a07.lower
ref=$(lab-as brain01 sbatch --parsable --wait -J limit-probe -A brain \
  -n1 -c1 -t 00:01:00 --wrap='echo "$SLURM_JOB_ID $SLURM_CPUS_PER_TASK"; sleep 3')
jid=${ref%%;*}
[[ "$jid" =~ ^[0-9]+$ ]]
lab-as brain01 cat "slurm-$jid.out" | tee a07.probe
grep -Fxq "$jid 1" a07.probe
lab-admin quota brain 2
trap - EXIT
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
lab-admin history | tee a07.history
sacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,GrpTRES | tee a07.after
grep -Fxq 'brain||cpu=1' a07.lower
grep -Fxq 'brain||cpu=2' a07.after
grep -Fxq 'signal||cpu=1' a07.after
test -s a07.probe
diff <(sort a07.before) <(sort a07.after)
grep -q quota a07.history
echo 'PASS a07'
)
