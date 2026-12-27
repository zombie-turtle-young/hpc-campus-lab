#!/bin/bash
# Run as HPC-Lab administrator outside the laboratory network namespace.
set -euo pipefail
[[ "$WSL_DISTRO_NAME" = HPC-Lab || "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]]
test "$(id -u)" = 0
install -d -m755 /opt/hpc-ai
cd /opt/hpc-ai
export DEBIAN_FRONTEND=noninteractive
if ! command -v zstd >/dev/null || ! dpkg -s libgomp1 libsndfile1 libmagic1t64 >/dev/null 2>&1;then
 apt-get update
 apt-get install -y --no-install-recommends zstd libgomp1 libsndfile1 libmagic1t64
fi
# Versioned binary so upgrades never execute an older, unverified ./uv.
# Pin the wheel and its sole Linux CLI independently. Do not reuse another
# distribution's cache, Python installation or WebUI database.
exec 9>/opt/hpc-ai/.web-install.lock
flock -n 9 || { echo 'Open WebUI installation already in progress' >&2; exit 1; }
python3 -I - <<'PY'
import hashlib,io,os,stat,tempfile,urllib.request,zipfile
from pathlib import Path

URL=('https://files.pythonhosted.org/packages/82/2e/71128f4d8235d7d82560f0c9ab305f26880a2122e4402f464dff7aae14f1/'
     'uv-0.14.0-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl')
MEMBER='uv-0.14.0.data/scripts/uv'
WHEEL_BYTES=17846710
BINARY_BYTES=38861440
WHEEL_SHA='db600d1278ae358b79cad74f956e1e147a9d234303dbf67c2749bb9f0446bb66'
BINARY_SHA='e930174cfb1365088be3adfe0c11fc34bf7416696210a38d696fc028c9b0d001'

def verify_binary(path):
    st=path.lstat()
    if (not stat.S_ISREG(st.st_mode) or st.st_uid!=os.geteuid() or st.st_nlink!=1 or
            stat.S_IMODE(st.st_mode)!=0o755 or st.st_size!=BINARY_BYTES):
        raise ValueError('Unexpected uv binary mode, size or ownership')
    with path.open('rb') as src:
        if hashlib.file_digest(src,'sha256').hexdigest()!=BINARY_SHA:
            raise ValueError('Unexpected uv executable digest')

def unpack(raw):
    if len(raw)!=WHEEL_BYTES or hashlib.sha256(raw).hexdigest()!=WHEEL_SHA:
        raise ValueError('Unexpected uv wheel size or digest')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries=[entry for entry in archive.infolist() if entry.filename==MEMBER]
        if len(entries)!=1 or entries[0].file_size!=BINARY_BYTES:
            raise ValueError('Unexpected uv wheel entry')
        binary=archive.read(entries[0])
    if hashlib.sha256(binary).hexdigest()!=BINARY_SHA:
        raise ValueError('Unexpected uv executable digest')
    return binary

def install(target):
    if os.path.lexists(target):
        verify_binary(target)
        return
    # The PyPI file URL is content-addressed. Reject unexpected redirects.
    class Direct(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args):return None
    with urllib.request.build_opener(Direct).open(URL,timeout=300) as reply:
        binary=unpack(reply.read(WHEEL_BYTES+1))
    fd,temp=tempfile.mkstemp(dir=target.parent,prefix='.uv-build-')
    try:
        with os.fdopen(fd,'wb') as out:
            out.write(binary)
            out.flush()
            os.fchmod(out.fileno(),0o755)
            os.fsync(out.fileno())
        verify_binary(Path(temp))
        if os.path.lexists(target):
            raise RuntimeError('uv target changed while preparing')
        os.replace(temp,target)
        verify_binary(target)
    finally:
        Path(temp).unlink(missing_ok=True)

if __name__=='__main__':install(Path('uv-0.14.0'))
PY
uv=/opt/hpc-ai/uv-0.14.0
"$uv" --version
test ! -L ./web && test ! -L ./uv-cache || { echo 'Refusing linked AI paths' >&2; exit 1; }
if [ ! -x ./web/bin/python ];then
 "$uv" venv --allow-existing --python /usr/bin/python3 /opt/hpc-ai/web
fi
./web/bin/python -I -c 'import sys; assert sys.prefix == "/opt/hpc-ai/web" and sys.version_info[:2] == (3,12)'
export UV_SYSTEM_CERTS=true UV_HTTP_TIMEOUT=300 UV_HTTP_RETRIES=5 UV_CONCURRENT_DOWNLOADS=6 UV_CACHE_DIR=/opt/hpc-ai/uv-cache
# Large wheels take time. Stream package names and sizes to the installer.
# Keep diagnostic URLs and any proxy details in a root-only guest log.
log=/opt/hpc-ai/web-install-retry.log
test ! -L "$log"
(umask 077; : >"$log")
chmod 600 "$log"
echo '正在解析 Open WebUI 依赖，大文件下载期间请保留本窗口。'
if ! "$uv" pip install --python /opt/hpc-ai/web/bin/python --only-binary :all: --torch-backend cpu 'open-webui==0.14.3' 2>&1 |
    tee "$log" | awk '
    /^(Resolved|Prepared|Installed|Audited) [0-9]+ packages? in [0-9.ms ]+$/ ||
    /^ *Download(ing|ed) [A-Za-z0-9_.-]+( \([0-9.]+[KMG]iB\))?$/ {
      print; fflush()
    }'; then
    echo 'Open WebUI 软件包安装未完成。请在本实例检查 /opt/hpc-ai/web-install-retry.log，确认联网后重试。' >&2
    exit 2
fi
./web/bin/python -I -c 'import importlib.metadata as m;print("Open WebUI",m.version("open-webui"))'
"$uv" pip check --python /opt/hpc-ai/web/bin/python
