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
lab-as brain01 lab-catalog verify | tee s09.baseline
grep -F 'PASS catalog-verify' s09.baseline
lab-storage alerts
python3 - <<'PY'
from pathlib import Path
from urllib.request import urlopen
with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
    Path('s09.prior').write_bytes(r.read())
PY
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
test -s s09.prior
q="raw/quarantine-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt"
echo "$q" > s09.quarantine
sample_action() {
  lab-as brain01 python3 -c '
import os,sys,stat,re
op,f,q=sys.argv[1:]
assert re.fullmatch(r"raw/recover-[a-f0-9]{32}\.txt",f)
assert re.fullmatch(r"raw/quarantine-[a-f0-9]{32}\.txt",q)
d=os.open("/shared/brain/raw",os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
n=f.split("/")[1]
to=q.split("/")[1]
base=("HPC-Lab restore exercise "+f+"\n").encode()
bad=b"training-only alteration\n"
fd=os.open(n,os.O_RDWR|os.O_APPEND|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
s=os.fstat(fd)
assert stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid()
assert os.path.samestat(s,os.stat(n,dir_fd=d,follow_symlinks=False))
if op=="change":
    assert os.read(fd,1024)==base
    assert os.write(fd,bad)==len(bad)
    os.fsync(fd)
else:
    assert op=="isolate" and os.read(fd,1024)==base+bad
    assert to not in os.listdir(d)
    os.close(fd)
    os.rename(n,to,src_dir_fd=d,dst_dir_fd=d)
' "$1" "$f" "$q"
}
recover_sample() {
  sample_action isolate && lab-backup restore brain "$v" "$f"
}
sample_action change
trap 'recover_sample' EXIT
rc=0
lab-as brain01 lab-catalog verify "$f" > s09.changed 2>&1 || rc=$?
cat s09.changed
test "$rc" -ne 0
grep -F CHANGED s09.changed
lab-storage wait brain firing | tee s09.firing
grep -F 'PASS firing' s09.firing
lab-storage alerts | tee s09.alerts
recover_sample | tee s09.restored
trap - EXIT
grep -F 'PASS backup-restore' s09.restored
lab-storage wait brain resolved | tee s09.resolved
grep -F 'PASS resolved' s09.resolved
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
lab-as brain01 lab-catalog verify | tee s09.verify
grep -F 'PASS catalog-verify' s09.verify
grep -F CHANGED s09.changed
lab-monitor history | tee s09.history
python3 - <<'PY'
import json,time
from pathlib import Path
from urllib.request import urlopen
old=json.loads(Path('s09.prior').read_text())
for i in range(15):
    with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:
        events=json.load(r)
    now=[e for e in events if e not in old and e['alertname']=='HpcStorageIntegrity'
         and (e.get('project')=='brain' or 'brain' in e['summary'])]
    pairs=[(a,b) for i,a in enumerate(now) for b in now[i+1:]
           if a['status']=='firing' and b['status']=='resolved'
           and (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])]
    if pairs:
        break
    time.sleep(1)
assert pairs, 'No matching notifications this round'
Path('s09.events').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))
for e in pairs[-1]:
    print(e['received_utc'],e['alertname'],e['status'],e['summary'])
PY
echo PASS s09
)
