#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
m=$(cat a09.month)
test "$m" = "$(date -u +%Y-%m)"
sha256sum "$HOME/hpc-labs/bills/$m/manifest.json" > a10.before
rc=0
ref=$(lab-as brain02 sbatch --parsable --wait -A brain -J audit-fail \
  -n1 -c1 -t 00:01:00 --wrap='echo "intentional failure"; sleep 2; exit 7') || rc=$?
jid=${ref%%;*}
[[ "$jid" =~ ^[0-9]+$ ]]
test "$rc" -ne 0
echo "$jid" | tee a10.id
lab-as brain02 cat "slurm-$jid.out"
echo "exit=$rc"
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
m=$(cat a09.month)
j=$(cat a10.id)
hpc-bill "$m" --expect-job "$j" | tee a10.run
sacct -a -X -j "$j" -o JobIDRaw,User,Account,State,ExitCode,ElapsedRaw
cd "$HOME/hpc-labs/bills/$m"
test -d history
ls -1 history | tail -n 3
head -n 3 exceptions.csv
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
python3 - <<'PY' | tee a10.review
import csv, hashlib, json
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
m=Path("a09.month").read_text().strip()
j=Path("a10.id").read_text().strip()
p=Path.home()/"hpc-labs"/"bills"/m
digest=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
previous=Path("a10.before").read_text().split()[0]
assert any(digest(f)==previous for f in (p/"history").glob("*/manifest.json"))
meta=json.loads((p/"manifest.json").read_text())
rates=json.loads((p/"rates.json").read_text())
assert meta["month"]==m and rates["version"]==meta["version"]
assert len(meta["sha256"])==6
for name,h in meta["sha256"].items():
    assert digest(p/name)==h, name
def rows(name):
    with (p/name).open(encoding="utf-8-sig",newline="") as f:
        return list(csv.DictReader(f))
exceptions=rows("exceptions.csv")
assert any(x["job_id"]==j and x["state"]=="FAILED" for x in exceptions)
usage=Counter()
keys=set()
for r in rows("jobs.csv"):
    key=r["cluster"],r["db_index"]
    assert key not in keys and r["job_id"]!=j
    keys.add(key)
    n=int(r["alloc_cpus"])*int(r["seconds"])
    assert n==int(r["cpu_seconds"])
    usage[r["cluster"],r["account"]]+=n
total=Decimal(0)
for r in rows("summary.csv"):
    a=r["account"]
    n=usage.pop((r["cluster"],a))
    assert n==int(r["cpu_seconds"])
    amount=(n*Decimal(rates["accounts"][a])/3600).quantize(Decimal("0.01"),ROUND_HALF_UP)
    assert amount==Decimal(r["amount_yuan"])
    total+=amount
    print(a,n,"CPU seconds",amount,"CNY")
assert not usage and total==Decimal(meta["totals"]["amount_yuan"])
print("Checked",len(keys),"jobs, held",len(exceptions),"rows, total",total)
PY
echo 'PASS a10'
)
