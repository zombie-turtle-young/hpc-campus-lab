#!/bin/bash
# Standalone WSL lab. Only this root-owned entry point enters the lab namespaces.
set -euo pipefail
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C.UTF-8 TZ=UTC
unset SLURM_CONF SLURM_CONF_SERVER BASH_ENV ENV PYTHONPATH PYTHONHOME CDPATH
base=/var/lib/hpc-lab
self=/usr/local/sbin/hpc-lab
log=/var/log/hpc-lab
test "$(id -u)" = 0 || { echo 'Use the Windows launcher for HPC-Lab.'; exit 1; }
cd /
case "${1:-}" in
  _worker)
    name=$2
    [[ "$name" == c01 || "$name" == c02 ]] || exit 2
    hostname "$name"
    mount --bind "$base/$name" "$base/spool"
    mount --bind "/run/hpc-$name" /run/hpc-node
    exec /usr/sbin/slurmd -D -v
    ;;
  _inside)
    hostname control
    ip link set lo up
    ip address add 10.77.0.1/32 dev lo
    mkdir -p /sys/fs/cgroup/system.slice
    mount --bind /usr/local/lib/hpc-lab/hosts /etc/hosts
    printf '%s\n' "$$" > /run/hpc-lab/keeper
    install -d -m 755 -o munge -g munge /run/munge /var/lib/munge
    install -d -m 700 -o munge -g munge /var/log/munge
    install -d -m 755 /run/hpc-node /run/hpc-c01 /run/hpc-c02
    if ! munge -n 2>/dev/null | unmunge >/dev/null 2>&1; then
        runuser -u munge -- /usr/sbin/munged
    fi
    munge -n | unmunge | grep '^STATUS:'
    pids=()
    cleanup_lab() {
      if (( ${#pids[@]} )); then
        kill -TERM "${pids[@]}" 2>/dev/null || true
        wait "${pids[@]}" || true
      fi
      if [[ -n "${vol:-}" ]]; then source /usr/local/lib/hpc-storage/unmount.sh || true;fi
      local d
      d=$(cat /run/hpc-dbd/slurmdbd.pid 2>/dev/null || true)
      if [[ "$d" =~ ^[0-9]+$ && -e "/proc/$d/exe" ]] && [[ "/proc/$d/exe" -ef /usr/sbin/slurmdbd && "/proc/$d/ns/net" -ef /proc/self/ns/net ]]; then
        kill -TERM "$d" 2>/dev/null || true
      fi
    }
    trap cleanup_lab EXIT
    /usr/local/sbin/hpc-account-init
    source /usr/local/lib/hpc-storage/mount.sh
    if [ -S /run/hpc-lab/catalog.sock ];then unlink /run/hpc-lab/catalog.sock;fi
    /usr/local/bin/lab-catalog _serve >>"$log/storage-catalog.log" 2>&1 &
    pids+=("$!")
    for i in {1..60};do
      if [ -S /run/hpc-lab/catalog.sock ] || ! kill -0 "${pids[0]}" 2>/dev/null;then break;fi
      sleep .1
    done
    /usr/bin/python3 -I -u /usr/local/lib/hpc-storage/storage.py _serve >>"$log/storage.log" 2>&1 &
    pids+=("$!")
    /usr/sbin/slurmctld -D -v >>"$log/ctld-stdout.log" 2>&1 &
    pids+=("$!")
    core=("$!")
    /usr/local/sbin/hpc-broker >>"$log/broker.log" 2>&1 &
    pids+=("$!")
    sleep .5
    for name in c01 c02;do
      unshare --uts --mount --propagation private -- "$self" _worker "$name" >>"$log/$name-stdout.log" 2>&1 &
      pids+=("$!")
    done
    core+=("${pids[@]:3}")
    if [[ -e /etc/hpc-ai/enabled ]];then
      install -d -o hpcai -g hpcai -m755 /run/hpc-ai
      install -d -o hpcllm -g hpcai -m2750 /run/hpc-ai-private
      /usr/bin/python3 -I -u /usr/local/lib/hpc-ai/supervisor.py >>/var/log/hpc-ai/service.log 2>&1 &
      pids+=("$!")
    fi
    /usr/bin/python3 -I -u /usr/local/lib/hpc-monitor/supervisor.py >>"$log/monitor.log" 2>&1 &
    pids+=("$!")
    wait -n "${core[@]}"
    exit 1
    ;;
  pty|shell|check|status|run|stay|batch|start|report|bridge|monitor) ;;
  *) printf '%s\n' 'Use shell, check, status, run, stay or start.'; exit 2;;
esac
install -d -m 755 /run/hpc-lab
exec 9>/run/hpc-lab/lock
flock -w 35 9 || { echo "Lab start lock timed out"; exit 1; }
pid=$(cat /run/hpc-lab/keeper 2>/dev/null || true)
if ! [[ "$pid" =~ ^[1-9][0-9]*$ ]] || ! test -e "/proc/$pid/ns/net" || ! grep -azFxq '_inside' "/proc/$pid/cmdline" || ! grep -azFxq "$self" "/proc/$pid/cmdline"; then
  setsid unshare --net --uts --mount --propagation private -- "$self" _inside </dev/null >>"$log/start.log" 2>&1 9>&- &
  pid=$!
  for i in {1..60};do
    if [ "$(cat /run/hpc-lab/keeper 2>/dev/null || true)" = "$pid" ]; then break;fi
    sleep .1
  done
fi
enter=(nsenter -t "$pid" -m -n -u --)
if [ "$1" = status ]; then
  if [ -f /var/log/hpc-ai/service.log ];then tail -10 /var/log/hpc-ai/service.log;fi
  for f in "$log"/{mountd,storage-catalog,storage}.log;do echo "== $f";tail -8 "$f" || true;done
  for f in "$log"/{start,mariadb,dbd-stdout,broker,ctld-stdout,c01-stdout,c02-stdout,monitor,monitor-prometheus,monitor-alertmanager,monitor-grafana,monitor-exporter}.log;do echo "== $f"; tail -12 "$f" || true; done
  exit 0
fi
for i in {1..140};do
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  if [ -S /run/hpc-lab/teaching.sock ] && timeout 3 "${enter[@]}" sinfo -Nh -o %T 2>/dev/null | grep -Eq '^(idle|allocated|mixed|completing|drained|down)$'; then
    ready=yes
    break
  fi
  sleep .2
done
if [ "${ready:-no}" != yes ]; then
  echo 'LAB_START_ERROR'
  tail -n 12 "$log"/{start,mariadb,dbd-stdout,broker,ctld-stdout}.log 2>/dev/null || true
  exit 1
fi
exec 9>&-
case "$1" in
 start) echo LAB_READY;exit 0;;
 stay) echo LAB_READY; exec /bin/sleep infinity;;
 shell) cmd=(/bin/bash --noprofile --norc -i);;
 pty) cmd=(/usr/bin/python3 -I -u /usr/local/lib/hpc-lab/ptybridge.py);;
 bridge) cmd=(/usr/bin/python3 -I -u /usr/local/lib/hpc-monitor/bridge.py);;
 monitor) cmd=(/usr/local/bin/lab-monitor json);;
 run) cmd=(/bin/bash --noprofile --norc -s);;
 report) cmd=(/usr/local/bin/hpc-export "${2:-}" "${3:-}");;
 batch) cmd=(/usr/local/bin/lab-verify "${2:-all}");;
 check) cmd=(/usr/local/bin/lab-check --run);;
esac
cd /home/trainee
umask 077
exec "${enter[@]}" setpriv --reuid=trainee --regid=trainee --init-groups --no-new-privs env -i -C /home/trainee HOME=/home/trainee SHELL=/bin/bash USER=trainee LOGNAME=trainee PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin TERM=xterm-256color LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC PS1='\u@\h:\w\$ ' "${cmd[@]}"
