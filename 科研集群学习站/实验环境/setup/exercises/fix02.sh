#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/2"
cd "$HOME/hpc-labs/breakfix/2"
cat > wrong.py <<'PY'
total = sum(range(1,100))
print("total=" + str(total))
PY
rc=0
ref=$(sbatch --parsable --wait -t 00:01:00 -J fix02-before -o 'before-%j.log' --wrap='python3 wrong.py') || rc=$?
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
printf '%s\n' "$jid" > before.id
printf '%s\n' "$rc" > before.rc
echo "job=$jid rc=$rc"
test "$rc" = 0
grep -Fx 'total=4950' "before-$jid.log"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/2"
cd "$HOME/hpc-labs/breakfix/2"
jid=$(cat before.id)
[[ $jid =~ ^[0-9]+$ ]]
cat wrong.py
echo "rc=$(cat before.rc)"
actual=$(awk -F= '$1=="total" {print $2}' "before-$jid.log")
[[ $actual =~ ^[0-9]+$ ]]
expected=$((100*101/2))
echo "expected=$expected actual=$actual delta=$((expected-actual))"
test "$((expected-actual))" = 100
python3 -c 'r=range(1,100); print("count",len(r),"last",r[-1])'
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/breakfix/2"
cd "$HOME/hpc-labs/breakfix/2"
cat > verified.py <<'PY'
n = 100
total = sum(range(1,n+1))
expected = n*(n+1)//2
print("total=" + str(total))
if total != expected:
    raise SystemExit(12)
print("verified")
PY
ref=$(sbatch --parsable --wait -t 00:01:00 -J fix02-after -o 'after-%j.log' --wrap='python3 verified.py')
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
grep -Fx 'total=5050' "after-$jid.log"
grep -Fx 'verified' "after-$jid.log"
printf '%s\n' 'PASS fix02'
)
