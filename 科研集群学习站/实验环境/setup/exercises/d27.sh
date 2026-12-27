#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d27"
cd "$HOME/hpc-labs/d27"
cat > budget.py <<'PY'
G = 2**30
weights = 8_000_000_000 * 2
per_token = 2 * 32 * 8 * 128 * 2
capacity = 24*G
workspace = 3*G
reserve = 2*G
print('tokens,kv_gib,candidate,free_at_four_gib')
for n in [8192,10240]:
    kv = n * per_token
    limit = (capacity - weights - workspace - reserve) // kv
    free4 = (capacity - weights - workspace - 4*kv) / G
    print(f'{n},{kv/G:.2f},{limit},{free4:.2f}')
PY
python3 budget.py > local.csv
cat local.csv
)
(
set -eu
cd "$HOME/hpc-labs/d27"
cat > budget.sbatch <<'JOB'
#!/bin/bash
#SBATCH --job-name=d27-budget
#SBATCH --ntasks=1
#SBATCH --time=00:01:00
#SBATCH --output=budget-%j.log
set -eu
echo "node=$(uname -n) id=$SLURM_JOB_ID"
python3 budget.py > "budget-$SLURM_JOB_ID.csv"
JOB
raw=$(sbatch --wait --parsable budget.sbatch)
jid=$(printf '%s\n' "$raw" | cut -d';' -f1)
printf '%s\n' "$jid" > job.id
cat "budget-$jid.log" "budget-$jid.csv"
)
(
set -eu
cd "$HOME/hpc-labs/d27"
jid=$(cat job.id)
sha256sum local.csv "budget-$jid.csv"
python3 - "$jid" <<'PY'
import csv, sys
from pathlib import Path
f = Path('budget-'+sys.argv[1]+'.csv')
assert f.read_bytes() == Path('local.csv').read_bytes()
with f.open() as stream:
    rows = list(csv.DictReader(stream))
assert [int(r['candidate']) for r in rows] == [4,3]
assert float(rows[0]['free_at_four_gib']) >= 2 > float(rows[1]['free_at_four_gib'])
print('same output; four sequences pass only at 8192')
PY
echo "PASS d27"
)
