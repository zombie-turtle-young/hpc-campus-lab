#!/bin/bash
set -e
pwd -P
command -v bash python3 sinfo sbatch srun
id
stat -c '%n uid=%u gid=%g mode=%a %A' "$HOME" /tmp
getfacl -n -e -p "$HOME"
df -PT "$HOME"
df -Pi "$HOME"
date -u '+%FT%TZ'
uptime
free -h
ps -u "$(id -un)" -o pid,ppid,stat,rss,comm --sort=-rss | sed -n '1,8p'
ip -s link show
ssh -G -T -F /dev/null -o CanonicalizeHostname=no -p 2222 trainee@login-a.example.invalid | grep -E '^(hostname|user|port) '
printf '%s\n' 'for x in 1 2; do echo "$x"; done' | bash -n && echo 'syntax OK'
python3 -B -c 'import sys; print(sys.executable); print(sys.version.split()[0]); print(sys.prefix, sys.base_prefix)'
munge -n | unmunge
scontrol ping
scontrol show config | grep -E '^[[:space:]]*(ClusterName|SelectType|TaskPlugin|AccountingStorageType|JobCompType)[[:space:]]*='
sinfo -p lab -o '%P %a %l %D %T %N'
sinfo -N -p lab -o '%N %T %c %m %G'
sinfo -R -p lab
scontrol show partition lab
scontrol show node | grep -E '^[[:space:]]*(NodeName|CPUAlloc|RealMemory|State|CfgTRES|AllocTRES)='
squeue -u "$(id -un)" -p lab -o '%.12i %.18j %.12T %.10M %R'
squeue -u "$(id -un)" -p lab -t PENDING -o '%i %T %l %r'
sbatch --help | grep -E -- '--(parsable|wait|output|error|array|time=)'
srun --help | grep -E -- '--(nodes|ntasks=|ntasks-per-node|cpus-per-task|cpu-bind)'
echo PASS glossary
