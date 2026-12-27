#!/bin/bash
set -e
(
set -eu
old=$(sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs)
echo "$old"
test "$old" = 'signal|signal02|'
test -z "$(squeue -h -u signal02)"
echo BASELINE_OK
)
(
set -eu
export LC_ALL=C.UTF-8
test "$(sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs)" = 'signal|signal02|'
test -z "$(squeue -h -u signal02)"
trap 'lab-admin submit signal02 resume' EXIT
lab-admin submit signal02 pause
sleep 2
if output=$(lab-as signal02 sbatch -A signal -n1 -c1 -t 1 --wrap='hostname' 2>&1); then
  echo "Unexpected acceptance: $output"
  exit 1
fi
printf '%s\n' "$output" | grep AssocMaxSubmitJobLimit
)
(
set -eu
test "$(sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs)" = 'signal|signal02|'
job=$(lab-as signal02 sbatch --parsable --wait -n1 -c1 -t 1 -A signal -J return02 --wrap='hostname; sleep 3')
echo "$job"
for i in {1..12}; do
  row=$(sacct -nXP -j "$job" -o JobIDRaw,User,Account,State,ExitCode)
  test "$row" = "$job|signal02|signal|COMPLETED|0:0" && break
  sleep 1
done
echo "$row"
test "$row" = "$job|signal02|signal|COMPLETED|0:0"
lab-admin history | tail -4
echo PASS a11
)
