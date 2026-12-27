#!/bin/bash
# Run as HPC-Lab administrator outside the laboratory network namespace.
set -euo pipefail
test "$WSL_DISTRO_NAME" = HPC-Lab
test "$(id -u)" = 0
install -d -m755 /opt/hpc-ai
cd /opt/hpc-ai
export DEBIAN_FRONTEND=noninteractive
if ! command -v zstd >/dev/null || ! dpkg -s libgomp1 libsndfile1 libmagic1t64 >/dev/null 2>&1;then
 apt-get update
 apt-get install -y --no-install-recommends zstd libgomp1 libsndfile1 libmagic1
fi
if [ ! -x ./uv ];then
 python3 -I - <<'PY'
import json,urllib.request as r,pathlib,io,zipfile,hashlib
data=json.load(r.urlopen('https://pypi.org/pypi/uv/json',timeout=60))
url=next(x for x in data['urls'] if 'manylinux' in x['filename'] and 'x86_64' in x['filename'])
wheel=r.urlopen(url['url'],timeout=300).read()
if hashlib.sha256(wheel).hexdigest()!=url['digests']['sha256']:raise ValueError('uv package verification failed')
z=zipfile.ZipFile(io.BytesIO(wheel))
f=pathlib.Path('uv')
f.write_bytes(z.read(next(n for n in z.namelist() if n.endswith('/uv'))))
f.chmod(0o755)
PY
fi
if [ ! -x ./web/bin/python ];then ./uv venv --python /usr/bin/python3 /opt/hpc-ai/web;fi
export UV_SYSTEM_CERTS=true UV_HTTP_TIMEOUT=300 UV_HTTP_RETRIES=5 UV_CONCURRENT_DOWNLOADS=6 UV_CACHE_DIR=/opt/hpc-ai/uv-cache
./uv pip install --python /opt/hpc-ai/web/bin/python --only-binary :all: --torch-backend cpu 'open-webui==0.14.3' > /opt/hpc-ai/web-install-retry.log 2>&1 || { tail -n 24 web-install-retry.log; exit 2; }
./web/bin/python -I -c 'import importlib.metadata as m;print("Open WebUI",m.version("open-webui"))'
./uv pip check --python /opt/hpc-ai/web/bin/python
