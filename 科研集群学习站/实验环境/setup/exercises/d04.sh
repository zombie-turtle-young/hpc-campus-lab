#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d04"
cd "$HOME/hpc-labs/d04"
test "$(id -u)" -ne 0
command -v setfacl getfacl
chmod 700 .
mkdir -p sample
chmod 700 sample
printf 'demo-only\n' > sample/input.txt
chmod 600 sample/input.txt
id
ls -ldn . sample sample/input.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d04"
python3 - <<'PY' | tee walk.txt
from pathlib import Path
d = Path('sample')
f = d / 'input.txt'
try:
    d.chmod(0o600)
    print('names', [p.name for p in d.iterdir()])
    try:
        f.read_text()
    except PermissionError:
        print('DENIED as expected')
    else:
        raise RuntimeError('Check user and filesystem')
finally:
    d.chmod(0o700)
print('RESTORED', f.read_text().strip())
PY
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d04"
setfacl -m u:4101:rw-,m::r-- sample/input.txt
LC_ALL=C getfacl -n -e sample/input.txt | tee acl.txt
stat -c '%n uid=%u gid=%g mode=%a' sample/input.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d04"
grep -qx 'DENIED as expected' walk.txt
grep -qx 'RESTORED demo-only' walk.txt
grep -Eq '^user:4101:rw-.*#effective:r--' acl.txt
grep -q '^mask::r--' acl.txt
setfacl -x u:4101 sample/input.txt
chmod 600 sample/input.txt
getfacl -n sample/input.txt > restored.txt
test "$(grep -c '^user:4101:' restored.txt)" -eq 0
test "$(stat -c '%a' sample)" = 700
grep -qx 'demo-only' sample/input.txt
echo 'PASS d04'
)
