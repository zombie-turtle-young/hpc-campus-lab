#!/bin/bash
set -e
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
scontrol ping
sinfo -N -o '%N %P %c %T'
squeue -o '%i %u %a %t %C %R'
sacctmgr -nP show assoc format=Account,User | tee a04.accounts
for a in brain signal; do
  for i in 01 02; do grep -Fxq "$a|$a$i" a04.accounts; done
done
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
stamp=$(date -u '+%Y%m%dT%H%M%S')-$$
log="a04-$stamp.tsv"
for u in brain01 brain02 signal01 signal02; do
  a=${u%??}
  ref=$(lab-as "$u" sbatch --parsable --wait -J "acct-$u" \
    -A "$a" -n1 -c1 -t 00:01:00 -o 'slurm-%j.out' \
    --wrap='echo "$SLURM_JOB_ID $(id -un) $(hostname)"; sleep 6')
  jid=${ref%%;*}
  [[ "$jid" =~ ^[0-9]+$ ]]
  printf '%s\t%s\t%s\n' "$u" "$a" "$jid" | tee -a "$log"
done
cp "$log" a04.tsv
)
(
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C.UTF-8
mkdir -p "$HOME/hpc-labs/ledger"
cd "$HOME/hpc-labs/ledger"
test "$(wc -l < a04.tsv)" -eq 4
test "$(cut -f3 a04.tsv | sort -u | wc -l)" -eq 4
: > a04.receipts
while read -r u a jid; do
  row=$(lab-as "$u" cat "slurm-$jid.out" </dev/null)
  echo "$row" | tee -a a04.receipts
  read -r j who host <<<"$row"
  [[ "$j" = "$jid" && "$who" = "$u" && "$host" =~ ^c0[12]$ ]]
done < a04.tsv
test "$(wc -l < a04.receipts)" -eq 4
echo 'PASS a04'
)
