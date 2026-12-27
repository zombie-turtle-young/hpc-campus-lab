#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d13"
cd "$HOME/hpc-labs/d13"
mkdir -p samples
for i in {1..6}; do printf '%s\n' "$i" > "samples/$i.txt"; done
printf '%s\n' invalid > samples/4.txt
cat > sample.sbatch <<'BATCH'
#!/bin/bash
#SBATCH --job-name=d13-array
#SBATCH --time=00:01:00
#SBATCH --output=slurm-%A_%a.out
set -eu
i=$SLURM_ARRAY_TASK_ID
v=$(cat "samples/$i.txt")
if [[ $v =~ ^[0-9]+$ ]]; then
  printf 'sub-%02d OK %d\n' "$i" "$((v*v))"
else
  printf 'sub-%02d BAD_INPUT\n' "$i"
  exit 4
fi
BATCH
bash -n sample.sbatch
cat samples/*.txt
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d13"
cd "$HOME/hpc-labs/d13"
rc=0
ref=$(sbatch --wait --parsable --array=1-6%2 sample.sbatch) || rc=$?
base=${ref%%;*}
[[ $base =~ ^[0-9]+$ ]]
printf '%s\n' "$base" > first.id
echo "array=$base rc=$rc"
for i in {1..6}; do
  file="slurm-${base}_$i.out"
  printf '%s  ' "$file"
  cat "$file"
done
test "$rc" -eq 4
grep -Fx 'sub-04 BAD_INPUT' "slurm-${base}_4.out"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d13"
cd "$HOME/hpc-labs/d13"
base=$(cat first.id)
grep -Fx 'sub-04 BAD_INPUT' "slurm-${base}_4.out"
cat samples/4.txt
printf '4\n' > samples/4.txt
retry=$(sbatch --wait --parsable --array=4 sample.sbatch)
retry=${retry%%;*}
[[ $retry =~ ^[0-9]+$ ]]
test "$retry" != "$base"
printf '%s\n' "$retry" > retry.id
cat "slurm-${retry}_4.out"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d13"
cd "$HOME/hpc-labs/d13"
python3 - <<'PY'
from pathlib import Path
base, retry = [Path(f).read_text().strip() for f in ('first.id','retry.id')]
assert base.isdigit() and retry.isdigit() and base != retry
assert len(list(Path('.').glob('slurm-'+base+'_*.out'))) == 6
assert len(list(Path('.').glob('slurm-'+retry+'_*.out'))) == 1
assert 'BAD_INPUT' in Path(f'slurm-{base}_4.out').read_text()
for i in range(1,7):
    aid = retry if i == 4 else base
    path = Path(f'slurm-{aid}_{i}.out')
    expected = f'sub-{i:02} OK {i*i}'
    assert expected in path.read_text().splitlines(), path
    print(path, expected)
PY
printf '%s\n' 'PASS d13'
)
