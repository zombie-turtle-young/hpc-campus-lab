#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
sinfo -N -h -o '%N %T %C' | tee m05.before
squeue -a -o '%.12i %.10u %.10a %.12T %.4C %R'
sacctmgr -nP show assoc where user=trainee format=Account,User | grep -Fx 'training|trainee'
grep -Eq '^c0[12] idle ' m05.before
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
j=$(sbatch --parsable -A training -J watch-me -n1 -c1 -t 1 \
  -o "$PWD/m05-%j.out" --wrap='hostname; id -un; sleep 20')
j=${j%%;*}
[[ "$j" =~ ^[0-9]+$ ]]
echo "$j" | tee m05.id
python3 - "$j" <<'PY' | tee m05.live
import sys,time,subprocess
import json, urllib.parse, urllib.request
def query(expr):
    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})
    with urllib.request.urlopen(u,timeout=5) as f:
        doc=json.load(f)
    assert doc['status']=='success', doc
    return doc['data']['result']
j=sys.argv[1]
for i in range(35):
    q=subprocess.run(['squeue','-h','-j',j,'-o','%i|%u|%a|%T|%C|%R'],capture_output=True,text=True)
    print(q.stdout.strip() or q.stderr.strip(),flush=True)
    rows=query('hpc_job_cpus{job_id="'+j+'",state="RUNNING"}')
    if rows:
        print(rows)
        labels=rows[0]['metric']
        assert labels['user']=='trainee' and labels['account']=='training'
        assert int(float(rows[0]['value'][1]))==1
        print('OBSERVED',j,labels['nodelist'])
        break
    time.sleep(1)
else:
    raise SystemExit('No live sample. Check the queue and target first.')
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
j=$(cat m05.id)
[[ "$j" =~ ^[0-9]+$ ]]
grep -F "OBSERVED $j " m05.live
for i in {1..55}; do
  sacct -X -nP -j "$j" -o JobIDRaw,User,Account,State,AllocCPUS,ElapsedRaw,ExitCode > m05.final
  grep -Fq "$j|trainee|training|COMPLETED|1|" m05.final && break
  sleep 1
done
cat m05.final
awk -F'|' -v id="$j" '$1==id && $4=="COMPLETED" && $5==1 && $6>0 && $7=="0:0" {print "CPU seconds",$5*$6; ok=1} END {exit !ok}' m05.final
cat "m05-$j.out"
grep -Fx trainee "m05-$j.out"
echo PASS m05
)
