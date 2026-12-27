#!/bin/bash
set -eu
printf 'user=%s host=%s workdir=%s\n' "$(id -un)" "$(hostname)" "$PWD"
scontrol ping
sinfo -N -o '%N %P %c %m %T'
squeue -u "$(id -un)"
test "$(id -un)" = trainee
test "$(sinfo -Nh -o '%N' | sort -u | wc -l)" -eq 2
munge -n | unmunge | grep '^STATUS:'
if [ "${1:-}" = '--run' ]; then
  lab-admin status
  out=$(srun -N2 -n2 --ntasks-per-node=1 --immediate=15 --time=00:01:00 bash -c 'echo "$SLURM_JOB_ID $(hostname) $(id -un)"' </dev/null)
  printf '%s\n' "$out"
  grep -q ' c01 trainee$' <<<"$out";grep -q ' c02 trainee$' <<<"$out"
  echo TWO_NODES_PASS
  for n in {1..20}; do
    if lab-monitor status >/dev/null 2>&1; then break; fi
    sleep 1
  done
  lab-monitor status
  lab-storage status
fi
echo LAB_OK
