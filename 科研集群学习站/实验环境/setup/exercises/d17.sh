#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d17"
cd "$HOME/hpc-labs/d17"
date -Is | tee time.txt
scontrol ping | tee ping.txt
sinfo -N -o '%N %P %T' | tee nodes.txt
scontrol show config | grep -E '^[[:space:]]*(SlurmctldHost|ControlMachine|StateSaveLocation|AccountingStorageType|ClusterName)[^=]*=' | tee topology.txt
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d17"
cd "$HOME/hpc-labs/d17"
ref=$(sbatch --parsable --wait -J d17-probe -t 00:01:00 -o 'probe-%j.log' --wrap='echo "job=$SLURM_JOB_ID"; echo "nodes=$SLURM_JOB_NODELIST"; date -Is')
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
printf '%s\n' "$jid" > last.id
cat "probe-$jid.log"
grep -Fx "job=$jid" "probe-$jid.log"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d17"
cd "$HOME/hpc-labs/d17"
cat > triage.py <<'PY'
cases = [('A', 'UP', 'OK', 'TIMEOUT'), ('B', 'DOWN', 'UNKNOWN', 'UNKNOWN'),
         ('C', 'UP', 'OK', 'UNCONFIGURED')]
def route(control, run, accounting):
    if control != 'UP':
        return 'CHECK_CONTROLLER_NO_RESUBMIT'
    if run != 'OK':
        return 'CHECK_EXECUTION'
    if accounting == 'TIMEOUT':
        return 'CHECK_ACCOUNTING_HOLD_BILL'
    if accounting == 'UNCONFIGURED':
        return 'ACCOUNTING_NOT_TESTED'
    return 'VERIFY_HISTORY'
actions = [route(*row[1:]) for row in cases]
for case, action in zip(cases, actions):
    print('DRILL', case[0], action)
assert actions == ['CHECK_ACCOUNTING_HOLD_BILL','CHECK_CONTROLLER_NO_RESUBMIT','ACCOUNTING_NOT_TESTED']
PY
python3 triage.py
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d17"
cd "$HOME/hpc-labs/d17"
jid=$(cat last.id)
[[ $jid =~ ^[0-9]+$ ]]
grep -Eiq '(^|[[:space:]])UP([[:space:]]|$)' ping.txt
grep -Fxq "job=$jid" "probe-$jid.log"
grep -Eq '^nodes=.+' "probe-$jid.log"
{
  echo 'LOCAL EVIDENCE'
  cat time.txt ping.txt nodes.txt topology.txt "probe-$jid.log"
  echo 'FICTIONAL CASES'
  python3 triage.py
} > handover.txt
cat handover.txt
printf '%s\n' 'PASS d17'
)
