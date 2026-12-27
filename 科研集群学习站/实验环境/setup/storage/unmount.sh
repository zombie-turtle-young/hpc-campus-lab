#!/bin/bash
# Private mounts of this lab only. Never affect the default namespace.
[[ ! /proc/self/ns/net -ef /proc/1/ns/net && ! /proc/self/ns/mnt -ef /proc/1/ns/mnt ]] || return 1
if mountpoint -q /shared;then timeout 10 umount /shared || return 1;fi
if mountpoint -q /proc/fs/nfsd;then
  if [[ -s /proc/fs/nfsd/threads || -f /proc/fs/nfsd/threads ]];then rpc.nfsd 0 || true;fi
  exportfs -u 127.0.0.1:/srv/hpc-storage || true
  if [[ -n "${mountd_pid:-}" ]];then kill -TERM "$mountd_pid" 2>/dev/null || true;wait "$mountd_pid" 2>/dev/null || true;fi
  umount /proc/fs/nfsd || true
fi
if mountpoint -q /srv/hpc-storage;then umount /srv/hpc-storage;fi
