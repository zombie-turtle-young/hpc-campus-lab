#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d02"
cd "$HOME/hpc-labs/d02"
command -v ssh
ssh -V
cat > lab.conf <<'EOF'
Host hpc-demo
    HostName login-a.example.invalid
    User trainee
    Port 2222
    IdentityFile ~/.ssh/lab_demo
    IdentitiesOnly yes
    CanonicalizeHostname no
EOF
chmod 600 lab.conf
ls -l lab.conf
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d02"
ssh -G -T -F ./lab.conf hpc-demo > base.txt
grep -E '^(hostname|user|port|identityfile|identitiesonly) ' base.txt
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d02"
ssh -G -T -F ./lab.conf -p 22 hpc-demo > override.txt
grep '^port ' base.txt override.txt
grep -i '^[[:space:]]*port ' lab.conf
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d02"
for f in base.txt override.txt; do
  grep -qx 'hostname login-a.example.invalid' "$f"
  grep -qx 'user trainee' "$f"
  grep -Eq '^identityfile .*/lab_demo$' "$f"
done
grep -qx 'port 2222' base.txt
grep -qx 'port 22' override.txt
echo 'trainee@login-a.example.invalid  2222 -> 22'
echo 'PASS d02'
)
