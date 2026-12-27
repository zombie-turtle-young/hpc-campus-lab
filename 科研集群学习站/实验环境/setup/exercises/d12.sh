#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d12"
cd "$HOME/hpc-labs/d12"
scontrol show config > config.txt
grep -E '^[[:space:]]*(SchedulerType|PriorityType)[[:space:]]*=' config.txt
sinfo -o '%P %a %l %D %T'
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d12"
cd "$HOME/hpc-labs/d12"
ref=$(sbatch --parsable --hold -J d12-hold -t 00:01:00 -o 'held-%j.log' --wrap='echo "finished $SLURM_JOB_ID"')
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
trap 'scontrol release "$jid" || true' EXIT
printf '%s\n' "$jid" > last.id
squeue -j "$jid" -o '%i %T %P %l %r' | tee pending.txt
scontrol show job "$jid" > held.txt
grep -E 'JobState=|Priority=|TimeLimit=' held.txt
scontrol release "$jid"
trap - EXIT
echo "released $jid"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d12"
cd "$HOME/hpc-labs/d12"
jid=$(cat last.id)
[[ $jid =~ ^[0-9]+$ ]]
grep -F 'JobState=PENDING' held.txt
for i in {1..30}; do
  if grep -qx "finished $jid" "held-$jid.log" 2>/dev/null; then break; fi
  sleep 2
done
grep -Fx "finished $jid" "held-$jid.log"
squeue -u "$(id -un)" -o '%i %T %r'
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d12"
cd "$HOME/hpc-labs/d12"
jid=$(cat last.id)
grep -Fx "finished $jid" "held-$jid.log"
python3 - <<'PY'
requests = [('B', 2, 25), ('C', 1, 60), ('C-short', 1, 30)]
fit = []
for name, cards, limit in requests:
    allowed = cards <= 2 and limit <= 40
    print(name, "fits" if allowed else "wait", "margin_min", 40-limit)
    if allowed:
        fit.append(name)
assert fit == ['B', 'C-short']
PY
printf '%s\n' 'PASS d12'
)
