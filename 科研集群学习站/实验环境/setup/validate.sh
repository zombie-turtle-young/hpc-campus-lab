#!/bin/bash
set -eu
test "$(id -un)" = trainee
cd /usr/local/lib/hpc-lab/exercises
case "${1:-all}" in
  all) files=(d[0-3][0-9].sh);;
  extra) files=(intro.sh fix0[1-4].sh);;
  g0[1-9]|g10|s0[1-9]|s10|m0[1-9]|a0[1-9]|a10|a11|d[0-3][0-9]|fix0[1-4]|intro|glossary) files=("$1.sh");;
  *) echo 'lab-verify d01 ... d30 | a01 ... a11 | m01 ... m09 | s01 ... s10 | g01 ... g10 | all | extra | intro | fix01 ... fix04'; exit 2;;
esac
fail=0
mkdir -p "$HOME/hpc-labs/reports"
for f in "${files[@]}";do
  n=${f%.sh}
  case "$n" in
    g05|g06) limit=480;;  # 2 分钟拒绝演示、5 分钟推理，另留调度和对账时间。
    g0[1-9]|g10) limit=390;;
    *) limit=180;;
  esac
  log="$HOME/hpc-labs/reports/$n.log"
  printf 'Checking %s ... ' "$n"
  if (cd "$HOME"; timeout "$limit" bash -e "/usr/local/lib/hpc-lab/exercises/$f" </dev/null) >"$log" 2>&1 && grep -Fxq "PASS $n" "$log";then
     echo "PASS $n"
  else
     echo "FAIL $n";tail -18 "$log";fail=1
  fi
done
exit "$fail"
