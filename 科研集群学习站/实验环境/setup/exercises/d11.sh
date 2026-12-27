#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d11"
cd "$HOME/hpc-labs/d11"
id
command -v sbatch squeue sinfo scontrol python3
scontrol ping
sinfo -N -o '%N %P %c %T'
pwd
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d11"
cd "$HOME/hpc-labs/d11"
cat > sum.sbatch <<'BATCH'
#!/bin/bash
#SBATCH --job-name=d11-sum
#SBATCH --ntasks=1
#SBATCH --time=00:02:00
#SBATCH --output=sum-%j.out
#SBATCH --error=sum-%j.err
set -eu
echo "job=$SLURM_JOB_ID"
echo "node=$SLURM_JOB_NODELIST"
echo "user=$(id -un)"
python3 - <<'PY'
total = sum(range(1, 101))
print("total=" + str(total))
if total != 5050:
    raise SystemExit(7)
PY
BATCH
bash -n sum.sbatch
head -n 9 sum.sbatch
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d11"
cd "$HOME/hpc-labs/d11"
rc=0
ref=$(sbatch --parsable --wait sum.sbatch) || rc=$?
jid=${ref%%;*}
printf 'job=%s rc=%s\n' "$jid" "$rc"
printf '%s\n' "$jid" > last.id
printf '%s\n' "$rc" > last.rc
[[ $jid =~ ^[0-9]+$ ]]
test "$rc" -eq 0
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d11"
cd "$HOME/hpc-labs/d11"
jid=$(cat last.id)
[[ $jid =~ ^[0-9]+$ ]]
test "$(cat last.rc)" = 0
cat "sum-$jid.out"
grep -Fx "job=$jid" "sum-$jid.out"
grep -Fx "user=$(id -un)" "sum-$jid.out"
grep -Fx 'total=5050' "sum-$jid.out"
squeue -u "$(id -un)" -o '%.12i %.15j %.10T %R'
printf '%s\n' 'PASS d11'
)
