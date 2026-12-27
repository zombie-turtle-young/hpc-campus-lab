#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
date -u +%FT%TZ | tee m02.time
scontrol ping | tee m02.control
sinfo -N -h -o '%N|%T|%C|%E' | tee m02.nodes
squeue -a -o '%.10i %.10a %.10u %.12T %.5C %R' | tee m02.queue
grep -qw UP m02.control
grep -q '^c01|' m02.nodes
grep -q '^c02|' m02.nodes
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
{
  date -u +%FT%TZ
  df -hP "$HOME" /srv/projects
  df -iP "$HOME" /srv/projects
  grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo
  cat /proc/loadavg
} | tee m02.host
lab-admin status | tee m02.accounting
grep -F 'PASS accounting-services' m02.accounting
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/monitor-labs"
cd "$HOME/hpc-labs/monitor-labs"
for attempt in {1..8}; do
  if timeout -k 2s 10s lab-monitor inspect > m02.inspect 2>&1 && grep -Fxq 'PASS inspection' m02.inspect; then
    break
  fi
  cat m02.inspect >&2
  if (( attempt == 8 )); then
    echo '复检仍有异常，请核查采集目标、最近自动备份和活跃告警。' >&2
    lab-monitor alerts >&2 || true
    exit 1
  fi
  printf '巡检第 %s 次未通过，4 秒后复查。\n' "$attempt" >&2
  sleep 4
done
cat m02.inspect
lab-monitor alerts | tee m02.alerts
echo PASS m02
)
