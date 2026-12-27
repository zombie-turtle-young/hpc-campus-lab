#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d22"
cd "$HOME/hpc-labs/d22"
mkdir -p brain
printf 'VALUE = 42\n' > brain/hpc_d22_marker.py
python3 - <<'PY'
from pathlib import Path
import json, sys
for key in ['K1','K2']:
    spec = {'display_name':'Brain', 'argv':[sys.executable, '-m', 'ipykernel_launcher', '-f', '{connection_file}'],
            'env':{'PYTHONPATH':str(Path('brain').resolve()) if key=='K2' else ''}}
    Path(key+'.json').write_text(json.dumps(spec, indent=2))
    print(key, spec['display_name'], spec['argv'][0], spec['env'])
PY
)
(
set -eu
cd "$HOME/hpc-labs/d22"
cat > probe.py <<'PY'
import json, os, subprocess, sys
for key in ['K1','K2']:
    with open(key+'.json') as file:
        cfg = json.load(file)
    command = "import hpc_d22_marker as m; print(m.__file__,m.VALUE)"
    p = subprocess.run([cfg['argv'][0],'-S','-c',command],
                       env={**os.environ, **cfg['env']}, text=True, capture_output=True)
    print(key, p.returncode, (p.stderr or p.stdout).strip().splitlines()[-1])
    if key == 'K1':
        assert p.returncode and 'ModuleNotFoundError' in p.stderr
    else:
        assert p.returncode == 0 and p.stdout.strip().endswith(' 42')
PY
python3 probe.py
)
(
set -eu
cd "$HOME/hpc-labs/d22"
cat > kernel.sbatch <<'JOB'
#!/bin/bash
#SBATCH --job-name=d22-probe
#SBATCH --time=00:01:00
#SBATCH --output=kernel-%j.log
set -eu
echo "job=$SLURM_JOB_ID node=$(uname -n)"
python3 probe.py
echo 'PROBE_OK'
JOB
raw=$(sbatch --parsable --wait kernel.sbatch)
jid=$(printf '%s\n' "$raw" | cut -d';' -f1)
printf '%s\n' "$jid" > job.id
cat "kernel-$jid.log"
grep -Fxq PROBE_OK "kernel-$jid.log"
squeue -h -u "$(id -un)" -o '%i %T %j' > active.txt
cat active.txt
if grep -q "^$jid " active.txt; then echo 'job still listed'; exit 1; fi
echo "PASS d22"
)
