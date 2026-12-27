#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY'
import json,time
from pathlib import Path
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19100/snapshot',timeout=5) as r:
    s=json.load(r)
Path('m03.snapshot').write_text(json.dumps(s,ensure_ascii=False,indent=2))
for k in ['collected_utc','collectors','errors','nodes','counts','today','host']:
    print(k,s[k])
print('age_s',round(time.time()-s['timestamp'],1))
assert abs(time.time()-s['timestamp'])<30
assert {n['node'] for n in s['nodes']}=={'c01','c02'}
assert all(s['collectors'][k]==1 for k in ['sinfo','squeue','sacct','host'])
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY'
import json
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19090/api/v1/targets',timeout=5) as r:
    all_targets=json.load(r)['data']['activeTargets']
rows=[t for t in all_targets if t['labels'].get('job')=='hpc-lab']
for t in rows:
    print(t['scrapeUrl'],t['health'],t['lastScrape'],t['lastScrapeDuration'],t['lastError'])
assert rows and all(t['health']=='up' for t in rows)
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY' | tee m03.promql
import json, urllib.parse, urllib.request
def query(expr):
    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})
    with urllib.request.urlopen(u,timeout=5) as f:
        doc=json.load(f)
    assert doc['status']=='success', doc
    return doc['data']['result']
for expr in ['up{job="hpc-lab"}','hpc_collector_up','hpc_node_state',
             'sum(hpc_node_available)','hpc_host_cpu_percent',
             'hpc_host_memory_percent','hpc_host_disk_percent',
             '100 * sum(hpc_node_cpus_allocated) / sum(hpc_node_cpus_total)']:
    rows=query(expr)
    print(expr,[(r['metric'],r['value'][1]) for r in rows])
    assert rows, expr
    if expr.startswith('100 *'):
        assert 0<=float(rows[0]['value'][1])<=100
assert float(query('sum(hpc_node_cpus_total)')[0]['value'][1])==4
PY
echo PASS m03
)
