#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d29"
cd "$HOME/hpc-labs/d29"
mkdir -p E1 E2
printf '42\n' > E1/parameter.txt
printf 'E2\n' > c01.active
printf 'E1\n' > c02.active
printf 'E1\n' > c03.active
cat > check.sh <<'SH'
#!/bin/bash
set -eu
version=$(cat "$1.active")
file="$version/parameter.txt"
if ! test -r "$file"; then
  echo "$1 $version FAIL missing_parameter"
  exit 42
fi
value=$(cat "$file")
test "$value" = 42
echo "$1 $version OK $value"
SH
bash check.sh c02
bash check.sh c03
)
(
set -eu
cd "$HOME/hpc-labs/d29"
: > incident.log
failures=0
for t in 09:12 09:15; do
  if result=$(bash check.sh c01); then
    failures=0
  else
    rc=$?
    test "$rc" -eq 42
    failures=$((failures+1))
  fi
  printf '%s %s\n' "$t" "$result" >> incident.log
  if test "$failures" -eq 2; then
    printf '%s PAUSE\n' "$t" >> incident.log
    break
  fi
done
cat incident.log
grep -Fxq '09:15 PAUSE' incident.log
printf '09:16 c01 failed twice, c02/c03 OK. Paused. Cause pending. Next update 09:30.\n' > notice.txt
cat notice.txt
)
(
set -eu
cd "$HOME/hpc-labs/d29"
grep -Fxq '09:15 PAUSE' incident.log
printf 'E1\n' > c01.active
for n in c01 c02 c03; do
  bash check.sh "$n"
done > recovery.log
cat recovery.log
test "$(grep -c ' E1 OK 42$' recovery.log)" -eq 3
sha256sum incident.log notice.txt recovery.log > evidence.sha256
sha256sum -c evidence.sha256
echo "PASS d29"
)
