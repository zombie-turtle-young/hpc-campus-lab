#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d25"
cd "$HOME/hpc-labs/d25"
mkdir -p bank index approval
for t in 0900 1100 1300; do
  mkdir -p "bank/$t"
  printf 'P07 batch=%s value=42\n' "$t" > "bank/$t/data.txt"
  (cd "bank/$t" && sha256sum data.txt > files.sha256)
done
printf '0900\n1100\n' > index/available
printf 'lead\nformer\n' > bank/1100/old.members
printf 'lead\n' > approval/current.members
cat index/available approval/current.members
)
(
set -eu
cd "$HOME/hpc-labs/d25"
python3 - <<'PY'
from pathlib import Path
def mins(t):
    return 60*int(t[:2])+int(t[2:])
files = {p.name for p in Path('bank').iterdir() if (p/'data.txt').is_file()}
index = set(Path('index/available').read_text().split())
point = max(files & index)
loss = mins('1340') - mins(point)
down = mins('1610') - mins('1340')
assert (point,loss,down) == ('1100',160,150)
Path('chosen.txt').write_text(point+'\n')
print('point',point,'loss_min',loss,'RPO_ok',loss<=120,'down_min',down,'RTO_ok',down<=180)
PY
)
(
set -eu
cd "$HOME/hpc-labs/d25"
point=$(cat chosen.txt)
test "$point" = 1100
grep -Fxq "$point" index/available
(cd "bank/$point" && sha256sum -c files.sha256)
mkdir -p restore/P07
cp "bank/$point/data.txt" "bank/$point/files.sha256" restore/P07/
(cd restore/P07 && sha256sum -c files.sha256)
grep -Fx 'P07 batch=1100 value=42' restore/P07/data.txt
cp approval/current.members restore/P07/effective.members
grep -Fxq former bank/1100/old.members
grep -Fxq lead restore/P07/effective.members
if grep -Fxq former restore/P07/effective.members; then exit 1; fi
echo 'former excluded from plan'
echo "PASS d25"
)
