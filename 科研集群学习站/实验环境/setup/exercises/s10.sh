#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
date -u +%FT%TZ | tee s10.time
lab-storage status | tee s10.status
grep -F 'PASS storage' s10.status
lab-storage quota brain | tee s10.brain
lab-storage quota signal | tee s10.signal
lab-storage alerts | tee s10.alerts
lab-backup status | tee s10.backup
lab-backup list brain | tee s10.list
cat s07.status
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
lab-as brain01 sha256sum "$p" | cmp - s07.hash
lab-as brain01 stat -c '%u:%g:%a' "$p" | cmp - s07.mode
lab-as brain01 lab-catalog verify "$f" | grep -F 'PASS catalog-verify'
lab-backup verify brain "$v" | grep -F 'PASS backup-verify'
cmp s07.hash s08.hash
cmp s07.mode s08.mode
grep -F "$v" s08.restored
grep -F "$v" s09.restored
grep -F "$f" s09.changed
python3 - <<'PY' | tee s10.summary
import json
from pathlib import Path
def read(n):
    return Path(n).read_text().strip()
print("HPC-Lab 存储交接",read("s10.time"))
print("恢复项目 brain，路径",read("s07.path"))
print("备份版本",read("s07.version"))
print("文件指纹",read("s07.hash"))
print("隔离文件",read("s09.quarantine"))
for code,name in [('s06','HpcStorageQuotaHigh'),('s09','HpcStorageIntegrity')]:
    a,b=json.loads(read(code+'.events'))
    assert (a['status'],b['status'])==('firing','resolved')
    assert a['alertname']==b['alertname']==name
    assert (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])
    print(name,a['fingerprint'],a['received_utc'],'->',b['received_utc'])
print("待核对自动任务、当前告警、隔离副本处置和实际权限")
print("交班人 ______ 接收人 ______ 工单 ______ 下次复查 ______")
PY
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
d=$(mktemp -d "$PWD/storage-log-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
cp s06.events s07.{path,version,hash,mode} s08.{missing,restored,verified} \
   s09.{changed,events,restored,quarantine,verify} \
   s10.{time,status,brain,signal,alerts,backup,list,summary} "$d/"
(cd "$d" && sha256sum s* > SHA256SUMS && sha256sum -c SHA256SUMS)
tar -czf "$d.tar.gz" -C "$d" .
python3 - "$d.tar.gz" <<'PY'
import hashlib,tarfile,sys
with tarfile.open(sys.argv[1],"r:gz") as t:
    rows=t.extractfile("./SHA256SUMS").read().decode().splitlines()
    assert len(rows)==21
    for row in rows:
        digest,name=row.split()
        assert hashlib.sha256(t.extractfile("./"+name).read()).hexdigest()==digest
print("Verified 21 evidence files",sys.argv[1])
PY
echo PASS s10
)
