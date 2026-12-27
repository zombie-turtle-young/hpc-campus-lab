#!/bin/bash
set -e
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
printf 'user=%s\n' "$(id -un)"
printf 'host=%s\n' "$(uname -n)"
printf 'bash=%s\n' "$BASH_VERSION"
pwd
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
name='team A'
dest="$HOME/hpc-labs/intro/$name"
mkdir -p "$dest"
printf 'literal=%s\n' '$name'
printf 'expanded=%s\n' "$name"
cd "$dest"
printf 'path=%s\n' "$(pwd)"
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
type cd
command -v ls
if command -v man >/dev/null; then
  echo 'man available'
else
  echo 'no man; use built-in help'
fi
help cd | sed -n '1,4p'
ls --help | sed -n '1,5p'
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
printf 'c01 OK\nc02 WARN\n' > nodes.log
printf 'c03 WARN\n' >> nodes.log
grep -F 'WARN' nodes.log | cut -d' ' -f1 > warn.txt
cat warn.txt
printf 'alerts='
wc -l < warn.txt
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
printf '%s\n' '#!/bin/bash' 'echo intro-ok' > sample.sh
chmod 600 sample.sh
stat -c '%A %a %U %n' sample.sh
bash sample.sh
chmod 700 sample.sh
stat -c '%A %a %U %n' sample.sh
./sample.sh
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
printf 'node=c01\nstate=IDLE\n' > status.txt
grep -Fx 'state=IDLE' status.txt
printf 'first_rc=%s\n' "$?"
if grep -Fxq 'state=DOWN' status.txt; then
  echo 'investigate DOWN'
else
  rc=$?
  printf 'second_rc=%s\n' "$rc"
  test "$rc" -eq 1
fi
echo 'status check passed'
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
cat > hello.sh <<'SCRIPT'
#!/bin/bash
set -eu
printf 'project=%s\n' "$1"
printf 'workdir=%s\n' "$(pwd)"
SCRIPT
cat hello.sh
bash -n hello.sh
bash hello.sh 'team A'
)
(
set -euo pipefail
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
stage=before
(
  stage=inside
  printf 'inner=%s\n' "$stage"
)
printf 'outer=%s\n' "$stage"
if printf 'IDLE\n' | grep -Fx 'DOWN' | wc -l; then
  echo 'unexpected match'
  exit 1
else
  rc=$?
  printf 'pipeline_rc=%s\n' "$rc"
  test "$rc" -eq 1
fi
echo 'pipeline checked'
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
printf '2\n3\n5\n' > samples.txt
python3 - samples.txt <<'PY'
from pathlib import Path
import sys
values = [int(v) for v in Path(sys.argv[1]).read_text().splitlines()]
assert sum(values) == 10
print("file", len(values), sum(values))
PY
cat samples.txt | python3 -c 'import sys; a=list(map(int,sys.stdin)); print("pipe",len(a),sum(a))'
)
(
set -e
mkdir -p "$HOME/hpc-labs/intro"
cd "$HOME/hpc-labs/intro"
sinfo -h -o '%P %a %D %T'
srun --immediate=15 --ntasks=1 --time=00:01:00 bash -c 'echo "direct job=$SLURM_JOB_ID node=$(uname -n)"'
cat > intro.sbatch <<'JOB'
#!/bin/bash
#SBATCH --job-name=intro-cpu
#SBATCH --ntasks=1
#SBATCH --time=00:01:00
#SBATCH --output=intro-%j.log
set -eu
echo "batch job=$SLURM_JOB_ID node=$(uname -n)"
echo "result=$((20+22))"
JOB
raw=$(sbatch --parsable --wait intro.sbatch)
jid=$(printf '%s\n' "$raw" | cut -d';' -f1)
printf 'submitted %s\n' "$jid"
cat "intro-$jid.log"
grep -Fxq 'result=42' "intro-$jid.log"
echo 'PASS intro'
)
