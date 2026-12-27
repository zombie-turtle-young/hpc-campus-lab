#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export LC_ALL=C
mkdir -p "$HOME/hpc-labs/d05"
cd "$HOME/hpc-labs/d05"
df -PT . | tee filesystem.txt
df -Pi . | tee inodes.txt
stat -f -c 'type=%T block_bytes=%S available_blocks=%a' .
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d05"
python3 - <<'PY' | tee allocation.txt
import os
with open('demo.sparse', 'wb') as f:
    n = 8 * 1024**2
    f.truncate(n)
    def show(label):
        f.flush()
        s = os.fstat(f.fileno())
        print(label, s.st_size, s.st_blocks * 512)
    show('before')
    f.write(b'A')
    f.seek(n - 1)
    f.write(b'Z')
    show('after')
PY
du -B1 demo.sparse
du --apparent-size -B1 demo.sparse
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d05"
python3 - <<'PY' | tee budget.txt
for spare in (1, 0):
    size = (8 - spare - 2) * 12 * 10**12
    print('spare', spare, 'TB', size // 10**12, 'TiB', round(size / 2**40, 2))
print('VG_free', 54.5 - 50)
print('FS_free', 50 - 30)
print('group_free', 5 - 5)
PY
)
(
set -euo pipefail
umask 077
export LC_ALL=C
cd "$HOME/hpc-labs/d05"
test "$(stat -c '%s' demo.sparse)" -eq 8388608
test "$(head -c 1 demo.sparse)" = A
test "$(tail -c 1 demo.sparse)" = Z
grep -qx 'spare 1 TB 60 TiB 54.57' budget.txt
grep -qx 'spare 0 TB 72 TiB 65.48' budget.txt
grep -qx 'VG_free 4.5' budget.txt
grep -qx 'FS_free 20' budget.txt
grep -qx 'group_free 0' budget.txt
echo 'PASS d05'
)
