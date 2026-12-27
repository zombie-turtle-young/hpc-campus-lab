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
f="derived/team-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt"
lab-as brain01 bash -c '
set -euo pipefail
set -C
umask 007
p="/shared/brain/$1"
printf "%s\n" "training brain01" > "$p"
chmod 660 "$p"
stat -c "%a %U %G %n" "$p"
' probe "$f" | tee s02.created
echo "$f" | tee s02.path
grep -F '660 brain01 lab-brain' s02.created
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
f=$(cat s02.path)
[[ "$f" =~ ^derived/team-[a-f0-9]{32}\.txt$ ]]
lab-as brain02 id
lab-as brain02 bash -c '
set -eu
p="/shared/brain/$1"
grep -Fx "training brain01" "$p"
if ! grep -Fxq "review brain02" "$p"; then
  printf "%s\n" "review brain02" >> "$p"
fi
' probe "$f"
lab-as brain01 cat "/shared/brain/$f" | tee s02.shared
grep -Fx 'review brain02' s02.shared
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
f=$(cat s02.path)
[[ "$f" =~ ^derived/team-[a-f0-9]{32}\.txt$ ]]
lab-as signal01 id
lab-as signal01 python3 -c '
import os, sys
for mode,name in [(os.O_RDONLY,"read"),(os.O_WRONLY,"write")]:
    try:
        fd=os.open(sys.argv[1],mode)
    except PermissionError:
        print("DENY",name)
    else:
        os.close(fd)
        raise SystemExit("Unexpected cross-project access")
' "/shared/brain/$f" | tee s02.denied
grep -Fx 'DENY read' s02.denied
grep -Fx 'DENY write' s02.denied
lab-as brain01 cat "/shared/brain/$f" | cmp - s02.shared
echo PASS s02
)
