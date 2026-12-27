# 架构、验收与月末核对

[返回首页](../README.md) · [依赖与安装恢复](dependencies.md) · [平台实训手册](../科研集群学习站/实验环境/platform/guide.html)

## 从一次提交看组件

```mermaid
flowchart LR
  Member[成员与课题组负责人] --> Portal[本机平台 18746]
  Admin[管理员] --> Portal
  Portal --> Identity[SQLite 会话与审批日志]
  Portal --> Broker[本机受限操作服务]
  Broker --> Slurm[Slurm 控制器]
  Broker --> Store[NFS 与 XFS 项目配额]
  Slurm --> W1[c01 两核与可选 GPU]
  Slurm --> W2[c02 两核]
  Slurm --> DBD[SlurmDBD 与 MariaDB]
  W1 --> Meter[模型计量网关]
  WebUI[Open WebUI 18744] --> Meter
  Meter --> Model[Ollama 与 Qwen2.5]
  Store --> Backup[版本备份与目录校验]
  Store --> Daily[UTC 日留样]
  DBD --> Bill[统一月账单]
  Daily --> Bill
  Meter --> Bill
  Bill --> Portal
  Exporter[节点、作业、存储、模型指标] --> Prometheus
  Prometheus --> Grafana
  Prometheus --> Alertmanager
```

WSL 2 内的 `control`、`c01`、`c02` 都在同一个专用发行版内。控制进程使用独立网络和挂载命名空间，工作进程使用各自的主机名与运行目录。`Shell.cmd` 把操作者送到控制环境的 `trainee` 身份。直接打开默认 WSL 终端看到的进程、网络与挂载可能不同。

### 角色与范围

| 动作 | 普通成员 | 课题组负责人 | 管理员 |
| --- | --- | --- | --- |
| 登录与提交 | 本人 | 本人 | 指定成员 |
| 作业、输出、取消与月报 | 本人 | 本组 | 全部课题组 |
| 开户、加速授权 | 发起申请 | 同组初审 | 终审、停用与恢复 |
| 组资源额度 | 看本组 | 申请调整 | 审批或直接调整 |
| NFS | 浏览组内目录、创建合成数据 | 本组备份、校验和恢复 | 选择课题组与执行身份 |

每组预置 `01` 负责人和 `02` 成员。新建账号在相应组使用 `03` 至 `09` 的独立 Linux 身份，账户名和 Linux 名可以不同。新成员先获 CPU 和组共享存储权限，再按需申请 GPU 与模型权限。一个人不能为自己的申请签批。停用会注销平台会话，已开始的作业要单独检查和处置。

平台只暴露 CPU 统计示例、GPU 检查、模型推理三种模板。CPU 示例计算合成数列并保留分配到演示时长，GPU 检查读取两次设备状态。实测模型计算请使用推理模板。平台之外的训练终端拥有更多操作能力，切勿当成普通多租户登录入口。

## 首日验收

从 `Shell.cmd` 逐行运行，先核对身份和服务，再开展会改变状态的实验。

```bash
id -un
hostname
date -u
scontrol ping
sinfo -N -o "%N %T %c %G"
sacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,GrpTRES
squeue -o "%.10i %.10u %.12a %.10T %R"
lab-storage status
lab-monitor inspect
lab-monitor alerts
```

预期身份为 `trainee`，主机名为 `control`，控制器为 UP。c01 与 c02 在无作业时应为 idle。基础版可能没有 GPU。刚启动时留出采样时间。若实验环境已经启用 AI，继续执行以下只读检查。

```bash
scontrol show licenses
lab-gpu status
lab-ai quota brain
lab-ai quota signal
```

**核对作业**。在平台提交一个新作业，记录编号。把下面的输入替换成这次的数字编号，核对实际执行用户、组、节点、终态和退出码。

```bash
read -r -p "本次作业号 " job
if [[ "$job" =~ ^[1-9][0-9]*$ ]]; then
  sacct -nPX -j "$job" -o JobIDRaw,User,Account,JobName,State,ElapsedRaw,AllocCPUS,AllocTRES,NodeList,ExitCode
fi
```

队列为空时，看 `sacct` 和日志确认是否完成。平台作业列表取最近七天的模板作业，月计费汇总整个账期内符合条件的项目分配。终端训练作业也可能出现在月报。

## 对账规则

账期为 UTC 当月首日零点至下月首日零点，右端点不含。计算账本按数据库记录去重，校验成功终态 `COMPLETED`、退出码 `0:0`、时间顺序和分配字段。取消、失败、暂停、缺价及冲突记录留作复核。跨月分配按落在当月的秒数切分。

| 类别 | 默认计价单位 | 复核要点 |
| --- | --- | --- |
| CPU | brain 每核时 3.60 元，signal 每核时 7.20 元 | 当月可计核秒 ÷ 3600 × 组单价 |
| GPU | 每卡时 18 元 | 当月可计卡秒 ÷ 3600 × 18，按分配计，不按利用率 |
| NFS | 每 GiB·日 0.03 元 | 组内每日最后一次有效字节数求和 ÷ 2³⁰ × 0.03 |
| AI | 每输入 token 2 微元，每输出 token 6 微元 | 按成功请求发生月汇总实际微元，1 元等于 100 万微元 |

- 同一个 GPU 检查可同时产生核时和卡时。推理请求按 token 收费，其关联分配保留用量但免重复核时与卡时。另对 `webui`、`lab-ai` 和 `portal-ai` 前缀等约定作业名做识别，缺少关联时阅读报告提示。名称仅是教学补充规则，真实收费应使用可信来源的唯一请求标识。
- 平台运行期间，存储约每 5 分钟取一次样，创建和恢复也会尝试触发。一个课题组一天只留最后一个有效样本，缺失日不补收，不按限额计价。个人月报不把组存储拆分给个人。
- 金额逐行保留九位小数后汇总。CSV 含明细、小计和总计，电子表格不要对此三类行再次整体求和。成员合计加组公共存储应等于组账单。两组账单相加应等于全平台总计。
- **算例**。brain 成员的非模型作业占用 2 核 30 秒和 1 卡 30 秒，CPU 费用 0.060 元，GPU 费用 0.150 元。另有一次推理输入 40、输出 8，费用 0.000128 元。组存储当天最后留样 64 MiB，费用 0.001875 元。假设没有其他记录，个人计 0.210128 元，项目总计 0.212003 元。所有金额均为教学估算，不扣款。

对应实现见 [CPU 费率](../科研集群学习站/实验环境/setup/rates.json)、[分配筛选](../科研集群学习站/实验环境/setup/hpc-bill)、[AI 计量](../科研集群学习站/实验环境/setup/ai/meter.py)和[统一汇总](../科研集群学习站/实验环境/platform/billing.py)。

## 故障定位与恢复

| 现象 | 先验证 | 如何收尾 |
| --- | --- | --- |
| 平台无法打开 | 在 PowerShell 执行 `Test-NetConnection 127.0.0.1 -Port 18746`，查看启动器提示 | 先排除同名发行版和 AI 未启用，检查 `Check.cmd` 与 `Logs.cmd`。勿关闭其他进程来抢占端口 |
| 作业一直等待 | `squeue` 的原因、节点状态、组额度、单作业 QoS、GPU 与许可证占用 | 等待他人作业自然结束，或只取消自己的测试作业 |
| 看不到日志 | 比较提交用户、时间、JobID 和 `sacct` 终态 | 排队阶段没有执行日志。对照成员目录与平台七天窗口 |
| 空间不足 | `lab-storage quota brain`，核对项目硬上限、剩余空间、恢复目的文件 | 先确认可用备份，不覆盖原件，恢复到新文件并比对摘要 |
| 模型被拒绝 | 查看成员授权、组 token 余额、`scontrol show licenses` | 上下文预留也须有余额。释放实验占用、恢复原额度，再用短问题复核 |
| 告警没有恢复 | 对照 `lab-monitor alerts` 与 `lab-monitor history` 的时间及指纹 | 确认故障信号已解除，等规则重新评估，记录 firing 和 resolved |

### 一次可重复的告警演练

完整 AI 环境下，先确认没有相同演练在运行。开两个 `Shell.cmd`，第一个运行 `lab-gpu drill`，第二个观察 `lab-monitor alerts`。该命令使用短时教学探针，不需要停止实际服务。结束时执行 `lab-monitor history`，按本次 UTC 时间找到 `HpcAiProbeDrill` 的 firing 与 resolved，检查对应指纹并记录 `PASS ai-drill`。故障尚未恢复时先保留诊断信息，避免连续触发。

### 交接记录

```text
UTC 起止时间
经办角色及受影响课题组
申请号、作业号、版本号或告警指纹
变更前读数、预期影响和回退条件
实际操作、返回值和证据位置
恢复后的服务、队列、配额和账单核对
未解决事项、责任人和下一次复查时间
```

记录不含密码、令牌、登录链接、完整提示词或科研数据。保留可复现的合成样例即可。
