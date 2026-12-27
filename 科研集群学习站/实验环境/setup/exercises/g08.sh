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
lab-gpu status
lab-monitor alerts
lab-monitor json > g08.before
python3 - <<'PY'
import json
d=json.load(open('g08.before'))
assert isinstance(d['events'],list)
assert not [a for a in d['alerts'] if a['labels']['alertname']=='HpcAiProbeDrill']
print('prior notifications',len(d['events']))
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
t=$(date -u +%s)
echo "$t" > g08.start
lab-gpu drill | tee g08.drill
grep -Fq 'PASS ai-drill' g08.drill
lab-monitor ai-wait drill resolved "$t" | tee g08.recovered
grep -Fq 'PASS ai-wait drill resolved' g08.recovered
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
lab-monitor json > g08.after
python3 - <<'PY'
import json
from pathlib import Path
a,b=[json.load(open('g08.'+x)) for x in ('before','after')]
ev=[e for e in b['events'] if e not in a['events'] and e['alertname']=='HpcAiProbeDrill']
pairs=[(x,y) for i,x in enumerate(ev) for y in ev[i+1:] if
       x['status']=='firing' and y['status']=='resolved' and
       (x['fingerprint'],x['startsAt'])==(y['fingerprint'],y['startsAt'])]
assert pairs, 'no matching notification pair for this run'
Path('g08.pair').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))
for x in pairs[-1]:
    print(x['received_utc'],x['alertname'],x['status'],x['fingerprint'])
assert not any(x['labels']['alertname']=='HpcAiProbeDrill' for x in b['alerts'])
PY
lab-gpu status
echo PASS g08
)
