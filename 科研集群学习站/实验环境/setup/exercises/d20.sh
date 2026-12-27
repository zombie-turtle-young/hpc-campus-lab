#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d20"
cd "$HOME/hpc-labs/d20"
scontrol ping | tee controller.txt
ref=$(sbatch --wait --parsable -J d20-probe -t 00:01:00 -o 'receipt-%j.txt' --wrap='echo "job=$SLURM_JOB_ID"; echo "nodes=$SLURM_JOB_NODELIST"; echo "user=$(id -un)"; echo "result=42"')
jid=${ref%%;*}
[[ $jid =~ ^[0-9]+$ ]]
printf '%s\n' "$jid" > last.id
cat "receipt-$jid.txt"
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d20"
cd "$HOME/hpc-labs/d20"
cat > observations.json <<'JSON'
{
  "expected_project": "alpha",
  "recorded_project": "alpha",
  "cross_group_read_allowed": true,
  "group_limit": 4,
  "concurrent_cards": {"A": 3, "B": 2},
  "physical_card_ids": null,
  "old_token_still_valid": true
}
JSON
python3 -m json.tool observations.json
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d20"
cd "$HOME/hpc-labs/d20"
cat > accept.py <<'PY'
import json, os, pwd, re
from pathlib import Path
def read(p):
    return Path(p).read_text()
jid = read('last.id').strip()
assert jid.isdigit()
receipt = read('receipt-'+jid+'.txt').splitlines()
assert 'job='+jid in receipt
assert 'user='+pwd.getpwuid(os.getuid()).pw_name in receipt
assert 'result=42' in receipt
assert any(x.startswith('nodes=') and len(x)>6 for x in receipt)
assert re.search(r'\bUP\b', read('controller.txt'), re.I)
print('LOCAL', jid, 'CPU_OK')
r = json.loads(read('observations.json'))
checks = [
    ('project', r['expected_project']==r['recorded_project'], 'billing_owner'),
    ('data', not r['cross_group_read_allowed'], 'data_owner'),
    ('quota', sum(r['concurrent_cards'].values()) <= r['group_limit'], 'scheduler_owner'),
    ('device', None if not r['physical_card_ids'] else r.get('device_review_passed'), 'hardware_review'),
    ('revocation', not r['old_token_still_valid'], 'identity_owner')
]
states = []
for i,(item,ok,owner) in enumerate(checks,1):
    status = 'UNKNOWN' if ok is None else ('OK' if ok else 'FAIL')
    states.append(status)
    print('E'+str(i), item, status, owner)
print('DRILL', 'REVIEW' if all(s=='OK' for s in states) else 'HOLD')
PY
python3 accept.py > report.txt
cat report.txt
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d20"
cd "$HOME/hpc-labs/d20"
jid=$(cat last.id)
grep -Fx "LOCAL $jid CPU_OK" report.txt
grep -Fx 'E1 project OK billing_owner' report.txt
grep -Fx 'E2 data FAIL data_owner' report.txt
grep -Fx 'E3 quota FAIL scheduler_owner' report.txt
grep -Fx 'E4 device UNKNOWN hardware_review' report.txt
grep -Fx 'E5 revocation FAIL identity_owner' report.txt
grep -Fx 'DRILL HOLD' report.txt
sha256sum controller.txt "receipt-$jid.txt" observations.json accept.py report.txt > evidence.sha256
sha256sum -c evidence.sha256
printf '%s\n' 'PASS d20'
)
