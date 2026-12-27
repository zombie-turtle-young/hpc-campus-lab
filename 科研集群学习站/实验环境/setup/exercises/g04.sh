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
lab-gpu json > g04.services
lab-ai json > g04.before
python3 - <<'PY'
import json
d=json.load(open('g04.services'))
for k in ('webui','gateway','ollama'):
    print(k,d['services'].get(k))
    assert d['services'].get(k)==1
m=json.load(open('g04.before'))
print(m['month'],m['groups']['signal'])
if not m['users']['signal01']['enabled'] or m['busy'] or m['groups']['signal']['remaining']<512+128:
    print('手动对话前请检查 signal01 授权、槽位和余额。默认输出上限 128 时短问句至少需 640 个 token。')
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
m=$(date -u +%Y-%m)
lab-ai detail "$m" signal > g04.previous.csv
printf '%s\n' "$m" > g04.month
date -u +%FT%TZ
lab-ai usage "$m" signal
echo '已记录基线。请在 Open WebUI 用 signal01 完成一轮合成对话，再单独运行第 3 步。'
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
m=$(date -u +%Y-%m)
test -s g04.previous.csv && test -s g04.month || { echo '请先运行第 2 步保存基线'; exit 1; }
test "$(cat g04.month)" = "$m" || { echo '已跨 UTC 月份。请保留旧明细，并在新账期重新记录基线'; exit 1; }
lab-ai detail "$m" signal > g04.current.csv
lab-gpu json > g04.recheck
python3 - <<'PY'
import csv,json
def rows(n):
    with open(n,encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))
prior={r['id'] for r in rows('g04.previous.csv')}
current=rows('g04.current.csv')
assert prior.issubset({r['id'] for r in current}), '当前明细缺少基线记录，请核对账期和项目'
new=[r for r in current if r['id'] not in prior and r['project']=='signal' and r['user']=='signal01']
for r in new:
    print(*(r[k] for k in ('created_utc','source','status','user','job_id','tokens','amount_cny')))
s=json.load(open('g04.recheck'))['services']
assert s['webui']==s['gateway']==s['ollama']==1
print('PASS g04-services')
web=[r for r in new if r['source']=='webui' and r['status']=='ok']
for r in web:
    assert r['job_id'].isdigit() and int(r['job_id'])>0, '缺少有效的 Slurm 作业号'
    inp,out=int(r['input_tokens']),int(r['output_tokens'])
    assert inp>=0 and out>0 and int(r['tokens'])==inp+out, '请复核输入和输出用量'
    assert int(r['amount_micros'])==2*inp+6*out, '请复核本次费用'
if web:
    print('PASS g04-webui')
else:
    print('PENDING g04-webui 仅通过服务检查。未观察到 signal01 新增的成功对话，请保留基线，完成对话后只重跑第 3 步。')
PY
echo PASS g04
)
