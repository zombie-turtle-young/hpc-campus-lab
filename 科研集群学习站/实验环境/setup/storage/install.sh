#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$WSL_DISTRO_NAME" = HPC-Lab || "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]]
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
for tool in xfs_quota mkfs.xfs modprobe mount.nfs rpc.nfsd rpc.mountd exportfs;do command -v "$tool";done
getent passwd hpccatalog >/dev/null || useradd -r -U -d /var/lib/hpc-storage/catalog -s /usr/sbin/nologin hpccatalog
dest=/usr/local/lib/hpc-storage
install -d -m755 "$dest" /var/lib/hpc-storage /var/lib/hpc-storage/catalog
install -d -o hpccatalog -g hpccatalog -m700 /var/lib/hpc-storage/catalog/{brain,signal}
install -d -m700 /var/lib/hpc-storage/backups
install -m755 mount.sh unmount.sh storage.py backup.py "$dest/"
install -m755 catalog.py /usr/local/bin/lab-catalog
for c in lab-storage lab-backup;do install -m755 ../lab-client.py /usr/local/bin/"$c";done
echo STORAGE_INSTALLED
