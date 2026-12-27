#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d15"
cd "$HOME/hpc-labs/d15"
sinfo -N -o '%N %P %c %T'
srun --mpi=list 2>&1 | tee plugins.txt
scontrol show config | grep -E '^[[:space:]]*(SelectType|TaskPlugin|MpiDefault)[[:space:]]*='
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d15"
cd "$HOME/hpc-labs/d15"
cat > ranks.py <<'PY'
import os
e = os.environ
values = [e['SLURM_JOB_ID'],e['SLURM_PROCID'],e['SLURM_LOCALID'],
          e['SLURM_NODEID'],str(os.getpid()),e['SLURM_CPUS_PER_TASK'],
          e['OMP_NUM_THREADS']]
print(' '.join(values), flush=True)
PY
python3 -m py_compile ranks.py
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d15"
cd "$HOME/hpc-labs/d15"
for n in 2 1; do
  OMP_NUM_THREADS=$n srun --mpi=none -n 2 -c 1 -t 00:02:00 python3 ranks.py </dev/null > "ranks-$n.txt"
  sort -k2,2n "ranks-$n.txt"
done
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d15"
cd "$HOME/hpc-labs/d15"
python3 - <<'PY'
from pathlib import Path
for n in (2,1):
    rows = [list(map(int, x.split())) for x in Path(f'ranks-{n}.txt').read_text().splitlines() if x.strip()]
    assert len(rows) == 2 and all(len(r) == 7 for r in rows)
    assert len({r[0] for r in rows}) == 1
    assert sorted(r[1] for r in rows) == [0,1]
    assert len({(r[3],r[2]) for r in rows}) == 2
    cpus, requested = sum(r[5] for r in rows), sum(r[6] for r in rows)
    assert (cpus,requested) == (2,2*n)
    print('hosts', len({r[3] for r in rows}), 'cpus', cpus, 'thread_budget', requested,
          'over' if requested > cpus else 'fits')
PY
printf '%s\n' 'PASS d15'
)
