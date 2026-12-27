#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "$WSL_DISTRO_NAME" = HPC-Lab || "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]]
test "$(id -u)" = 0
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
install -d -m755 /usr/local/lib/hpc-ai /var/lib/hpc-ai /etc/hpc-ai /opt/hpc-ai
install -d -m700 /var/log/hpc-ai
for x in hpcai:meter hpcweb:webui hpcllm:ollama;do
  role=${x%:*}
  home=/var/lib/hpc-ai/${x#*:}
  getent passwd "$role" >/dev/null || useradd -r -U -d "$home" -s /usr/sbin/nologin "$role"
  test "$(getent passwd "$role" |cut -d: -f6)" = "$home"
  install -d -m700 -o "$role" -g "$role" "$home"
done
install -m755 supervisor.py transport.py check-slurm web-access.py /usr/local/lib/hpc-ai/
install -m644 web.json /usr/local/lib/hpc-ai/
if [[ "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]]; then
    sed -i 's/18744/28744/g' /usr/local/lib/hpc-ai/{web.json,transport.py}
    # Only change the public URL. Retain both loopback origins and the IPv4 listener.
    sed -i '/"WEBUI_URL"/s/127\.0\.0\.1:28744/localhost:28744/' /usr/local/lib/hpc-ai/web.json
    grep -Fq '"WEBUI_URL": "http://localhost:28744"' /usr/local/lib/hpc-ai/web.json
fi
install -m755 lab-gpu lab-ai-audit /usr/local/bin/
install -m755 meter.py /usr/local/bin/lab-ai
python3 -I - <<'PY'
import os,grp,secrets,json,pathlib
os.umask(0o077)
path=pathlib.Path('/etc/hpc-ai')
for file in ('web.key','meter.key','accounts.json'):
    f=path/file
    if not f.exists():
        if file=='accounts.json':
            d={u:'Lab9!'+secrets.token_urlsafe(16) for u in ['admin','brain01','brain02','signal01','signal02']}
            f.write_text(json.dumps(d)+'\n')
        else:f.write_text(secrets.token_hex(32)+'\n')
    assert f.stat().st_size>=32
    if file=='meter.key':
        os.chown(f,0,grp.getgrnam('hpcai').gr_gid)
        f.chmod(0o640)
    else:f.chmod(0o600)
PY
if [ -x /opt/hpc-ai/web/bin/uvicorn ] && [ -x /opt/hpc-ai/dist/bin/ollama ] && [ -s /opt/hpc-ai/models/manifests/registry.ollama.ai/library/qwen2.5/3b ];then
  install -d -m700 -o hpcllm -g hpcllm /opt/hpc-ai/models/manifests-v2
  touch /opt/hpc-ai/models/manifests-v2/.keep
  install -m644 /dev/null /etc/hpc-ai/enabled
  echo AI_ENABLED
else echo AI_RUNTIME_PENDING;fi
