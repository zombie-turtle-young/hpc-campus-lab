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
lab-as brain01 id
scontrol show licenses
lab-ai json > g03.before
python3 - <<'PY'
import json
d=json.load(open('g03.before'))
g=d['groups']['brain']
assert d['users']['brain01']['enabled']
required=512+32  # 本课单条短消息使用网关的最小上下文，加上输出上限。
print('month',d['month'],'remaining',g['remaining'],'required',required)
assert g['remaining']>=required, '脑组剩余额度不足 544，请用 lab-ai quota brain 核对，暂缓提交'
assert not d['busy'], '推理槽位正忙，待释放后再提交'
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
lab-as brain01 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 5 --immediate=15 lab-ai ask '只回答一个词，天空常见的颜色是什么？' --max-tokens 32 | tee g03.reply
grep -F 'PASS ai-ask' g03.reply
for step in {1..10};do
  lab-gpu json > g03.postgpu
  if python3 -c 'import json,sys; sys.exit(0 if json.load(open("g03.postgpu")).get("loaded") else 1)';then break;fi
  sleep 1
done
lab-ai json > g03.after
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
import json
from pathlib import Path
def load(f):
    return json.loads(Path(f).read_text())
a=next(json.loads(x.split(' ',1)[1]) for x in Path('g03.reply').read_text().splitlines() if x.startswith('AI_USAGE '))
print(a)
assert a['project']=='brain' and a['user']=='brain01' and str(a['job_id']).isdigit()
assert a['tokens']==a['input_tokens']+a['output_tokens'] and 0<a['output_tokens']<=32
assert a['amount_micros']==2*a['input_tokens']+6*a['output_tokens']
b,d=load('g03.before'),load('g03.after')
assert d['month']==b['month'], 'UTC month changed; reconcile per month'
delta=d['groups']['brain']['tokens']-b['groups']['brain']['tokens']
print('project delta',delta,'single call',a['tokens'])
assert delta>=a['tokens']
print('model residency',load('g03.postgpu').get('loaded'))
Path('g03.job').write_text(str(a['job_id'])+'\n')
PY
j=$(cat g03.job)
[[ "$j" =~ ^[1-9][0-9]*$ ]]
for i in {1..15};do
  sacct -X -nP -j "$j" -o JobIDRaw,User,Account,State,NodeList,ElapsedRaw,AllocTRES,ExitCode,Cluster > g03.sacct
  if grep -Eq "^${j}[|]brain01[|]brain[|](COMPLETED|TIMEOUT|FAILED|CANCELLED)[|]" g03.sacct;then break;fi
  sleep 1
done
cat g03.sacct
awk -F'|' -v j="$j" '
  $1==j {
    count++
    if ($2=="brain01" && $3=="brain" && $4=="COMPLETED" && $5=="c01" &&
        $7 ~ /(^|,)gres\/gpu=1(,|$)/ && $8=="0:0" && $9=="hpc-lab") ok++
  }
  END {exit !(count==1 && ok==1)}
' g03.sacct || { echo '作业未正常完成或分配不符，请先核对 lab-ai detail 和 sacct，勿直接重提。' >&2; exit 1; }
python3 -c 'import json; m=json.load(open("g03.postgpu")).get("loaded"); assert m and m.get("size_vram",0)>0, "No GPU residency. Check lab-gpu status before retrying."'
echo PASS g03
)
