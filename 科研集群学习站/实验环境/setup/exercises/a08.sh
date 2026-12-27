#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
test -s a04.tsv || { echo '请先完成第 4 课'; exit 1; }
j=$(awk 'NR==1 {print $3}' a04.tsv)
[[ "$j" =~ ^[0-9]+$ ]]
sacct -a -j "$j" -o JobID,User,Account,State,AllocCPUS,ElapsedRaw,TotalCPU
sacct -a -X -j "$j" -o JobID,Account,AllocCPUS,ElapsedRaw,State
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
ids=$(cut -f3 a04.tsv | paste -sd,)
[[ "$ids" =~ ^[0-9]+(,[0-9]+){3}$ ]]
for i in {1..20}; do
  sacct -a -X -nP -j "$ids" \
    -o Cluster,DBIndex,JobIDRaw,User,Account,AllocCPUS,ElapsedRaw,State,ExitCode > a08.psv
  [[ $(grep -c '|COMPLETED|0:0$' a08.psv || true) == 4 ]] && break
  sleep 1
done
cat a08.psv
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
python3 - <<'PY' | tee a08.audit
from pathlib import Path
from collections import Counter
want = {j:(u,a) for u,a,j in (s.split() for s in Path('a04.tsv').read_text().splitlines())}
keys = set()
usage = Counter()
assert len(want)==4
for row in Path("a08.psv").read_text().splitlines():
    c,k,j,u,a,n,t,state,rc = row.split("|")
    assert c=="hpc-lab" and int(k)>0 and (c,k) not in keys
    keys.add((c,k))
    assert want.pop(j)==(u,a)
    assert state=="COMPLETED" and rc=="0:0" and int(n)==1 and int(t)>0
    usage[a]+=int(n)*int(t)
    print(j, u, a, int(n)*int(t), "CPU seconds")
assert not want and set(usage)=={"brain","signal"}
for group,seconds in sorted(usage.items()):
    print(group,seconds,round(seconds/3600,6),"CPU hours")
PY
sreport -t Seconds cluster AccountUtilizationByUser Start="$(date -u +%Y-%m-01)" End=now
echo 'PASS a08'
)
