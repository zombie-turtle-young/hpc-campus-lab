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
rc=0
lab-monitor inspect > m02.inspect 2>&1 || rc=$?
cat m02.inspect
lab-monitor alerts | tee m02.alerts
printf 'inspection exit=%s\n' "$rc"
test "$rc" -eq 0
grep -F 'PASS inspection' m02.inspect
echo PASS m02
)
