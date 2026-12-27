#!/bin/bash
# Run after the base Slurm configuration has been installed in the dedicated WSL distro.
set -euo pipefail
export PATH=/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C.UTF-8
case "${WSL_DISTRO_NAME:-}" in
  HPC-Lab|HPC-Lab-ReleaseTest) ;;
  *) echo 'Only for the dedicated HPC-Lab WSL distribution.' >&2; exit 1 ;;
esac
test "$(id -u)" = 0
grep -Fxq 'ClusterName=hpc-lab' /etc/slurm/slurm.conf
test -x /usr/local/sbin/hpc-lab
for tool in python3 gpasswd useradd groupadd setfacl getfacl; do command -v "$tool" >/dev/null; done
cd "$(dirname "$0")"
install -o root -g root -m 0755 hpc-project /usr/local/sbin/hpc-project
/usr/local/sbin/hpc-project _init
/usr/local/sbin/hpc-project verify
