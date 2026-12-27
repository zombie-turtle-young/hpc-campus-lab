#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/1"
cd "$HOME/hpc-labs/breakfix/1"
mkdir -p inputs
printf '12\n' > inputs/value.txt
cat > broken.sbatch <<'BATCH'
#!/bin/bash
set -eu
src=incoming/value.txt
echo "job=$SLURM_JOB_ID"
echo "submit=$SLURM_SUBMIT_DIR"
echo "cwd=$PWD"
if [[ -r $src ]]; then
  read -r value < "$src"
  echo "double=$((2*value))"
else
  echo "UNREADABLE $src" >&2
  exit 11
fi
BATCH
rc=0
ref=$(sbatch --parsable --wait -t 00:01:00 -J fix01-before -o 'before-%j.out' -e 'before-%j.err' broken.sbatch) || rc=$?
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
printf '%s\n' "$jid" > before.id
printf '%s\n' "$rc" > before.rc
echo "job=$jid rc=$rc"
test "$rc" -ne 0
grep -Fx 'UNREADABLE incoming/value.txt' "before-$jid.err"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/1"
cd "$HOME/hpc-labs/breakfix/1"
jid=$(cat before.id)
[[ $jid =~ ^[0-9]+$ ]]
echo "rc=$(cat before.rc)"
cat "before-$jid.out" "before-$jid.err"
grep '^src=' broken.sbatch
printf 'local=%s\n' "$PWD"
ls -ld inputs
ls -l inputs/value.txt
test -r inputs/value.txt
cat inputs/value.txt
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/1"
cd "$HOME/hpc-labs/breakfix/1"
sed 's|^src=incoming/value.txt$|src=inputs/value.txt|' broken.sbatch > fixed.sbatch
bash -n fixed.sbatch
grep -Fx 'src=inputs/value.txt' fixed.sbatch
ref=$(sbatch --parsable --wait -t 00:01:00 -J fix01-after -o 'after-%j.out' -e 'after-%j.err' fixed.sbatch)
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
cat "after-$jid.out"
grep -Fx "job=$jid" "after-$jid.out"
grep -Fx 'double=24' "after-$jid.out"
printf '%s\n' 'PASS fix01'
)
