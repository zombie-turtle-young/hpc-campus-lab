#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
findmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'
f=$(cat s07.path)
v=$(cat s07.version)
[[ "$f" =~ ^raw/recover-[a-f0-9]{32}\.txt$ ]]
[[ "$v" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]
p="/shared/brain/$f"
lab-as brain01 sha256sum "$p" | cmp - s07.hash
lab-as brain01 stat -c '%u:%g:%a' "$p" | cmp - s07.mode
lab-as brain01 lab-catalog verify "$f" | grep -F 'PASS catalog-verify'
lab-backup verify brain "$v" | grep -F 'PASS backup-verify'
copy="raw/check-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt"
lab-backup restore brain "$v" "$f" "$copy" | tee s08.staged
grep -F 'PASS backup-restore' s08.staged
lab-as brain01 cmp "$p" "/shared/brain/$copy"
echo "$copy" | tee s08.copy
lab-as brain02 sha256sum "/shared/brain/$copy"
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
test "$(id -un)" = trainee
test "$(hostname)" = control
scontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'
findmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'
f=$(cat s07.path)
v=$(cat s07.version)
[[ "$f" =~ ^raw/recover-[a-f0-9]{32}\.txt$ ]]
[[ "$v" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]
p="/shared/brain/$f"
lab-as brain01 sha256sum "$p" | cmp - s07.hash
lab-as brain01 stat -c '%u:%g:%a' "$p" | cmp - s07.mode
lab-as brain01 lab-catalog verify "$f" | grep -F 'PASS catalog-verify'
lab-backup verify brain "$v" | grep -F 'PASS backup-verify'
copy=$(cat s08.copy)
[[ "$copy" =~ ^raw/check-[a-f0-9]{32}\.txt$ ]]
lab-as brain01 cmp "$p" "/shared/brain/$copy"
lab-as brain01 python3 -c '
import os,stat,re,sys
f=sys.argv[1]
assert re.fullmatch(r"raw/recover-[a-f0-9]{32}\.txt",f)
d=os.open("/shared/brain/raw",os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
name=f.split("/")[1]
fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
s=os.fstat(fd)
assert stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid()
assert os.read(fd,1024)==("HPC-Lab restore exercise "+f+"\n").encode()
assert os.path.samestat(s,os.stat(name,dir_fd=d,follow_symlinks=False))
os.close(fd)
os.unlink(name,dir_fd=d)
print("REMOVED TRAINING SAMPLE",f)
' "$f"
trap 'lab-backup restore brain "$v" "$f"' EXIT
rc=0
lab-as brain01 lab-catalog verify "$f" > s08.missing 2>&1 || rc=$?
cat s08.missing
test "$rc" -ne 0
grep -F MISSING s08.missing
lab-backup restore brain "$v" "$f" | tee s08.restored
trap - EXIT
grep -F 'PASS backup-restore' s08.restored
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
f=$(cat s07.path)
v=$(cat s07.version)
[[ "$f" =~ ^raw/recover-[a-f0-9]{32}\.txt$ ]]
[[ "$v" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]
p="/shared/brain/$f"
lab-as brain01 stat -c '%u:%g:%a' "$p" | tee s08.mode
cmp s07.mode s08.mode
lab-as brain02 sha256sum "$p" | tee s08.hash
cmp s07.hash s08.hash
lab-as brain02 lab-catalog verify "$f" | tee s08.verified
grep -F 'PASS catalog-verify' s08.verified
grep -F MISSING s08.missing
grep -F 'PASS backup-restore' s08.restored
echo PASS s08
)
