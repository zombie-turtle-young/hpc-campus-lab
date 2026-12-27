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
lab-as brain01 lab-catalog sample | tee s04.sample
for f in raw/demo.txt derived/demo-summary.txt release/demo-report.txt; do
  lab-as brain01 stat -c '%n %s bytes %a %U:%G' "/shared/brain/$f"
done
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
lab-as brain01 lab-catalog add raw/demo.txt --title '合成原始输入' --note '本机教学样本，不含受试者信息' | tee s04.raw
lab-as brain01 lab-catalog add derived/demo-summary.txt --title '练习汇总' --note '关联 raw/demo.txt，示范处理结果' | tee s04.derived
lab-as brain01 lab-catalog add release/demo-report.txt --title '练习报告' --note '关联 derived/demo-summary.txt，仅供组内复核' | tee s04.release
for t in raw derived release; do
  grep -F 'PASS catalog-add' "s04.$t"
done
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/storage-labs"
cd "$HOME/hpc-labs/storage-labs"
lab-as brain02 lab-catalog list | tee s04.list
lab-as brain02 lab-catalog show raw/demo.txt | tee s04.record
for f in raw/demo.txt derived/demo-summary.txt release/demo-report.txt; do
  grep -F "$f" s04.list
  lab-as brain01 lab-catalog verify "$f" | grep -F 'PASS catalog-verify'
done
echo PASS s04
)
