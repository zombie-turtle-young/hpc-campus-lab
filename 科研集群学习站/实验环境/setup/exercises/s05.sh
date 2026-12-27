#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
lab-as brain01 lab-catalog verify raw/demo.txt | grep -F 'PASS catalog-verify'
lab-as brain01 lab-catalog show raw/demo.txt | tee s05.before
lab-as brain01 sha256sum /shared/brain/raw/demo.txt | tee s05.prehash
date -u +%FT%TZ | tee s05.utc
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
stamp=$(cat s05.utc)
note="内部练习复核 $stamp"
lab-as brain01 lab-catalog update raw/demo.txt --title '合成输入（已复核）' --note "$note" | tee s05.updated
grep -F 'PASS catalog-update' s05.updated
lab-as brain02 lab-catalog show raw/demo.txt | tee s05.after
grep -F "$stamp" s05.after
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
lab-as brain02 lab-catalog history raw/demo.txt | tee s05.history
grep -F "$(cat s05.utc)" s05.history
lab-as brain01 sha256sum /shared/brain/raw/demo.txt | tee s05.posthash
cmp s05.prehash s05.posthash
lab-as brain02 lab-catalog verify raw/demo.txt | grep -F 'PASS catalog-verify'
echo PASS s05
)
