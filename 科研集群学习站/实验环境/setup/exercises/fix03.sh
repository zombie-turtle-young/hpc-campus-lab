#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/3"
cd "$HOME/hpc-labs/breakfix/3"
printf '%s\r\n' '#!/bin/bash' 'set -eu' 'echo "job=$SLURM_JOB_ID"' 'echo "format=LF_OK"' > windows.sbatch
rc=0
sbatch --parsable --wait -t 00:01:00 -J fix03-before -o 'before-%j.log' windows.sbatch > submit.out 2> submit.err || rc=$?
printf '%s\n' "$rc" > submit.rc
echo "submit_rc=$rc"
cat submit.out submit.err
python3 - <<'PY'
from pathlib import Path
raw = Path('windows.sbatch').read_bytes()
assert raw.count(b'\r\n') == 4
print('CRLF_LINES', raw.count(b'\r\n'))
PY
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/3"
cd "$HOME/hpc-labs/breakfix/3"
echo "rc=$(cat submit.rc)"
cat -A windows.sbatch
od -An -tx1 -N 16 windows.sbatch
cat submit.err
if test -s submit.out; then
  echo 'submission response'
  cat submit.out
else
  echo 'no job id in response'
fi
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/3"
cd "$HOME/hpc-labs/breakfix/3"
sed 's/\r$//' windows.sbatch > linux.sbatch
python3 - <<'PY'
from pathlib import Path
raw = Path('linux.sbatch').read_bytes()
assert b'\r' not in raw and raw.count(b'\n') == 4
print('LF_LINES', raw.count(b'\n'))
PY
bash -n linux.sbatch
ref=$(sbatch --parsable --wait -t 00:01:00 -J fix03-after -o 'after-%j.log' linux.sbatch)
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
grep -Fx "job=$jid" "after-$jid.log"
grep -Fx 'format=LF_OK' "after-$jid.log"
printf '%s\n' 'PASS fix03'
)
