#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY'
import json
from urllib.request import urlopen
with urlopen('http://127.0.0.1:13000/grafana/api/health',timeout=5) as r:
    info=json.load(r)
print(info)
assert info['database']=='ok'
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY' | tee m04.panels
import json
from urllib.request import urlopen
url='http://127.0.0.1:13000/grafana/api/dashboards/uid/hpc-lab-ops'
with urlopen(url,timeout=5) as r:
    dashboard=json.load(r)['dashboard']
print(dashboard['title'],dashboard['uid'])
def panels(items):
    for p in items:
        yield p
        yield from panels(p.get('panels',[]))
found=[]
for panel in panels(dashboard['panels']):
    for t in panel.get('targets',[]):
        if t.get('expr'):
            print(panel['title'],'->',t['expr'])
            found.append(t['expr'])
assert dashboard['uid']=='hpc-lab-ops'
assert any('hpc_node_available' in expr for expr in found)
assert any('hpc_jobs' in expr for expr in found)
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
date -u +%FT%TZ
python3 - <<'PY' | tee m04.compare
import json, urllib.parse, urllib.request
def query(expr):
    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})
    with urllib.request.urlopen(u,timeout=5) as f:
        doc=json.load(f)
    assert doc['status']=='success', doc
    return doc['data']['result']
for expr in ['sum(hpc_node_available)','hpc_jobs{state="RUNNING"}','hpc_host_memory_percent']:
    rows=query(expr)
    assert rows,expr
    t,v=rows[0]['value']
    print(expr,'sample_time',t,'value',v)
PY
squeue -a -h -o '%i %T %C %N'
test -s m04.panels
echo PASS m04
)
