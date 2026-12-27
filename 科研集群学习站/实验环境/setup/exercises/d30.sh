#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d30"
cd "$HOME/hpc-labs/d30"
sinfo -N -h -o '%N %T %c' > nodes.txt
test -s nodes.txt
cat nodes.txt
cat > verify.sbatch <<'JOB'
#!/bin/bash
#SBATCH --job-name=d30-accept
#SBATCH --time=00:01:00
#SBATCH --ntasks=1
#SBATCH --output=verify-%j.log
set -eu
echo "job=$SLURM_JOB_ID node=$(uname -n)"
python3 - <<'PY'
total = sum(range(1,101))
assert total == 5050
print('sum', total)
PY
JOB
raw=$(sbatch --parsable --wait verify.sbatch)
jid=$(printf '%s\n' "$raw" | cut -d';' -f1)
printf '%s\n' "$jid" > job.id
grep -Fq "job=$jid node=" "verify-$jid.log"
grep -Fxq 'sum 5050' "verify-$jid.log"
cat "verify-$jid.log"
)
(
set -eu
cd "$HOME/hpc-labs/d30"
cat > ledger.csv <<'CSV'
cluster,allocation,job,project,cards,minutes,cents_per_hour
A,a001,101,P1,2,90,400
B,b001,101,P1,1,120,400
CSV
cat > settle.py <<'PY'
import csv
from fractions import Fraction
with open('ledger.csv') as f:
    rows = list(csv.DictReader(f))
keys = {(r['cluster'],r['allocation']) for r in rows}
assert len(keys) == len(rows) == 2
hours, cents = 0, 0
for r in rows:
    h = Fraction(int(r['cards'])*int(r['minutes']),60)
    hours += h
    cents += h * int(r['cents_per_hour'])
    print(r['cluster'],r['allocation'],'job',r['job'],'card_hours',h)
assert hours == 5 and cents == 2000
print('total_hours',hours,'missing_hours',hours-3,'trial_yuan',cents/100)
PY
python3 settle.py > settlement.txt
cat settlement.txt
)
(
set -eu
cd "$HOME/hpc-labs/d30"
jid=$(cat job.id)
{
  echo '[LOCAL CPU JOB]'
  cat nodes.txt "verify-$jid.log"
  echo '[SIMULATED ACCOUNTING]'
  cat settlement.txt
  echo '[SIMULATED HANDOVER]'
  echo 'H: internal only; data owner to test isolated restore.'
  echo 'A: approved pilot only; operator to verify shared limits.'
  echo 'B: HOLD sharing; identity owner to retest revocation.'
  echo 'A+B: local limits 4+4 may allow 8; test global 4 and link loss.'
  echo 'Billing pending approval. Escalate to supervisor and remote support.'
} > handover.txt
grep -Fxq 'sum 5050' handover.txt
grep -Fxq 'total_hours 5 missing_hours 2 trial_yuan 20' handover.txt
sha256sum verify.sbatch job.id "verify-$jid.log" nodes.txt ledger.csv settle.py settlement.txt handover.txt > evidence.sha256
sha256sum -c evidence.sha256
cat handover.txt
echo "PASS d30"
)
