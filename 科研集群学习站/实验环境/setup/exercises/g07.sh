#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
test -z "$(squeue -ah)"
sinfo -Nh -o '%N|%T|%C' | tee g07.nodes
grep -F 'c01|idle|' g07.nodes
grep -F 'c02|idle|' g07.nodes
scontrol show licenses | tee g07.licenses
grep -E 'LicenseName=ollama([[:space:]]|$)' g07.licenses
grep -E 'Free=1([[:space:]]|$)' g07.licenses
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
first=$(lab-as brain01 sbatch --parsable -A brain -J ai-hold -w c01 --licenses=ollama:1 -N1 -n1 -c1 -t 1 -o /dev/null --wrap='sleep 15')
a=${first%%;*}
[[ "$a" =~ ^[0-9]+$ ]]
echo "$a" > g07.first
for i in {1..25};do
  squeue -ah -o '%i|%T|%R' > g07.start
  if grep -Fq "$a|RUNNING|" g07.start;then break;fi
  sleep 1
done
grep -F "$a|RUNNING|" g07.start
second=$(lab-as signal01 sbatch --parsable -A signal -J ai-next -w c02 --licenses=ollama:1 -N1 -n1 -c1 -t 1 -o /dev/null --wrap='sleep 2')
b=${second%%;*}
[[ "$b" =~ ^[0-9]+$ && "$a" != "$b" ]]
echo "$b" > g07.second
sleep 2
squeue -ah -o '%i|%T|%R' | tee g07.queue
scontrol show licenses | tee g07.held
grep -F "$a|RUNNING|" g07.queue
grep -F "$b|PENDING|" g07.queue
grep -E 'Used=1([[:space:]]|$)' g07.held
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
a=$(cat g07.first)
b=$(cat g07.second)
[[ "$a" =~ ^[0-9]+$ && "$b" =~ ^[0-9]+$ ]]
for i in {1..55};do
  sacct -nPX -j "$a,$b" -o JobIDRaw,User,Account,State,NodeList,Start,End > g07.sacct
  if [[ $(grep -cF '|COMPLETED|' g07.sacct) == 2 ]];then break;fi
  sleep 1
done
cat g07.sacct
python3 - "$a" "$b" <<'PY'
import sys,datetime
rows={r[0]:r for r in (line.strip().split('|') for line in open('g07.sacct'))}
a,b=rows[sys.argv[1]],rows[sys.argv[2]]
assert a[1:5]==['brain01','brain','COMPLETED','c01']
assert b[1:5]==['signal01','signal','COMPLETED','c02']
fmt=datetime.datetime.fromisoformat
assert fmt(a[5])<fmt(a[6])<=fmt(b[5])<fmt(b[6])
print('License intervals did not overlap')
PY
scontrol show licenses | tee g07.recheck
grep -E 'Free=1([[:space:]]|$)' g07.recheck
echo PASS g07
)
