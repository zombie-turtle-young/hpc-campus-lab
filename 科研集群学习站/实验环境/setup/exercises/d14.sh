#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d14"
cd "$HOME/hpc-labs/d14"
cat > measure.py <<'PY'
import csv, os, resource, time
print('job', os.environ['SLURM_JOB_ID'], 'nodes', os.environ['SLURM_JOB_NODELIST'])
with open('metrics.csv', 'w', newline='') as fh:
    w = csv.writer(fh)
    w.writerow(['phase','value','wall_s','cpu_s','peak_KiB'])
    for phase, wait in [('compute',0),('with_wait',0.4)]:
        w0, c0 = time.monotonic(), time.process_time()
        value = sum(i*i for i in range(1,50001))
        if wait:
            time.sleep(wait)
        cpu, wall = time.process_time()-c0, time.monotonic()-w0
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        w.writerow([phase,value,wall,cpu,peak])
PY
python3 -m py_compile measure.py
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d14"
cd "$HOME/hpc-labs/d14"
srun --ntasks=1 --cpus-per-task=1 --time=00:02:00 python3 measure.py </dev/null
cat metrics.csv
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d14"
cd "$HOME/hpc-labs/d14"
python3 - <<'PY'
import csv
with open('metrics.csv', newline='') as fh:
    rows = list(csv.DictReader(fh))
assert [r['phase'] for r in rows] == ['compute', 'with_wait']
assert {int(r['value']) for r in rows} == {50000*50001*100001//6}
for r in rows:
    wall, cpu = float(r['wall_s']), float(r['cpu_s'])
    assert wall > 0 and cpu >= 0 and int(r['peak_KiB']) > 0
    print(r['phase'], 'approx_cpu_pct', round(cpu/wall*100, 1),
          'peak_MiB', round(int(r['peak_KiB'])/1024, 2))
assert float(rows[1]['wall_s']) >= 0.39
hours = []
for cpus, minutes, busy in [(16,30,96),(4,33,99)]:
    hours.append(cpus*minutes/60)
    print('case', cpus, 'CPU_h', hours[-1], 'busy_pct', 100*busy/(cpus*minutes))
assert round(hours[0]-hours[1], 1) == 5.8
PY
printf '%s\n' 'PASS d14'
)
