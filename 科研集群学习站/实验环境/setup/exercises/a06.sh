#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
sacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES | tee a06.cap
awk -F'|' '$1=="brain" && $2=="" && $3 ~ /(^|,)cpu=2(,|$)/ {ok=1} END {exit !ok}' a06.cap
squeue -o '%i %u %a %T %C %R'
sinfo -N -h -o '%N %T %C' | tee a06.nodes
test "$(awk '$2=="idle"{n++} END{print n+0}' a06.nodes)" -ge 2
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
a=$(lab-as brain01 sbatch -A brain --parsable -J pool-first \
  -n1 -c2 -t 00:01:00 --wrap='hostname; sleep 20')
a=${a%%;*}
[[ "$a" =~ ^[0-9]+$ ]]
echo "$a" > a06.ids
for i in {1..35}; do
  s=$(lab-as brain01 squeue -h -j "$a" -o '%T' || true)
  [[ "$s" == RUNNING ]] && break
  sleep 1
done
test "$s" = RUNNING
b=$(lab-as brain02 sbatch -A brain --parsable -J pool-second \
  -n1 -c2 -t 00:01:00 --wrap='hostname; sleep 3')
b=${b%%;*}
[[ "$b" =~ ^[0-9]+$ ]]
echo "$b" >> a06.ids
: > a06.queue
for i in {1..16}; do
  date -u '+%T' >> a06.queue
  lab-as brain01 squeue -h -j "$a" -o '%i %u %a %T %C %R' >> a06.queue || true
  lab-as brain02 squeue -h -j "$b" -o '%i %u %a %T %C %R' >> a06.queue || true
  sinfo -N -h -o '%N %C' >> a06.queue
  grep -Eiq 'PENDING.*(AssocGrp|QOSGrp)' a06.queue && break
  sleep 1
done
tail -n 12 a06.queue
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
ids=$(paste -sd, a06.ids)
for i in {1..60}; do
  sacct -a -X -nP -j "$ids" -o JobIDRaw,User,Account,State,AllocCPUS,Start,End > a06.final
  [[ $(grep -c '|COMPLETED|' a06.final || true) == 2 ]] && break
  sleep 1
done
cat a06.final
grep -Eiq 'PENDING.*(AssocGrp|QOSGrp)' a06.queue
python3 - <<'PY'
from pathlib import Path
a,b = Path("a06.ids").read_text().split()
rows = {r[0]:r for r in (line.split("|") for line in Path("a06.final").read_text().splitlines())}
assert rows[a][1:5] == ["brain01","brain","COMPLETED","2"]
assert rows[b][1:5] == ["brain02","brain","COMPLETED","2"]
assert rows[a][6] <= rows[b][5]
print("NO OVERLAP", rows[a][6], rows[b][5])
PY
echo 'PASS a06'
)
