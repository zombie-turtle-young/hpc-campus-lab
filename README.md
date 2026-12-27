# HPC Campus Lab · 科研集群运维实训

**在一台 Windows 电脑上，跑完一名课题组成员从申请账号到核对账单的全过程。**

A hands-on HPC lab for Windows and WSL 2. Run Slurm jobs, operate shared storage, monitor two logical nodes, and reconcile GPU and local LLM usage across two research groups. [English quick start](docs/quickstart.en.md)

[安装与依赖](docs/dependencies.md) · [阅读索引](科研集群学习站/reading.html) · [平台手册源码](科研集群学习站/实验环境/platform/guide.html) · [架构与验收](docs/operations.md) · [安全边界](SECURITY.md) · [参与开发](CONTRIBUTING.md) · [更新日志](CHANGELOG.md)

## Windows 一键安装

**[下载 v0.1.0 安装包](https://github.com/zombie-turtle-young/hpc-campus-lab/releases/download/v0.1.0/HPC-Campus-Lab-v0.1.0-windows-x64.zip)** · [SHA-256 校验文件](https://github.com/zombie-turtle-young/hpc-campus-lab/releases/download/v0.1.0/SHA256SUMS.txt) · [安装说明与故障排查](docs/one-click.md) · [实机验收记录](docs/validation.md)

1. 准备 x64 Windows 和 [WSL 2](https://learn.microsoft.com/zh-cn/windows/wsl/install)。将两个下载文件放在同一目录，在 PowerShell 运行下面的命令。确认结果为 `true` 后继续。
2. 在本地 NTFS 盘完整解压 ZIP，双击 `HPC-Campus-Lab\Install.cmd`。发布包自带便携 Node.js，无需全局安装。首次安装会联网下载并校验 Linux 和监控组件。GitHub 的 `Source code` 压缩包只含源码。
3. 安装成功后进入 `科研集群学习站`，双击 `Shell.cmd`，输入 `lab-verify d01`。看到 `PASS d01` 后继续第一天课程。装好 AI 的用户可运行 `管理平台账号.cmd` 查看本机账号。

```powershell
$zip = "HPC-Campus-Lab-v0.1.0-windows-x64.zip"
(Get-FileHash -Algorithm SHA256 $zip).Hash -eq ((Get-Content .\SHA256SUMS.txt -Raw) -split '\s+')[0]
```

默认先搭建基础环境。自动安装 AI 需要 WSL 能使用 NVIDIA GPU 0，显存至少 6 GiB，基础安装后可用磁盘至少 24 GiB。只想练计算、计费、监控和存储时，运行 `.\Install.cmd --base`。网络中断后从原目录重试，大型归档支持分段续传。

> **已有 `HPC-Lab` 时**，将 ZIP 解压到新目录，在新目录中运行 `.\Install.cmd --isolated`。独立实例 `HPC-Lab-ReleaseTest` 使用另一块虚拟磁盘、账号库和服务端口。请从 `HPC-Lab\课程\index.html` 进入这份课程，管理平台、Open WebUI 和 Grafana 分别使用 `127.0.0.1:28746`、`localhost:28744` 和 `127.0.0.1:28747`。请保留主机名，避免两套 WebUI 登录互相覆盖。宿主硬件与 WSL 内核仍共享，运行推理前请确认其他 GPU 任务已结束。切勿注销原实例。

![管理平台资源总览，节点、GPU、两个课题组的容量与服务状态，使用合成数据](docs/preview.png)

> **先看课程无需安装。** 下载源码并解压，双击 [科研集群学习站/index.html](科研集群学习站/index.html)。70 课含 229 个操作步骤和 140 条排错提示，另有 10 节平台手册。页面可离线用，首次安装 Linux 环境需要联网。

## 可以练到什么

| 你要解决的问题 | 实验里做什么 | 到哪里核对 |
| --- | --- | --- |
| 新成员怎么加入课题组 | 负责人初审、管理员终审，创建 Linux 身份与 Slurm 关联 | 用户列表、`id`、`sacctmgr` |
| 如何限制某组占满机器 | 改 CPU 并发、GPU 分配、存储限额与月度 token 预算 | `squeue`、`sacct`、XFS 项目配额、AI 用量 |
| 文件误删怎样恢复 | 在 NFS 创建合成样本，登记元数据、备份、恢复到新文件 | 目录记录、版本号与 SHA-256 |
| 一张 GPU 如何供两组排队 | 给 c01 注册 GPU，给模型配置一份 Slurm 许可 | GRES、许可证、GPU 显存和服务指标 |
| 怎样发现故障并交班 | 检查 Prometheus、Grafana、Alertmanager，演练触发和解除告警 | `lab-monitor`、巡检记录、告警状态 |
| 月账单能否复算 | 对照 SlurmDBD + MariaDB、XFS 留样、推理网关流水 | 个人、课题组或全平台 CSV |

## 选择实验深度

| 路线 | 需要的环境 | 可用内容 |
| --- | --- | --- |
| 离线阅读 | 现代浏览器 | 全部课程、搜索、进度与静态平台手册 |
| 基础实验 | x64 Windows、WSL 2、系统自带 curl 与 tar。源码另需 x64 Node.js 18+ | 30 天基础、11 课账号计费、9 课监控、10 课存储 |
| 完整平台 | 基础实验与支持 WSL 的 NVIDIA GPU，安装 AI 组件 | 10 课 GPU 与推理、三角色管理端、统一月账单、独立 Open WebUI |

基础实验依赖 WSL 2 内核提供命名空间、NFS 服务端、XFS 及 loop 设备。参考环境使用 6 GiB 显存的 RTX 3060 Laptop GPU。基础归档约 645 MiB，AI 归档另约 3.44 GiB，WSL 磁盘、系统包、Python 环境与缓存还要占用额外空间。使用当前受支持的 Node.js LTS 即可，无需 `npm install`。

## 从源码启动

下文以默认实例为例。已经通过发布包安装的用户可直接跳到「走一遍三角色流程」，独立实例请使用上面的 287xx 端口。

在仓库根目录打开 PowerShell，先查看环境和下载计划。`--dry-run` 不会下载或注册发行版。

```powershell
wsl.exe --status
wsl.exe --list --verbose
node --version
node tools/prepare-deps.cjs --dry-run
```

### 1 · 先跑一个真实的 Slurm 作业

按顺序运行下列入口，每一步成功后再继续。安装器首次下载基础文件并核对摘要，导入专用的 Ubuntu 24.04，安装服务后自检。下载来源、缓存校验与中断恢复见[依赖说明](docs/dependencies.md)。

```powershell
.\科研集群学习站\Install-Lab.cmd
.\科研集群学习站\Check.cmd
.\科研集群学习站\Shell.cmd
```

在新打开的 Linux 终端执行以下命令。前两行应分别显示 `trainee` 和 `control`，随后应能看到两个节点。`lab-verify d01` 会实际执行第一课并写一份验证记录。

```bash
id -un
hostname
scontrol ping
sinfo -N -o "%N %T %c %G"
lab-verify d01
tail -n 10 ~/hpc-labs/reports/d01.log
```

看到 `PASS d01` 即可开始后面的课程。出现 `FAIL` 时，先看末尾的失败命令，检查服务、排队原因和目录权限。没有兼容 GPU 时可继续全部基础实验。

双击 `Grafana.cmd` 打开[只读监控面板](docs/grafana.md)，在第二个终端运行 `lab-monitor alerts` 对照当前告警。课程中的阅读链接按主题指向上游文档及项目 README，只有手动打开外站才需要联网。

### 2 · 启用本地推理和统一平台

在 `Shell.cmd` 中运行 `nvidia-smi`，核对上一步的 c01 已有 `gpu:1`。用 `squeue` 确认队列空闲，再在每个实验终端输入 `exit`。AI 安装需要重启实验内的 Slurm 服务。

```powershell
.\科研集群学习站\Install-AI.cmd
```

等到 `AI_READY` 再双击 `集群管理平台.cmd`。打开 [127.0.0.1:18746](http://127.0.0.1:18746/)，运行 `管理平台账号.cmd` 在本机查看随机初始口令。首次登录后修改口令，结束时运行 `关闭管理平台.cmd`。若要实测推理，在空闲的实验终端运行 `lab-verify g03`，这会消耗一次教学 token 额度。

### 3 · 走一遍三角色流程

<img align="right" width="204" src="docs/mobile.png" alt="手机宽度下的模型推理表单，合成演示数据">

1. 用普通成员 `brain02` 登录，提交一个短 CPU 作业，记录作业号，等状态变为 `COMPLETED` 后核对输出。
2. 退出，申请自己的脑组账号。负责人 `brain01` 初审，管理员 `admin` 终审。新成员登录后可看见映射的 Linux 名称。
3. 新成员另行申请加速权限，两级通过后再提交 GPU 和大模型模板。切到 `signal01` 核对组间数据隔离。
4. 在存储页面创建合成数据，让负责人做备份、校验与恢复。分别以成员和负责人身份导出本人、本组的月账单 CSV，核对用量与试算金额。CSV 不含作业号。核对推理作业时，由获授权的操作者用 `lab-ai detail` 查 `job_id`，再用 `sacct` 查终态。
5. 在平台点「平台使用手册」，继续做拒绝、恢复、告警和交接。也可离线打开 [guide.html](科研集群学习站/实验环境/platform/guide.html)。

统一月账单共 26 列。**待复核 AI 金额已计入合计**，请勿重复相加。若 `lab-ai-audit` 返回 `3`，保留原账，按[对账规则](docs/operations.md#对账规则)核实推理结果是否交付。

平台账号可在同一会话内操作计算、存储、GPU 和模型。单独访问 [Open WebUI](http://127.0.0.1:18744/) 时使用 `AI-Accounts.cmd` 中的独立教学账号，动态新增成员从管理平台提交推理。

<br clear="right">

## 课程导航

| 课程编号 | 学习重点 | 验证入口示例 |
| --- | --- | --- |
| D01–D30 | Linux、网络、调度、性能观察、交班 | `lab-verify d01` |
| A01–A11 | 多组身份、SlurmDBD、QoS、计量 | `lab-verify a01` |
| M01–M09 | 监控指标、故障模拟、处置与恢复 | `lab-verify m01` |
| S01–S10 | 共享目录、ACL、配额、编目与恢复 | `lab-verify s01` |
| G01–G10 | GPU、Ollama、Qwen2.5 3B、推理计量 | `lab-verify g01` |
| 平台 01–10 | 审批、作业、备份、账单、异常与验收 | [本机平台手册](http://127.0.0.1:18746/guide) |

已有数通经验时，先用 D01 跑通链路，再把熟悉的地址、端口与路由检查扩展到网络命名空间、Linux 身份、Slurm 关联和存储权限。各课程都给出命令和验证点。`lab-verify` 会重跑该课，可能再次提交作业、调整实验状态或消耗额度。

## 适用边界与许可

- 仅供单机、可信操作者、合成数据实训。两个节点共享同一台主机，GPU 分配与模型许可控制调度并发，不提供硬件级隔离。请勿开放公网或存放真实科研、临床、身份数据。
- 账单是 UTC 月度教学试算。模型任务按 token 计价，避免再次计入其 CPU 和 GPU 分配。存储只采用实际采到的组级日样本。详见[对账规则](docs/operations.md#对账规则)。
- 仓库提供原创课程、配置、源码与合成截图。发布 ZIP 另含 Windows 版 Node.js 及其许可 `runtime/LICENSE`。第三方文档镜像、模型权重、实例磁盘、账号库和真实账单均不随包分发。
- 本项目原创部分采用 [MIT License](LICENSE)。上游软件、模型及其商标各自适用原许可。请在下载与部署前查看[组件来源](docs/dependencies.md)。
