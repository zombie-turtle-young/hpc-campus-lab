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
for attempt in {1..8}; do
  if timeout -k 2s 10s lab-monitor inspect > g10.inspect 2>&1 && grep -Fxq 'PASS inspection' g10.inspect; then
    break
  fi
  cat g10.inspect >&2
  if (( attempt == 8 )); then
    echo '复检仍有异常，请核查采集目标、最近自动备份和活跃告警。' >&2
    lab-monitor alerts >&2 || true
    exit 1
  fi
  printf '巡检第 %s 次未通过，4 秒后复查。\n' "$attempt" >&2
  sleep 4
done
cat g10.inspect
date -u +%FT%TZ | tee g10.utc
lab-gpu status | tee g10.gpu
lab-ai status | tee g10.meter
lab-ai json > g10.state
lab-monitor alerts | tee g10.alerts
scontrol show licenses | tee g10.license
grep -Eq 'Free=1([[:space:]]|$)' g10.license
test -z "$(squeue -ah)"
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
grep -Fx 'PASS ai-reconcile' g09.check
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
python3 - <<'PY' | tee g10.summary
import json,csv,re,subprocess
from pathlib import Path
def text(f):return Path(f).read_text().strip()
def data(f):return json.loads(text(f))
j=text('g03.job')
assert re.fullmatch(r'[1-9][0-9]*',j), '请核对 G03 作业号'
fields='JobIDRaw,User,Account,State,NodeList,ElapsedRaw,AllocTRES,ExitCode,Cluster'
live=subprocess.check_output(['sacct','-nPX','-j',j,'-o',fields],text=True,timeout=15)
for source,raw in [('g03.sacct',text('g03.sacct')),('SlurmDBD',live)]:
    rows=[line.split('|') for line in raw.splitlines() if line.startswith(j+'|')]
    assert len(rows)==1, (source,j,'缺失或重复的主作业记录')
    row=rows[0]
    assert row[:5]==[j,'brain01','brain','COMPLETED','c01'], (source,row)
    assert len(row)>=7 and 'gres/gpu=1' in row[6].split(','), (source,row)
    # 旧版 G03 快照只有前七列，退出码与集群始终从当前 SlurmDBD 复核。
    if source=='SlurmDBD' or len(row)!=7:
        assert row[7:]==['0:0','hpc-lab'], (source,row)
    print(source,'|'.join(row))
d=data('g10.state')
assert d['month']==text('g09.month')
assert d['users']['brain02']['enabled'] and not d['busy']
assert d['groups']['signal']['quota']==data('g06.before')['groups']['signal']['quota']
a,b=data('g08.pair')
assert (a['status'],b['status'])==('firing','resolved')
assert (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])
with open('g09.detail.csv',encoding='utf-8-sig',newline='') as f:
    assert any(r['job_id']==j and r['status']=='ok' and r['user']=='brain01'
               and r['project']=='brain' and r['source']=='slurm' and int(r['tokens'])>0
               and r['created_utc'][:7]==d['month'] for r in csv.DictReader(f)), '未找到 G03 对应的成功推理流水'
print('HPC-Lab AI 交接',text('g10.utc'),d['model'],'推理作业',j)
print('告警',a['alertname'],a['fingerprint'],a['received_utc'],'->',b['received_utc'])
print(text('g09.check'))
print('另核对 WebUI 对话、待跟进事项、交班人、接收人和下次复查时间')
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
python3 - <<'PY'
from pathlib import Path
import tempfile,hashlib,tarfile,shutil
names=('g03.job g03.sacct g05.history g06.history g07.queue g07.sacct g08.pair '
       'g09.month g09.bill.csv g09.detail.csv g09.brain.csv g09.signal.csv g09.check '
       'g10.utc g10.gpu g10.meter g10.alerts g10.inspect g10.license g10.summary').split()
folder=Path(tempfile.mkdtemp(dir='.',prefix='ai-handover-'))
rows=[]
for name in names:
    src=Path(name)
    assert src.is_file() and not src.is_symlink() and src.stat().st_size>0,name
    dest=folder/name
    shutil.copyfile(src,dest)
    rows.append(hashlib.sha256(dest.read_bytes()).hexdigest()+'  '+name)
(folder/'SHA256SUMS').write_text('\n'.join(rows)+'\n')
out=folder.with_name(folder.name+'.tar.gz')
with tarfile.open(out,'x:gz') as t:
    for name in names+['SHA256SUMS']:t.add(folder/name,arcname=name)
with tarfile.open(out,'r:gz') as t:
    assert t.extractfile('SHA256SUMS').read().decode().splitlines()==rows
    for row in rows:
        sha,name=row.split()
        assert hashlib.sha256(t.extractfile(name).read()).hexdigest()==sha
print('Verified evidence files',len(names),out.resolve())
PY
echo PASS g10
)
