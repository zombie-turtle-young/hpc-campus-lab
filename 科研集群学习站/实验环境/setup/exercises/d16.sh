#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d16"
cd "$HOME/hpc-labs/d16"
scontrol show config | grep -E '^[[:space:]]*(TaskPlugin|ProctrackType|AccountingStorageType|AccountingStorageEnforce|SelectType)[[:space:]]*=' | tee controls.txt
sinfo -o '%P %a %G %C'
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d16"
cd "$HOME/hpc-labs/d16"
cat > evidence.py <<'PY'
import os, json
from pathlib import Path
data = {
    "job": os.environ['SLURM_JOB_ID'],
    "uid": os.getuid(),
    "requested": int(os.environ['SLURM_CPUS_PER_TASK']),
    "allowed_cpus": sorted(os.sched_getaffinity(0)),
    "cgroup": Path('/proc/self/cgroup').read_text().splitlines()
}
print(json.dumps(data))
PY
srun -n 1 -c 1 -t 00:01:00 python3 evidence.py </dev/null > evidence.json
python3 -m json.tool evidence.json
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d16"
cd "$HOME/hpc-labs/d16"
cat > limits.py <<'PY'
used = {'lin':2, 'zhou':1, 'wu':0}
def check(who, n):
    constraints = [('job', n, 2), ('user', used[who]+n, 2),
                   ('project', sum(used.values())+n, 4)]
    return [name for name, value, limit in constraints if value > limit]
cases = [('lin',1), ('wu',2), ('zhou',1)]
actual = [check(who,n) for who,n in cases]
for req, result in zip(cases, actual):
    print(req, result or 'eligible')
assert actual == [['user'],['project'],[]]
assert check('wu',3) == ['job','user','project']
PY
python3 limits.py
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d16"
cd "$HOME/hpc-labs/d16"
python3 - <<'PY'
import os, json
with open('evidence.json') as f:
    data = json.load(f)
assert data['job'].isdigit() and data['uid'] == os.getuid()
assert data['requested'] == 1 and len(data['allowed_cpus']) >= 1
print('REAL_CPU_JOB', data['job'], 'allowed_count', len(data['allowed_cpus']))
print('GPU_ENFORCEMENT', 'UNVERIFIED')
PY
test -s controls.txt
python3 limits.py
printf '%s\n' 'PASS d16'
)
