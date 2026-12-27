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
lab-ai quota signal
lab-as signal01 lab-ai quota signal
sacctmgr -nP show assoc where account=signal format=Account,User,GrpTRES
scontrol show licenses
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
lab-ai json > g06.before
python3 - <<'PY'
import json
d=json.load(open('g06.before'))
assert not d['busy'], 'inference busy'
assert d['users']['signal01']['enabled'], 'member already disabled; stop'
g=d['groups']['signal']
required=512+16  # 先给恢复后的短问句留足上下文和输出额度。
print('quota',g['quota'],'remaining',g['remaining'],'required',required)
assert g['remaining']>=required, '信号组剩余额度不足 528，暂不调额。请用 lab-ai quota signal 核对'
PY
read -r used old < <(python3 -c 'import json; g=json.load(open("g06.before"))["groups"]["signal"]; print(g["tokens"],g["quota"])')
[[ "$used" =~ ^[0-9]+$ && "$old" =~ ^[0-9]+$ ]]
echo "used=$used original=$old"
trap 'lab-ai set-quota signal "$old"' EXIT
lab-ai set-quota signal "$used"
lab-ai quota signal
rc=0
lab-as signal01 srun -A signal --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 2 --immediate=15 lab-ai ask '只回答数字，二加三等于几？' --max-tokens 16 > g06.denied 2>&1 || rc=$?
cat g06.denied
test "$rc" -ne 0
grep -Fq 'QUOTA' g06.denied
lab-ai set-quota signal "$old"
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
lab-ai json > g06.after
lab-ai history | tee g06.history
python3 - <<'PY'
import json
a,b=[json.load(open('g06.'+s)) for s in ('before','after')]
assert a['month']==b['month']
x,y=a['groups']['signal'],b['groups']['signal']
assert y['quota']==x['quota'] and y['tokens']==x['tokens'] and y['amount_micros']==x['amount_micros']
assert y['denied']>x['denied']
assert b['users']['signal01']['enabled']
assert y['remaining']>=512+16 and not b['busy'], '额度已恢复，请检查信号组余额和推理槽位后再复测'
print('denials',x['denied'],'->',y['denied'],'CNY',y['amount_cny'])
PY
lab-as signal01 srun -A signal --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 2 --immediate=15 lab-ai ask '只回答一个整数，三乘五等于几？' --max-tokens 16 | tee g06.ok
grep -Fq 'PASS ai-ask' g06.ok
lab-ai quota signal
echo PASS g06
)
