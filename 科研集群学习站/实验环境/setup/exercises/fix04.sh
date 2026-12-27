#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/4"
cd "$HOME/hpc-labs/breakfix/4"
cat > parameter.sbatch <<'BATCH'
#!/bin/bash
set -eu
echo "job=$SLURM_JOB_ID"
if [[ -z ${LAB_FIX04_N:-} ]]; then
  echo 'MISSING LAB_FIX04_N' >&2
  exit 14
fi
[[ $LAB_FIX04_N =~ ^[0-9]+$ ]] || exit 15
echo "received=$LAB_FIX04_N"
echo "triple=$((3*LAB_FIX04_N))"
BATCH
unset LAB_FIX04_N
LAB_FIX04_N=7
printf 'shell=%s\n' "$LAB_FIX04_N" | tee local.txt
rc=0
ref=$(sbatch --export=ALL --parsable --wait -t 00:01:00 -J fix04-before -o 'before-%j.out' -e 'before-%j.err' parameter.sbatch) || rc=$?
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
printf '%s\n' "$jid" > before.id
printf '%s\n' "$rc" > before.rc
echo "job=$jid rc=$rc"
test "$rc" -ne 0
grep -Fx 'MISSING LAB_FIX04_N' "before-$jid.err"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/4"
cd "$HOME/hpc-labs/breakfix/4"
jid=$(cat before.id)
[[ $jid =~ ^[0-9]+$ ]]
cat local.txt "before-$jid.out" "before-$jid.err"
echo "rc=$(cat before.rc)"
unset LAB_FIX04_N
LAB_FIX04_N=7
declare -p LAB_FIX04_N
python3 -c 'import os; print("child sees",os.getenv("LAB_FIX04_N","MISSING"))'
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/4"
cd "$HOME/hpc-labs/breakfix/4"
export LAB_FIX04_N=7
declare -p LAB_FIX04_N
python3 -c 'import os; assert os.environ["LAB_FIX04_N"] == "7"'
ref=$(sbatch --export=ALL --parsable --wait -t 00:01:00 -J fix04-after -o 'after-%j.out' -e 'after-%j.err' parameter.sbatch)
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
grep -Fx "job=$jid" "after-$jid.out"
grep -Fx 'received=7' "after-$jid.out"
grep -Fx 'triple=21' "after-$jid.out"
printf '%s\n' 'PASS fix04'
)
