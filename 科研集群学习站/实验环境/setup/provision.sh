#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive
test "$(id -u)" = 0
if [ "${WSL_DISTRO_NAME:-}" != "HPC-Lab" ] && [ "${WSL_DISTRO_NAME:-}" != "HPC-Lab-ReleaseTest" ]; then echo 'Only for the dedicated lab distro';exit 1; fi
for tool in slurmd slurmctld slurmdbd mariadbd mariadb munge python3 ip ssh setfacl; do command -v "$tool"; done
if ! id trainee >/dev/null 2>&1; then useradd --create-home --shell /bin/bash trainee; fi
install -d -m 750 -o trainee -g trainee /home/trainee/hpc-labs
install -d -m 755 /usr/local/lib/hpc-lab /var/lib/hpc-lab /etc/slurm
install -d -m 755 -o slurm -g slurm /var/lib/hpc-lab/controller /var/log/hpc-lab
install -d -m 750 -o slurm -g slurm /var/lib/hpc-lab/ledger-controller
install -d -m 755 /etc/hpc-lab
if [ "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]; then
  install -m 644 /dev/null /etc/hpc-lab/isolated
fi
install -m 600 -o slurm -g slurm slurmdbd.conf /etc/slurm/slurmdbd.conf
if [ ! -f /etc/hpc-lab/rates.json ];then install -m 644 rates.json /etc/hpc-lab/rates.json;fi
install -m 755 account-init.sh /usr/local/sbin/hpc-account-init
install -m 755 lab-broker.py /usr/local/sbin/hpc-broker
for client in lab-admin lab-as;do install -m 755 lab-client.py /usr/local/bin/"$client";done
install -m 755 hpc-bill /usr/local/bin/hpc-bill
install -m 755 hpc-export /usr/local/bin/hpc-export
for n in c01 c02 spool; do install -d -m 755 /var/lib/hpc-lab/"$n";done
install -m 644 slurm.conf /etc/slurm/slurm.conf
# Register WSL GPU 0 on one logical node only. Allocations do not imply process isolation.
if [[ -c /dev/dxg ]] && /usr/lib/wsl/lib/nvidia-smi -i 0 --query-gpu=name --format=csv,noheader >/dev/null 2>&1;then
  sed -i '/^NodeName=c01 /s/$/ Gres=gpu:1/; /^Licenses=/a GresTypes=gpu\nAccountingStorageTRES=gres/gpu' /etc/slurm/slurm.conf
  ln -sfn /usr/lib/wsl/lib/nvidia-smi /usr/local/bin/nvidia-smi
  printf '%s\n' 'NodeName=c01 Name=gpu File=/dev/dxg Count=1' >/etc/slurm/gres.conf
fi
printf 'CgroupPlugin=cgroup/v2\nIgnoreSystemd=yes\n' >/etc/slurm/cgroup.conf
install -m 755 cluster.sh /usr/local/sbin/hpc-lab
install -m 644 ptybridge.py /usr/local/lib/hpc-lab/ptybridge.py
install -m 755 health.sh /usr/local/bin/lab-check
install -m 755 validate.sh /usr/local/bin/lab-verify
install -d -m 755 /usr/local/lib/hpc-lab/exercises
install -m 644 exercises/*.sh /usr/local/lib/hpc-lab/exercises/
install -d -m 700 -o munge -g munge /etc/munge
if [ ! -s /etc/munge/munge.key ];then
 (umask 077; head -c 1024 /dev/urandom > /etc/munge/munge.key)
fi
chown munge:munge /etc/munge/munge.key
chmod 400 /etc/munge/munge.key
printf '127.0.0.1 localhost control c01 c02\n::1 localhost ip6-localhost\n' > /usr/local/lib/hpc-lab/hosts
cat >/etc/wsl.conf <<'WSL'
[automount]
enabled=false
mountFsTab=false
[interop]
enabled=false
appendWindowsPath=false
[user]
default=trainee
WSL
slurmd -V
bash ./project-init.sh
bash ./monitor/install.sh
bash ./storage/install.sh
bash ./ai/install.sh
echo HPC_PROVISIONED
