# 从源码准备依赖

适用于 x64 Windows、WSL 2 和 x64 Node.js 18 以上。建议把仓库放在本地 NTFS 分区。所有路径均以仓库根目录为基准。安装器使用 Windows 自带的 `curl.exe` 和 `tar.exe`，无需运行 `npm install`。第一次安装请预留能容纳下载缓存、WSL 虚拟磁盘及实验数据的可用空间。

## 第一次安装

先用 PowerShell 核对 WSL 和下载计划。只运行这几条命令不会导入发行版或下载归档。

```powershell
wsl.exe --status
wsl.exe --list --verbose
node --version
node tools/prepare-deps.cjs --dry-run
```

若已有 `HPC-Lab`，请在新副本使用 [`.\Install.cmd --isolated`](one-click.md) 选择独立实例。以下三步适合希望在导入前核对下载结果的源码用户。发布包用户可将下文的 `node` 替换为 `.\runtime\node.exe`。也可以直接运行 `Install-Lab.cmd`，它会自动准备缺少的基础文件。

```powershell
node tools/prepare-deps.cjs
node tools/prepare-deps.cjs --check
if ($LASTEXITCODE -eq 0) { & ".\科研集群学习站\Install-Lab.cmd" }
```

基础缓存约 645 MiB。安装器把 Ubuntu Base 导入 `HPC-Lab/instance`，在专用发行版内安装软件包并初始化服务，再重启这个新建的发行版进行自检。完成后可运行 `科研集群学习站\Check.cmd`，在实验终端使用以下命令核对实际状态。

```bash
sinfo -N
scontrol ping
lab-admin status
lab-storage status
lab-monitor json
```

## 选择需要的缓存

| 命令或参数 | 作用 |
| --- | --- |
| `node tools/prepare-deps.cjs` | 准备基础系统和三个监控归档 |
| `--only base` | 仅准备 Ubuntu Base |
| `--only monitor` | 仅准备监控归档和本地校验清单 |
| `--only ai` | 仅准备 Ollama、Qwen 清单和五个内容分层，约 3.44 GiB |
| `--with-ai` | 同时准备基础、监控和 AI 缓存 |
| `--dry-run` | 离线列出目标路径、来源、预期 SHA-256 和本地状态，不写文件 |
| `--check` | 离线核对所选缓存，缺失或不匹配时以非零状态退出 |

`--dry-run` 与 `--check` 二选一，均可搭配 `--only` 或 `--with-ai`。安装入口也接受 `node "科研集群学习站/实验环境/install.cjs" --dry-run` 和 `--check`。

```powershell
node tools/prepare-deps.cjs --only monitor --dry-run
node tools/prepare-deps.cjs --with-ai --check
```

需要模型实验时，先在已安装的实验终端确认 `nvidia-smi` 可用、`sinfo -N -o "%N %G"` 显示 c01 已登记 GPU。用 `squeue` 确认队列已空，在每个实验终端执行 `exit`。安装过程要重启本实验的 Slurm 服务，等待 `Install-AI.cmd` 完成后再进入终端。预先准备归档不会安装 Python 环境，也不会使 CPU 主机自动拥有 GPU。

## 文件来源和复建过程

固定版本、下载 URL 和完整摘要见 [prepare-deps.cjs](../tools/prepare-deps.cjs)。基础和监控归档均有公开校验来源。

| 组件 | 本地路径 | 上游校验或发布页 |
| --- | --- | --- |
| Ubuntu Base 24.04.4 amd64 | `HPC-Lab/ubuntu-base.tar.gz` | [Ubuntu SHA256SUMS](https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/SHA256SUMS) |
| Prometheus 3.13.7 | `monitor-packages/prometheus.tar.gz` | [发布摘要](https://github.com/prometheus/prometheus/releases/download/v3.13.7/sha256sums.txt) |
| Alertmanager 0.35.1 | `monitor-packages/alertmanager.tar.gz` | [发布摘要](https://github.com/prometheus/alertmanager/releases/download/v0.35.1/sha256sums.txt) |
| Grafana 13.4.1 | `monitor-packages/grafana-13.4.1.tar.gz` | [Linux amd64 摘要](https://dl.grafana.com/grafana/release/13.4.1/grafana_13.4.1_50820429376_linux_amd64.tar.gz.sha256) |
| Ollama 0.40.26 | `HPC-Lab/ai-cache/ollama-linux-amd64.tar.zst` | [Ollama 发布页](https://github.com/ollama/ollama/releases/tag/v0.40.26) |
| Qwen2.5 3B | `HPC-Lab/ai-cache/qwen.json` 和 `sha256-*` | [模型页](https://ollama.com/library/qwen2.5:3b) · [模型清单](https://registry.ollama.ai/v2/library/qwen2.5/manifests/3b) |

表中 `monitor-packages/` 位于 `科研集群学习站/实验环境/`。工具把三个固定的监控摘要写入该目录的 `sha256.txt`。安装监控时 WSL 会按源代码中固定的摘要再次核验传入的字节。

[packages.sh](../科研集群学习站/实验环境/setup/packages.sh) 使用随 Ubuntu Base 提供的 Ubuntu 归档签名密钥，在 Noble 的 main、universe、updates 和 security 软件源解析所需包。若基础镜像缺少 CA 证书，先用带签名校验的 APT 源安装证书，然后通过 HTTPS 安装其余包。签名机制见 [Ubuntu apt-secure](https://manpages.ubuntu.com/manpages/noble/en/man8/apt-secure.8.html)。

- Slurm 控制器、计算节点、SlurmDBD、MariaDB、MUNGE 和客户端由 APT 提供。
- `nftables` 以及 NFS、XFS、ACL、内核模块管理工具由同一次 APT 安装提供。无需另找 `nft.tar`、`storage-debs.tar` 或定制发行版镜像。
- 安装成功时，显式安装的软件包版本记录在专用发行版的 `/root/hpc-installed-packages.tsv`。
- 这些 APT 包跟随仓库更新。AI 的 [WebUI 安装脚本](../科研集群学习站/实验环境/setup/ai/web-install.sh) 还需访问 Python 包仓库及 CPU 版 PyTorch 源。缓存校验通过只表示归档完整，首次安装仍要联网，系统包及 Python 依赖的版本可能随时间变化。
- NFS 服务端、XFS、loop 设备和命名空间依赖宿主 WSL 2 内核。软件包不能替代缺失的内核功能。

### Open WebUI 首次安装

安装器通过 [uv 0.14.0 的 PyPI 发布页](https://pypi.org/project/uv/0.14.0/#files)所列的 Linux x86_64 wheel 准备独立环境。它同时核对归档与其中可执行文件的摘要。Ubuntu 的 Python 3.12 在实例内创建虚拟环境，随后安装 [Open WebUI 0.14.3](https://pypi.org/project/open-webui/0.14.3/) 和 CPU 版 PyTorch。模型推理由 Ollama 使用 NVIDIA GPU。WebUI 的 Python 环境无需再下载一套 CUDA 运行库。

下载过程中请保留窗口。诊断记录位于专用实例内的 `/opt/hpc-ai/web-install-retry.log`。可在 Windows PowerShell 只查看下载的包名，独立实例请把第一行改为 `HPC-Lab-ReleaseTest`。这条命令只能在确认已装好对应实例后使用。

```powershell
$lab = "HPC-Lab"
wsl.exe -d $lab -u root --cd / --exec grep -E "^ *(Downloading|Downloaded) [A-Za-z0-9_.-]+" /opt/hpc-ai/web-install-retry.log
```

看到 WSL 的 localhost 代理提示时，先确认 Ubuntu 软件源和 Python 包仓库能否正常访问。Windows 的预检结果只说明 Windows 端连通性。遇到超时，检查对应实例的网络和代理策略，保留虚拟磁盘与缓存后重新运行安装器。请勿通过关闭 TLS 校验绕开证书错误。

## 失败时保留现场

1. **出现 missing 或 invalid**。空目录执行 `--check` 会报告缺少文件。先执行准备命令。遇到摘要不符时，请将异常文件移出缓存后重试。工具拒绝覆盖已有异常文件，也不会跳过 HTTPS 或哈希验证。若上游更换了版本或模型标签，先核验新来源，再同步维护工具和 AI 导入器的固定摘要。
2. **下载中断**。从原目录重跑同一条命令。完整文件会复核摘要后复用。超过 100 MiB 的文件以 32 MiB 为一段，在上游支持 HTTP Range 时从已有进度恢复。其他归档重新下载。若最终摘要不符，按终端提示把对应的 `.hpc-download-<摘要>` 目录移到缓存外，再重试。也可在另一台联网电脑按相同版本生成缓存，按表中路径复制后运行 `--check`。请勿复制实例、账号、密钥或个人数据。
3. **首次导入后 APT 或监控安装中断**。检查代理、系统时间、证书、WSL 版本和磁盘空间。重跑根目录 `Install.cmd` 会识别未完成的基础安装。源码用户也可运行以下命令。它要求实例归属当前目录且仍保留首次安装标记。

   ```powershell
   node "科研集群学习站/实验环境/install.cjs" --resume
   ```

4. **安装结束后的自检失败**。先运行 `Check.cmd` 和 `Logs.cmd`。若涉及 `modprobe nfsd`、`mount -t xfs` 或 cgroup，检查 WSL 2 内核与模块。普通安装入口检测到同名发行版时会退出并保留原数据。请勿为排障直接注销已有发行版。

5. **AI 已启用，但首次启动超时**。查看 `Check.cmd` 和 `Logs.cmd`，再打开 `Shell.cmd` 执行 `lab-gpu status`。只在服务确实就绪后继续 G01。不要删除启用标记或重新导入整个发行版。
