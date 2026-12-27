#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
test -s m07.pair && test -s m08.probe || { echo '请完成第 7、8 课'; exit 1; }
for attempt in {1..8}; do
  if timeout -k 2s 10s lab-monitor inspect > m09.inspect 2>&1 && grep -Fxq 'PASS inspection' m09.inspect; then
    break
  fi
  cat m09.inspect >&2
  if (( attempt == 8 )); then
    echo '复检仍有异常，请核查采集目标、最近自动备份和活跃告警。' >&2
    lab-monitor alerts >&2 || true
    exit 1
  fi
  printf '巡检第 %s 次未通过，4 秒后复查。\n' "$attempt" >&2
  sleep 4
done
cat m09.inspect
date -u +%FT%TZ | tee m09.time
lab-monitor alerts | tee m09.alerts
sinfo -N -h -o '%N|%T|%C|%E' | tee m09.nodes
squeue -a -o '%.12i %.10a %.12T %R' | tee m09.queue
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
python3 - <<'PY'
import json
from pathlib import Path
a,b=json.loads(Path('m07.pair').read_text())
job,node,user=Path('m08.probe').read_text().strip().split()
assert (a['node'],a['status'],b['status'])==('c02','firing','resolved')
assert a['fingerprint']==b['fingerprint'] and a['startsAt']==b['startsAt']
assert node=='c02' and user=='trainee' and job.isdigit()
for name in ['m08.timeline','m08.range','m08.probe','m09.inspect']:
    assert Path(name).stat().st_mtime>=Path('m07.pair').stat().st_mtime,name
lines=[
    'UTC 复检 '+Path('m09.time').read_text().strip(),
    '集群 hpc-lab，专用实验环境，c02 计划排空演练',
    '影响范围为 c02 暂停接受新分配，c01 的观测见 m08.range',
    '事件 '+a['alertname']+'  指纹 '+a['fingerprint'],
    '触发送达 '+a['received_utc']+'  恢复送达 '+b['received_utc'],
    '已恢复调度，复测作业 '+job+' 在 '+node+' 以 '+user+' 执行',
    '待人工复核 m09.alerts 与 m09.queue 及未决事项',
    '交班人 ______ 接班人 ______ 工单号 ______ 下一次复查 ______'
]
text='\n'.join(lines)+'\n'
Path('m09.summary').write_text(text)
print(text)
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
d=$(mktemp -d "$PWD/handover-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
cp m07.{before,reason,drain,impact,after,pair} m08.{timeline,range,probe} \
   m09.{time,inspect,alerts,nodes,queue,summary} "$d/"
(cd "$d" && sha256sum m0* > SHA256SUMS && sha256sum -c SHA256SUMS)
tar -czf "$d.tar.gz" -C "$d" .
python3 - "$d.tar.gz" <<'PY'
import sys,tarfile,hashlib
with tarfile.open(sys.argv[1],'r:gz') as pack:
    lines=pack.extractfile('./SHA256SUMS').read().decode().splitlines()
    assert len(lines)==15
    for line in lines:
        digest,name=line.split()
        assert hashlib.sha256(pack.extractfile('./'+name).read()).hexdigest()==digest
    print('Verified',len(lines),'evidence files',sys.argv[1])
PY
echo PASS m09
)
