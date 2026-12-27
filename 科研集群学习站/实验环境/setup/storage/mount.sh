#!/bin/bash
# Sourced once, only by the isolated HPC-Lab keeper.
set -euo pipefail
test "$(id -u)" = 0
test "$(hostname)" = control
[[ ! /proc/self/ns/net -ef /proc/1/ns/net && ! /proc/self/ns/mnt -ef /proc/1/ns/mnt ]]
vol=/srv/hpc-storage
storage=/var/lib/hpc-storage
image=$storage/volume/data.xfs
install -d -m755 "$storage" "$vol" /shared
install -d -m700 "$storage/volume"
modprobe nfs
modprobe nfsd
if [[ ! -e "$image" ]];then
  if [[ -e "$storage/volume/initialized" ]];then echo 'Existing data volume missing, refusing to recreate';return 1;fi
  tmpvol=$(mktemp "$storage/volume/build-XXXXXXXX")
  truncate -s 768M "$tmpvol"
  mkfs.xfs -q -L HPCLABDATA "$tmpvol"
  mv -n "$tmpvol" "$image"
fi
test -f "$image" && test ! -L "$image"
test "$(blkid -p -s LABEL -o value "$image")" = HPCLABDATA
mount -t xfs -o loop,prjquota,nosuid,nodev,noexec "$image" "$vol"
touch "$storage/volume/initialized"
chmod 755 "$vol"
for spec in 'brain 301 128' 'signal 302 96' 'brain-test 391 12' 'signal-test 392 12';do
  read -r project projid limit <<<"$spec"
  own=lab-${project%-test}
  folder=$vol/$project
  if [[ ! -e "$folder" ]];then install -d -o root -g "$own" -m2750 "$folder";fi
  [[ -d "$folder" && ! -L "$folder" && $(stat -c %u "$folder") == 0 ]]
  if [ ! -e "$storage/volume/seed-$projid" ];then
    xfs_quota -x -c "project -s -p $folder $projid" "$vol"
    xfs_quota -x -c "limit -p bhard=${limit}m $projid" "$vol"
    xfs_quota -x -c 'report -pbnN' "$vol" |awk -v id="#$projid" -v blocks="$((limit*1024))" '$1==id && $4==blocks{ok=1}END{exit !ok}'
    touch "$storage/volume/seed-$projid"
  fi
  if [[ $project == *-test ]];then
    chmod 2770 "$folder"
  else
    for cls in raw derived release;do
      p=$folder/$cls
      if [[ ! -e "$p" ]];then install -d -o root -g "$own" -m2770 "$p";fi
      [[ -d "$p" && ! -L "$p" && $(stat -c %u "$p") == 0 ]]
      setfacl -m 'd:u::rwx,d:g::rwx,d:m::rwx,d:o::---' "$p"
    done
  fi
done
xfs_quota -x -c 'report -pbnN' "$vol"
mount -t nfsd nfsd /proc/fs/nfsd
exportfs -i -o rw,sync,no_subtree_check,root_squash,fsid=0,sec=sys "127.0.0.1:$vol"
rpc.mountd --foreground -N 3 --no-udp >>/var/log/hpc-lab/mountd.log 2>&1 &
mountd_pid=$!
rpc.nfsd --no-udp -N 3 -L 10 -G 10 -H 127.0.0.1 -p 2049 4
kill -0 "$mountd_pid"
mount -t nfs -o vers=4.2,proto=tcp,port=2049,sec=sys,hard,timeo=30,retrans=2,actimeo=0,lookupcache=none,nosuid,nodev,noexec,retry=0 127.0.0.1:/ /shared
findmnt -n -o TARGET,SOURCE,FSTYPE /shared
test "$(findmnt -n -o FSTYPE /shared)" = nfs4
echo STORAGE_MOUNTED
