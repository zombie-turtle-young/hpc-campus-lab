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
lab-as brain02 lab-ai usage
rc=0
lab-as brain02 lab-ai bill "$(date -u +%Y-%m)" signal > g05.other 2>&1 || rc=$?
test "$rc" -ne 0
grep -F 'FORBIDDEN' g05.other
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
test -z "$(squeue -ah)"
lab-ai json > g05.before
python3 - <<'PY'
import json
d=json.load(open('g05.before'))
assert not d['busy'], 'inference busy'
assert d['users']['brain02']['enabled'], 'member already disabled; stop'
g=d['groups']['brain']
required=512+16  # 先给恢复后的短问句留足上下文和输出额度。
print('quota',g['quota'],'remaining',g['remaining'],'required',required)
assert g['remaining']>=required, '脑组剩余额度不足 528，暂不暂停成员。请用 lab-ai quota brain 核对'
PY
trap 'lab-ai resume brain02' EXIT
lab-ai pause brain02
lab-ai status
rc=0
lab-as brain02 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 2 --immediate=15 lab-ai ask '只回答数字，二加三等于几？' --max-tokens 16 > g05.denied 2>&1 || rc=$?
cat g05.denied
test "$rc" -ne 0
grep -Fq 'DISABLED' g05.denied
lab-ai resume brain02
trap - EXIT
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
test "$(id -un)" = trainee
test "$(hostname)" = control
mkdir -p "$HOME/hpc-labs/ai-labs"
cd "$HOME/hpc-labs/ai-labs"
lab-ai json > g05.after
lab-ai history | tee g05.history
python3 - <<'PY'
import json
a,b=[json.load(open('g05.'+s)) for s in ('before','after')]
assert a['month']==b['month']
x,y=a['groups']['brain'],b['groups']['brain']
assert y['quota']==x['quota'] and y['tokens']==x['tokens'] and y['amount_micros']==x['amount_micros']
assert y['denied']>x['denied']
assert b['users']['brain02']['enabled']
assert y['remaining']>=512+16 and not b['busy'], '成员已恢复，请检查脑组余额和推理槽位后再复测'
print('denials',x['denied'],'->',y['denied'],'CNY',y['amount_cny'])
PY
lab-as brain02 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 5 --immediate=15 lab-ai ask '只输出一个整数，二加三等于几？' --max-tokens 16 | tee g05.ok
grep -Fq 'PASS ai-ask' g05.ok
echo PASS g05
)
