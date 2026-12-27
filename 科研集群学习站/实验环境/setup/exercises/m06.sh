#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY' | tee m06.rules
import json
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19090/api/v1/rules?type=alert',timeout=5) as r:
    groups=json.load(r)['data']['groups']
rules={a['name']:a for g in groups for a in g['rules'] if a.get('type')=='alerting'}
for name,a in rules.items():
    print(name,a['health'],a['state'],a['duration'],a['query'])
required={'HpcNodeUnavailable','HpcCollectorDown','HpcExporterDown','HpcMemoryHigh','HpcDiskHigh'}
assert required.issubset(rules)
assert all(rules[n]['health']=='ok' for n in required)
assert float(rules['HpcNodeUnavailable']['duration'])==4
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY' | tee m06.route
import json
from urllib.request import urlopen
def get(path):
    with urlopen('http://127.0.0.1:'+path,timeout=5) as r:
        return json.load(r)
managers=get('19090/api/v1/alertmanagers')['data']['activeAlertmanagers']
print(managers)
assert any(':19093' in a['url'] for a in managers)
alerts=get('19093/api/v2/alerts')
assert isinstance(alerts,list)
print('Alertmanager rows',len(alerts))
for a in alerts:
    print(a['labels'].get('alertname'),a['labels'].get('node'),a['status']['state'])
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
lab-monitor alerts | tee m06.current
lab-monitor history | tee m06.history
python3 - <<'PY'
import json
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
    events=json.load(r)
assert isinstance(events,list)
print('Recent events',len(events))
for e in events[-5:]:
    print(e['received_utc'],e['status'],e['alertname'],e.get('node'))
PY
echo PASS m06
)
