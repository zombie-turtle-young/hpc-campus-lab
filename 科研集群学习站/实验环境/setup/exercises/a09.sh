#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
test -s a04.tsv || { echo '请先完成第 4 课'; exit 1; }
date -u +%Y-%m | tee a09.month
cat /etc/hpc-lab/rates.json
cat a04.tsv
test "$(wc -l < a04.tsv)" -eq 4
hpc-bill --help
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
m=$(cat a09.month)
expect=()
while read -r u a j; do
  [[ "$j" =~ ^[0-9]+$ ]]
  expect+=(--expect-job "$j")
done < a04.tsv
hpc-bill "$m" "${expect[@]}" | tee a09.full
for a in brain signal; do
  hpc-bill "$m" --account "$a" | tee "a09.$a"
done
cd "$HOME/hpc-labs/bills/$m"
cat summary.csv
head -n 5 jobs.csv
head -n 5 exceptions.csv
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
m=$(cat a09.month)
lab-as brain01 hpc-bill "$m"
lab-as brain01 cat "hpc-labs/bills/$m/jobs.csv" > a09.person.csv
python3 - <<'PY'
import csv
from pathlib import Path
root=Path.home()/"hpc-labs"/"bills"/Path("a09.month").read_text().strip()
def read(p):
    with p.open(encoding="utf-8-sig",newline="") as f:
        return list(csv.DictReader(f))
all_rows=read(root/"jobs.csv")
for account in ["brain","signal"]:
    part=read(root/account/"jobs.csv")
    assert part and all(j["account"]==account for j in part)
    ids=lambda xs:{(j["cluster"],j["db_index"]) for j in xs}
    assert ids(part)==ids(j for j in all_rows if j["account"]==account)
    print(account,len(part),"jobs")
seen={(r["user"],r["account"],r["job_id"]) for r in all_rows}
for s in Path("a04.tsv").read_text().splitlines():
    assert tuple(s.split()) in seen, s
own=read(Path("a09.person.csv"))
assert own and all(r["user"]=="brain01" and r["account"]=="brain" for r in own)
print("Personal rows",len(own))
PY
echo 'PASS a09'
)
