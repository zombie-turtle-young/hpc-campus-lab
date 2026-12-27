#!/bin/bash
# Run only during the dedicated Ubuntu Base 24.04 amd64 import.
set -euo pipefail
test "$(id -u)" = 0
[[ "$WSL_DISTRO_NAME" = HPC-Lab || "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]]
test "$(dpkg --print-architecture)" = amd64
source /etc/os-release
test "$ID" = ubuntu && test "$VERSION_CODENAME" = noble || exit 1
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export DEBIAN_FRONTEND=noninteractive TZ=UTC

# Services are started later in isolated lab namespaces, never by package hooks.
if [[ ! -e /usr/sbin/policy-rc.d ]]; then
    printf '#!/bin/sh\nexit 101\n' >/usr/sbin/policy-rc.d
    chmod 755 /usr/sbin/policy-rc.d
fi
key=/usr/share/keyrings/ubuntu-archive-keyring.gpg
test -s "$key"
sources=/etc/apt/hpc.list
opts=(-o Acquire::Languages=none -o Acquire::Retries=3 -o Acquire::http::Timeout=60
      -o Acquire::https::Timeout=60 -o APT::Update::Error-Mode=any
      -o Dir::Etc::sourcelist="$sources" -o Dir::Etc::sourceparts=-)
# Ubuntu Base can lack a CA bundle. Bootstrap only the CA package via signed APT.
if [[ ! -s /etc/ssl/certs/ca-certificates.crt ]]; then
    printf 'deb [signed-by=%s] http://archive.ubuntu.com/ubuntu noble main\n' "$key" >"$sources"
    apt-get "${opts[@]}" update
    apt-get "${opts[@]}" --no-install-recommends install -y ca-certificates
fi
cat >"$sources" <<LIST
deb [signed-by=$key] https://archive.ubuntu.com/ubuntu noble main universe
deb [signed-by=$key] https://archive.ubuntu.com/ubuntu noble-updates main universe
deb [signed-by=$key] https://security.ubuntu.com/ubuntu noble-security main universe
LIST
packages=(
    slurmctld slurmd slurm-client munge mariadb-server mariadb-client slurmdbd slurm-wlm-mysql-plugin
    python3 openssh-client acl iproute2 procps ca-certificates hostname less nano file tzdata
    util-linux mount passwd coreutils findutils gzip tar
    nftables xfsprogs kmod rpcbind nfs-common nfs-kernel-server
    # Install the AI bootstrap prerequisites from the same signed sources.
    zstd libgomp1 libsndfile1 libmagic1t64
)
apt-get "${opts[@]}" update
apt-get "${opts[@]}" --no-install-recommends install -y "${packages[@]}"
apt-get "${opts[@]}" check
for cmd in slurmd slurmctld sbatch sacctmgr slurmdbd mariadbd mariadb-admin mariadb-install-db \
    munged setpriv unshare nsenter findmnt setfacl ssh nft modprobe xfs_quota mkfs.xfs \
    rpc.nfsd rpc.mountd exportfs mount.nfs; do
    command -v "$cmd" >/dev/null || { echo "Missing executable $cmd" >&2; exit 1; }
done
python3 -I -c 'import os, sqlite3, ssl, sys; assert sys.version_info >= (3,12) and hasattr(os, "setns")'
dpkg-query -W -f='${Package}\t${Version}\n' "${packages[@]}" >/root/hpc-installed-packages.tsv
echo HPC_PACKAGES_READY
