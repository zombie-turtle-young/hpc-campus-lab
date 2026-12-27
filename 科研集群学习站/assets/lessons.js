'use strict'
// 项目原创命令课。执行脚本由实验环境/setup/exercises 提供。
window.HPC_LESSONS = [
  {
    "id": "d01",
    "title": "从登录终端追到一次真实的 Slurm 任务",
    "goal": "识别用户、控制器、节点、工作目录和记账配置，拿到一条由 Slurm 分配的真实作业号。",
    "explain": "排查网络先看入口、下一跳和计数器，这里对应提交用户、控制器和作业记录。以下每个命令框都要整段执行。圆括号创建临时 Bash 子环境，set -euo pipefail 让失败及时显现，结束后不会改动你原来的工作目录或选项。各步通过家目录下的文件交接。",
    "boundary": "真实运行本机 Slurm 任务。两份回执只证明本实验内的目录可见性，无法证明跨项目共享存储、双集群计费或高可用已经建成。",
    "deliverable": "用 handover.txt 画一张提交用户、控制器、计算节点、目录和记账配置的关系图，标注哪些角色同机，哪些能力还缺证据。",
    "steps": [
      {
        "title": "确认进入了 Linux，保存接手时的身份快照",
        "why": "记录命令在哪里执行、由谁执行和时间基准。Windows 用户名与 Linux 用户名可能不同。",
        "expect": "出现 Linux、当前用户的 uid 与 gid、主机名及三个 Slurm 命令的路径。工作目录应以 /hpc-labs/d01 结尾。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d01\"\ncd \"$HOME/hpc-labs/d01\"\ndate -u '+%FT%TZ' | tee utc.txt\nid | tee identity.txt\nuname -sr\nhostname | tee login.txt\npwd\ncommand -v sinfo scontrol srun\n)"
      },
      {
        "title": "分开核实控制器、节点和记账配置",
        "why": "scontrol ping 向 Slurm 控制器请求响应。sinfo 按分区展示资源，squeue 只查本用户当前的作业。记账配置用来判断历史记录可能保存在哪里。",
        "expect": "控制器应为 UP。分区输出依次是分区名、可用性、节点数、状态和节点名，星号标记默认分区。空队列很正常。计费版 AccountingStorageType 应为 accounting_storage/slurmdbd。下一步记下作业号，在 A01 中核查实际入库。若仍显示 none 或 (null)，先核查实例版本。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d01\"\nscontrol ping | tee controller.txt\nsinfo -h -o '%P %a %D %t %N' | tee partitions.txt\nsqueue -u \"$(id -un)\"\nscontrol show config > config.txt\ngrep -E '^[[:space:]]*(ClusterName|AccountingStorageType|JobCompType)[[:space:]]*=' config.txt | tee accounting.txt\n)"
      },
      {
        "title": "让 Slurm 执行一次小任务",
        "why": "只申请一个节点、一个任务，最多等 20 秒获得资源。单引号使 SLURM_JOB_ID 在作业环境中展开。计算任务在它看到的工作目录内落一份回执，终端另存一份标准输出。",
        "expect": "一行五列，依次为数字作业号、Slurm 节点名、运行 UID、主机名和本次标记。单机实验里登录主机与执行主机可以同名。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d01\"\nprintf 'test-%s-%s\\n' \"$(date +%s)\" \"$BASHPID\" > token.txt\nsrun -N1 -n1 --immediate=20 --time=00:01:00 --job-name=lab01 /bin/bash -ec '\n  printf \"%s %s %s %s %s\\n\" \"$SLURM_JOB_ID\" \"$SLURM_JOB_NODELIST\" \"$(id -u)\" \"$(hostname)\" \"$(cat token.txt)\" > worker.txt\n  cat worker.txt\n' | tee received.txt\n)"
      },
      {
        "title": "比对两份回执并提交交接证据",
        "why": "核对作业产生的文件与调度器回传内容能防止把上一次的结果当成本次结果。保留集群名和时间，便于跨平台区分同号作业。",
        "expect": "cmp 比对一致时没有输出。看到本次时间、集群配置和工作回执后出现 PASS d01。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d01\"\ngrep -qw UP controller.txt\ntest -s partitions.txt\ngrep -q 'ClusterName' accounting.txt\ncmp worker.txt received.txt\nread -r job node uid host stamp < worker.txt\n[[ \"$job\" =~ ^[0-9]+$ && -n \"$node\" && -n \"$host\" ]]\ntest \"$uid\" = \"$(id -u)\"\ntest \"$stamp\" = \"$(cat token.txt)\"\ncat utc.txt accounting.txt worker.txt | tee handover.txt\necho 'PASS d01'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "scontrol ping 无法联系控制器，或 sinfo 没有可用分区",
        "fix": "若命令缺失，先确认打开的是本站配置的 Linux 环境。若控制器不响应，按仓库说明检查控制器和部署状态，再从第 2 步开始。记录节点不可用原因，暂缓提交。",
        "check": "(\ncd \"$HOME/hpc-labs/d01\" || exit 1\ncommand -v scontrol sinfo\nscontrol ping\nsinfo -R\n)"
      },
      {
        "symptom": "srun 超时、读不到 token.txt 或最后一步未通过",
        "fix": "有其他练习占用节点时等其结束。文件缺失时确认本次从 Linux 家目录运行，计算节点也能访问该工作目录。先解决资源或挂载问题，重新运行第 3、4 步。",
        "check": "(\ncd \"$HOME/hpc-labs/d01\" || exit 1\nsqueue -u \"$(id -un)\"\nsinfo -N -l\nls -l token.txt worker.txt received.txt\ncat token.txt received.txt\n)"
      }
    ]
  },
  {
    "id": "d02",
    "title": "让 OpenSSH 在本地解析两份登录参数",
    "goal": "不建立网络连接，分别验证 SSH 别名、登录用户、目标名、端口与密钥文件配置，并排查一个意外覆盖。",
    "explain": "在 HCIP 中你会对比设备启动配置和当前生效的配置。SSH 也需要查看客户端最终采用的参数。ssh -G 只打印解析结果，-F 显式指定本次练习文件，-T 关闭伪终端请求。全程使用保留的 .invalid 虚构域名。",
    "boundary": "仅解析本地配置，全程保留 -G。没有建立 SSH 连接，也没有验证端口可达性、账号开通或密钥有效性。",
    "deliverable": "记录命令行覆盖前后的五个字段，列出真实登录前还需向管理员确认的入口、认证方式和服务器指纹。",
    "steps": [
      {
        "title": "在个人练习目录建立专用配置",
        "why": "不改 ~/.ssh/config，也不生成或读取任何密钥。带单引号的 EOF 标签可以原样保留配置文字。",
        "expect": "能看到 OpenSSH 版本和 -rw------- 文件模式。这份配置只供本次实验读取。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d02\"\ncd \"$HOME/hpc-labs/d02\"\ncommand -v ssh\nssh -V\ncat > lab.conf <<'EOF'\nHost hpc-demo\n    HostName login-a.example.invalid\n    User trainee\n    Port 2222\n    IdentityFile ~/.ssh/lab_demo\n    IdentitiesOnly yes\n    CanonicalizeHostname no\nEOF\nchmod 600 lab.conf\nls -l lab.conf\n)"
      },
      {
        "title": "把生效参数保存到独立文件",
        "why": "按完整键名筛选结果可避免把 hostname 与其他相似字段混在一起。",
        "expect": "hostname 为 login-a.example.invalid，user 为 trainee，port 为 2222，identityfile 以 /lab_demo 结尾。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d02\"\nssh -G -T -F ./lab.conf hpc-demo > base.txt\ngrep -E '^(hostname|user|port|identityfile|identitiesonly) ' base.txt\n)"
      },
      {
        "title": "复现命令行端口覆盖",
        "why": "故意附加 -p 22。客户端先采用命令行给出的端口，对照原文件可以看出是哪一层改变了结果。",
        "expect": "base.txt 保留 2222，override.txt 为 22，lab.conf 仍是 2222。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d02\"\nssh -G -T -F ./lab.conf -p 22 hpc-demo > override.txt\ngrep '^port ' base.txt override.txt\ngrep -i '^[[:space:]]*port ' lab.conf\n)"
      },
      {
        "title": "对两种场景做自动校验",
        "why": "只比较本次关心的字段。其他默认选项因客户端版本而异，不适合整份文件直接比对。",
        "expect": "输出目标与端口变化，最后出现 PASS d02。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d02\"\nfor f in base.txt override.txt; do\n  grep -qx 'hostname login-a.example.invalid' \"$f\"\n  grep -qx 'user trainee' \"$f\"\n  grep -Eq '^identityfile .*/lab_demo$' \"$f\"\ndone\ngrep -qx 'port 2222' base.txt\ngrep -qx 'port 22' override.txt\necho 'trainee@login-a.example.invalid  2222 -> 22'\necho 'PASS d02'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "配置报 Bad configuration option 或 missing argument",
        "fix": "按行号核对关键字和参数是否被拆行。确保结束标签 EOF 独占一行且顶格，重新粘贴第 1 步，再运行后续步骤。",
        "check": "(\ncd \"$HOME/hpc-labs/d02\" || exit 1\nnl -ba lab.conf\nsed -n '1,10l' lab.conf\n)"
      },
      {
        "symptom": "端口为 22 或 hostname 仍是 hpc-demo",
        "fix": "检查 Host 别名是否精确匹配，是否不小心加了 -p。恢复第 2 步原命令再次解析，确认配置没有被覆盖。",
        "check": "(\ncd \"$HOME/hpc-labs/d02\" || exit 1\nssh -G -T -F ./lab.conf hpc-demo | grep -E '^(hostname|user|port) '\ngrep -nE 'Host|Port' lab.conf\n)"
      }
    ]
  },
  {
    "id": "d03",
    "title": "从 /proc 采样进程内存与 I/O 压力",
    "goal": "在 Linux 上采集瞬时内存与峰值，读取内核可用的 PSI 指标，并自动复核 60 秒故障窗口。",
    "explain": "端口累计字节数要用两个时刻的差值换算成速率。Linux PSI 的 total 同样是累计计数，单位是微秒。some 表示至少一个任务因该类资源停顿，full 表示所有非空闲任务都在停顿，两者存在包含关系。",
    "boundary": "没有主动制造 I/O 阻塞或系统压力。PSI 可用性和实测值由内核与工作负载决定。固定窗口仅用于验证算法。",
    "deliverable": "提交 memory.txt、live.txt 和 replay.txt 的关键行，注明哪些是当前进程读数，哪些属于历史模拟窗口。",
    "steps": [
      {
        "title": "查看自己的进程与内核状态",
        "why": "ps 面向进程，/proc 直接暴露内核数据。先核对单位和采样对象，避免跨进程比较。",
        "expect": "可看到 Python 进程的 PID、状态、VmRSS 和 VmHWM。VmRSS 是当前常驻集，VmHWM 是历史高水位，实际数值随系统变化。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d03\"\ncd \"$HOME/hpc-labs/d03\"\nps -u \"$(id -un)\" -o pid,ppid,stat,comm | sed -n '1,12p'\npython3 - <<'PY' | tee memory.txt\nfrom pathlib import Path\ndata = bytearray(2 * 1024 * 1024)\nfor line in Path('/proc/self/status').read_text().splitlines():\n    if line.startswith(('Name:', 'Pid:', 'State:', 'VmRSS:', 'VmHWM:')):\n        print(line)\nPY\n)"
      },
      {
        "title": "在同一内核上间隔采样两次",
        "why": "使用单调时钟计算采样间隔。内核未提供 PSI 时明确保留不可用状态，避免伪造零值。",
        "expect": "有 PSI 时每行显示累计微秒差及其对应百分比。空闲系统可以为 0。若显示 PSI unavailable，请记录该事实，仍可用下面的固定样例练习。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d03\"\npython3 - <<'PY' | tee live.txt\nimport time\ndef sample():\n    with open('/proc/pressure/io') as f:\n        return {s.split()[0]: int(s.split('total=')[1]) for s in f}\ntry:\n    a = sample()\n    t = time.monotonic()\n    time.sleep(1)\n    b = sample()\n    dt = time.monotonic() - t\n    for k in ('some', 'full'):\n        d = b[k] - a[k]\n        print(k, 'delta_us', d, 'percent', round(d / dt / 10000, 3))\nexcept (OSError, KeyError, ValueError, IndexError) as exc:\n    print('PSI unavailable:', exc)\nPY\n)"
      },
      {
        "title": "回放合成样例中的一分钟 I/O 事件",
        "why": "保留两次原始读数，用 awk 将微秒差换成秒再除以时间窗。负差值意味着窗口不可直接比较。",
        "expect": "固定样本中 some 为 18 秒、30%，full 为 3 秒、5%。两项不能相加。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d03\"\ncat > window.tsv <<'EOF'\nsome 10000000 28000000\nfull 2000000 5000000\nEOF\nawk '{\n  if ($3 < $2) exit 2\n  sec = ($3 - $2) / 1000000\n  printf \"%s %.0f %.0f%%\\n\", $1, sec, 100 * sec / 60\n}' window.tsv | tee replay.txt\n)"
      },
      {
        "title": "检查采样证据和回放结果",
        "why": "同时核对真实采样与固定样本。暂停时间可以缩小排查范围，仍需现场交叉验证挂载点与其他节点。",
        "expect": "看到本机采样状态、两条固定结果和 PASS d03。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d03\"\ngrep -q '^VmRSS:' memory.txt\ngrep -q '^VmHWM:' memory.txt\ngrep -Eq '^(some delta_us|PSI unavailable:)' live.txt\ngrep -qx 'some 18 30%' replay.txt\ngrep -qx 'full 3 5%' replay.txt\ncat live.txt replay.txt\necho 'PASS d03'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "/proc/pressure/io 不存在或没有权限",
        "fix": "记录当前内核与可见性限制，勿修改内核配置。使用第 3 步回放样例，报告中将本机 PSI 标为未知。",
        "check": "(\ncd \"$HOME/hpc-labs/d03\" || exit 1\nls -ld /proc /proc/pressure\ncat live.txt\n)"
      },
      {
        "symptom": "看到 D 状态却没有明显 CPU 忙，或把 some 与 full 相加",
        "fix": "D 表示不可中断等待，可能关联 I/O。检查等待位置和同一时间窗的共享存储延迟，单看 D 不能断言硬盘损坏。full 已包含在 some 内，复算时分别保留比例。",
        "check": "(\ncd \"$HOME/hpc-labs/d03\" || exit 1\nps -u \"$(id -un)\" -o pid,stat,wchan:24,comm\ncat window.tsv replay.txt\n)"
      }
    ]
  },
  {
    "id": "d04",
    "title": "复现目录穿越失败并读出 ACL 的有效权限",
    "goal": "在自己的练习目录中制造一次可恢复的拒绝访问，区分目录 x、文件 r、数字 UID 和 ACL mask。",
    "explain": "网络 ACL 常按顺序匹配规则。Linux POSIX ACL 需要先确定主体，再看适用权限和掩码。已匹配到具名用户时，其有效权限受 mask 约束。属主权限另行判断，因此不能用属主成功读取来证明另一用户也能读取。",
    "boundary": "本节仅更改 d04 练习文件。跨节点身份差异使用静态案例。完成后在「账号与计费」核对 brain01、signal01 对同一项目目录的权限，再分别查两个用户能将作业提交到哪个账户。",
    "deliverable": "用 walk.txt 和 acl.txt 分别说明目录穿越失败与文件写权限受限的证据，再解释示例中 UID 9201 为何不匹配 UID 4101。",
    "steps": [
      {
        "title": "建立受限的练习目录",
        "why": "只在个人 Linux 文件系统练习。将外层目录固定为 700，避免其他账户接触临时 ACL。",
        "expect": "可见当前 UID、GID 以及外层 700、内层 700、文件 600。管理员账号会在第一行停止，请切回普通学员账号。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d04\"\ncd \"$HOME/hpc-labs/d04\"\ntest \"$(id -u)\" -ne 0\ncommand -v setfacl getfacl\nchmod 700 .\nmkdir -p sample\nchmod 700 sample\nprintf 'demo-only\\n' > sample/input.txt\nchmod 600 sample/input.txt\nid\nls -ldn . sample sample/input.txt\n)"
      },
      {
        "title": "撤掉内层目录的 x 权限，再自动还原",
        "why": "目录读取权允许列出名称，穿越权才允许定位文件。Python 用 finally 确保实验结束时还原目录权限。",
        "expect": "能列出 input.txt，读内容时出现预期的 DENIED，随后输出 RESTORED demo-only。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d04\"\npython3 - <<'PY' | tee walk.txt\nfrom pathlib import Path\nd = Path('sample')\nf = d / 'input.txt'\ntry:\n    d.chmod(0o600)\n    print('names', [p.name for p in d.iterdir()])\n    try:\n        f.read_text()\n    except PermissionError:\n        print('DENIED as expected')\n    else:\n        raise RuntimeError('Check user and filesystem')\nfinally:\n    d.chmod(0o700)\nprint('RESTORED', f.read_text().strip())\nPY\n)"
      },
      {
        "title": "设置具名用户权限并观察 mask",
        "why": "把 UID 4101 写入练习文件的 ACL，再显式把 mask 限制为只读。-n 输出数字身份，-e 显示有效权限。即使这台机器没有该 UID 的登录账号也能保存这条规则。",
        "expect": "具名用户行显示 user:4101:rw- 及 #effective:r--，mask::r--。此处练习观察 ACL 条目，当前进程仍以文件属主身份工作。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d04\"\nsetfacl -m u:4101:rw-,m::r-- sample/input.txt\nLC_ALL=C getfacl -n -e sample/input.txt | tee acl.txt\nstat -c '%n uid=%u gid=%g mode=%a' sample/input.txt\n)"
      },
      {
        "title": "核对故障证据，撤回练习授权",
        "why": "验证两种独立限制并清理本次新增的 ACL。恢复后再确认属主可读取。",
        "expect": "没有残留的具名 UID 4101 条目，练习目录恢复为 700，最终显示 PASS d04。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d04\"\ngrep -qx 'DENIED as expected' walk.txt\ngrep -qx 'RESTORED demo-only' walk.txt\ngrep -Eq '^user:4101:rw-.*#effective:r--' acl.txt\ngrep -q '^mask::r--' acl.txt\nsetfacl -x u:4101 sample/input.txt\nchmod 600 sample/input.txt\ngetfacl -n sample/input.txt > restored.txt\ntest \"$(grep -c '^user:4101:' restored.txt)\" -eq 0\ntest \"$(stat -c '%a' sample)\" = 700\ngrep -qx 'demo-only' sample/input.txt\necho 'PASS d04'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "预期拒绝没有出现，或实验被中断后读不到文件",
        "fix": "确认使用普通 Linux 用户和 Linux 家目录。若内层仍为 600，在本练习目录执行 chmod 700 sample，随后重做第 2 步。",
        "check": "(\ncd \"$HOME/hpc-labs/d04\" || exit 1\nid\nstat -c '%a %u %n' . sample\nls -ld sample\n)"
      },
      {
        "symptom": "setfacl 找不到命令，或文件系统不支持 ACL",
        "fix": "按仓库说明检查 Ubuntu 的 acl 包。请在 Linux 家目录操作，避免把练习目录放在 Windows 挂载盘。真实跨节点排查还需分别核对用户 UID 和组映射。",
        "check": "(\ncd \"$HOME/hpc-labs/d04\" || exit 1\ncommand -v getfacl setfacl\ndf -T .\npwd\n)"
      }
    ]
  },
  {
    "id": "d05",
    "title": "看清逻辑大小、实际块占用和项目剩余额度",
    "goal": "读出 Linux 文件系统容量与 inode 余量，验证稀疏文件的实际占用，计算 RAID 6 与三层剩余容量。",
    "explain": "网络接口速率与应用有效吞吐量有不同统计口径。存储也要区分盘组原始容量、卷组未分配区、文件系统可用块和项目额度。df 的可用空间不等于任意课题组都能写入的字节数。",
    "boundary": "只创建个人目录中的小文件。RAID 盘组、LVM 和项目配额使用模拟数据，没有操作磁盘、卷组或阵列控制器。",
    "deliverable": "整理本机空间、inode 和稀疏文件证据，再用预算表指出哪个层级阻止了课题组继续写入。",
    "steps": [
      {
        "title": "核对挂载点、空间和 inode",
        "why": "同一目录执行容量与文件数量两种检查。即使数据块足够，inode 耗尽仍可能导致无法建立新文件。",
        "expect": "记录 Filesystem、Type、Available 和 IFree。在某些虚拟文件系统上，inode 数量可能不展示或仅供参考。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d05\"\ncd \"$HOME/hpc-labs/d05\"\ndf -PT . | tee filesystem.txt\ndf -Pi . | tee inodes.txt\nstat -f -c 'type=%T block_bytes=%S available_blocks=%a' .\n)"
      },
      {
        "title": "用 8 MiB 的练习文件比较两种大小",
        "why": "第一次只设置文件长度，第二次在两端各写一个字节。st_size 表示逻辑字节数，Linux 的 st_blocks 用 512 字节为单位报告分配量。",
        "expect": "两次逻辑大小都是 8388608 字节，分配量随底层文件系统变化。du 默认看分配量，--apparent-size 看逻辑长度。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d05\"\npython3 - <<'PY' | tee allocation.txt\nimport os\nwith open('demo.sparse', 'wb') as f:\n    n = 8 * 1024**2\n    f.truncate(n)\n    def show(label):\n        f.flush()\n        s = os.fstat(f.fileno())\n        print(label, s.st_size, s.st_blocks * 512)\n    show('before')\n    f.write(b'A')\n    f.seek(n - 1)\n    f.write(b'Z')\n    show('after')\nPY\ndu -B1 demo.sparse\ndu --apparent-size -B1 demo.sparse\n)"
      },
      {
        "title": "在纸面阵列上比较两种热备数",
        "why": "假设 8 块同规格 12 TB 盘组成一组 RAID 6，双校验占两个活动盘等效容量。独立计算卷组、文件系统和用户组额度。",
        "expect": "热备 1 块时为 60 TB，约 54.57 TiB。热备 0 块时为 72 TB，约 65.48 TiB。模拟卷组、文件系统和课题组分别剩 4.5、20 和 0 TiB。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d05\"\npython3 - <<'PY' | tee budget.txt\nfor spare in (1, 0):\n    size = (8 - spare - 2) * 12 * 10**12\n    print('spare', spare, 'TB', size // 10**12, 'TiB', round(size / 2**40, 2))\nprint('VG_free', 54.5 - 50)\nprint('FS_free', 50 - 30)\nprint('group_free', 5 - 5)\nPY\n)"
      },
      {
        "title": "检查稀疏文件和预算口径",
        "why": "核实文件两端实际可读以及逻辑长度。对账时只检查已知不变量，不硬编码文件系统具体分配块数。",
        "expect": "看到 PASS d05。若用户组已到上限，应核对配额审批，无需先扩大卷组。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d05\"\ntest \"$(stat -c '%s' demo.sparse)\" -eq 8388608\ntest \"$(head -c 1 demo.sparse)\" = A\ntest \"$(tail -c 1 demo.sparse)\" = Z\ngrep -qx 'spare 1 TB 60 TiB 54.57' budget.txt\ngrep -qx 'spare 0 TB 72 TiB 65.48' budget.txt\ngrep -qx 'VG_free 4.5' budget.txt\ngrep -qx 'FS_free 20' budget.txt\ngrep -qx 'group_free 0' budget.txt\necho 'PASS d05'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "df 有空间，用户仍报告无法创建文件",
        "fix": "区分空间不足、inode 耗尽、达到配额和权限拒绝。将原始错误、路径和对应项目一起交给存储负责人核实，切勿仅据 df 作扩容决定。",
        "check": "(\ncd \"$HOME/hpc-labs/d05\" || exit 1\ndf -PT .\ndf -Pi .\nid\ncat budget.txt\n)"
      },
      {
        "symptom": "du 两种读数相同或与示例差异很大",
        "fix": "确认实验是在支持稀疏文件的 Linux 文件系统上完成。复做第 2 步，保留实际块数。预分配、压缩和文件系统实现都会影响读数。",
        "check": "(\ncd \"$HOME/hpc-labs/d05\" || exit 1\nstat -c 'size=%s blocks=%b block_unit=%B' demo.sparse\ndf -T .\n)"
      }
    ]
  },
  {
    "id": "d06",
    "title": "用小规模并发读实验测量有效吞吐",
    "goal": "对固定输入做三档本机并发读取，验证每次实际读回的字节数，再对照历史样例区分性能上限和时延拐点。",
    "explain": "链路速率、端到端吞吐量和应用完成率常有差异。这里用同一批文件比较总耗时和打开延迟 P95。P95 使用最近秩定义，将测量值排序后取第 ceil(0.95×样本数) 个。",
    "boundary": "真实读取本地小文件，数据通常命中缓存。没有压测真实并行文件系统，固定的 8 路参考结果仅属于给定历史负载。",
    "deliverable": "提交两轮实测表和历史排名，分别写出可重复验证的现象与暂时缺少证据的推断。",
    "steps": [
      {
        "title": "生成 24 个可复现的样本",
        "why": "总量控制为 384 KiB，每个文件 16 KiB，内容由编号决定。重复运行会覆盖同名练习输入。",
        "expect": "输出 expected bytes 393216。样本只包含规则字节，没有科研原始数据。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d06\"\ncd \"$HOME/hpc-labs/d06\"\nmkdir -p data\npython3 - <<'PY'\nfrom pathlib import Path\nfor i in range(24):\n    Path('data/%02d.bin' % i).write_bytes(bytes([i]) * 16384)\nprint('expected bytes', 24 * 16384)\nPY\n)"
      },
      {
        "title": "测量 1、2、4 个并发线程",
        "why": "每个线程打开一个文件并检查完整内容。总耗时包含线程调度和校验，不能当作磁盘裸速。",
        "expect": "三行数据的第二列均为 393216。吞吐量随缓存与本机负载波动，增加线程数不一定提速。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d06\"\ncat > readbench.py <<'PY'\nfrom concurrent.futures import ThreadPoolExecutor\nfrom math import ceil\nfrom time import perf_counter as now\ndef read_one(i):\n    t = now()\n    with open('data/%02d.bin' % i, 'rb') as f:\n        opened = (now() - t) * 1000\n        data = f.read()\n    if data != bytes([i]) * 16384:\n        raise ValueError('bad sample %d' % i)\n    return len(data), opened\nprint('threads bytes MiB_per_s open_p95_ms')\nfor n in (1, 2, 4):\n    start = now()\n    with ThreadPoolExecutor(max_workers=n) as pool:\n        result = list(pool.map(read_one, range(24)))\n    elapsed = now() - start\n    total = sum(b for b, _ in result)\n    p95 = sorted(t for _, t in result)[ceil(0.95 * len(result)) - 1]\n    print(n, total, round(total / 2**20 / elapsed, 3), round(p95, 4))\nPY\npython3 readbench.py | tee bench.txt\n)"
      },
      {
        "title": "复测一次，再单独计算历史并发窗口",
        "why": "将两次实测保留在不同文件。历史数据固定为 120 份、每份 256 MiB，只用数字计算，无需创建 30 GiB 文件。",
        "expect": "历史排名第一行为 8 384.0 1.50 9，四列依次是并发、MiB/s、份/秒、打开 P95 毫秒。16 路时吞吐降到 307.2 MiB/s，P95 增至 85 毫秒。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d06\"\npython3 readbench.py | tee repeat.txt\ncat > history.txt <<'EOF'\n4 120 5\n8 80 9\n16 100 85\nEOF\nawk '{printf \"%d %.1f %.2f %d\\n\",$1,120*256/$2,120/$2,$3}' history.txt | sort -k2,2nr | tee ranking.txt\n)"
      },
      {
        "title": "确认两轮读完整，并判断是否继续扩并发",
        "why": "筛掉少读文件造成的虚假高吞吐。历史数据与本地数据分开判断。",
        "expect": "输出 PASS d06。历史样例可将 8 路作为下一轮复测起点，暂缓向 16 路扩大。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d06\"\nfor f in bench.txt repeat.txt; do\n  awk 'NR>1 && $2!=393216 {bad=1} END {exit (NR!=4 || bad)}' \"$f\"\ndone\ntest \"$(head -n 1 ranking.txt)\" = '8 384.0 1.50 9'\ngrep -qx '16 307.2 1.20 85' ranking.txt\necho 'PASS d06'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "程序报告 bad sample 或 FileNotFoundError",
        "fix": "核对文件名和大小，重做第 1 步恢复实验输入，再依次执行两轮测量。",
        "check": "(\ncd \"$HOME/hpc-labs/d06\" || exit 1\npwd\nls -ln data | head\npython3 -c \"from pathlib import Path; print(len(list(Path('data').glob('*.bin'))))\"\n)"
      },
      {
        "symptom": "两次排名相反，或 4 个线程比 1 个更慢",
        "fix": "小文件测量容易受缓存、线程启动和后台负载影响。固定相同文件、节点和程序，重复采样并记录离散程度。勿在共享系统主动清空整机缓存。",
        "check": "(\ncd \"$HOME/hpc-labs/d06\" || exit 1\ncat bench.txt repeat.txt\ndf -T data\n)"
      }
    ]
  },
  {
    "id": "d07",
    "title": "采样 Linux 接口计数，核算一次 RoCE 慢作业",
    "goal": "读取本机接口与计数器，区分管理通路与作业通路，复核样例中 60 秒的发送量、平均速率与线速占比。",
    "explain": "熟悉 HCIP 的你可以把接口计数器与队列统计关联起来。科研应用还要核对实际选用的传输库、HCA 端口、进程同步时刻和存储路径。本机采样与虚构 RoCE 记录必须分开。",
    "boundary": "仅查看本地回环和链路信息，不发起外部连接。没有模拟真实 RDMA 硬件、交换机配置或 PFC 帧。",
    "deliverable": "列出本机观测与 A/802 模拟窗口，写明两项竞争假设，并指出各自还缺少的观测。",
    "steps": [
      {
        "title": "查看实验环境中的本地接口",
        "why": "ip 读取当前 Linux 网络命名空间内的链路信息。回环设备 lo 在本机即可检查，不需要访问任何远端设备。",
        "expect": "至少能找到 lo。没有显示 RDMA 设备时，只能说明当前 Linux 环境没有暴露这些设备，不能推断物理集群卡型。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d07\"\ncd \"$HOME/hpc-labs/d07\"\nip -br link | tee interfaces.txt\nip -s link show dev lo\nif [[ -d /sys/class/infiniband ]]; then\n  ls -1 /sys/class/infiniband\nelse\n  echo 'No local InfiniBand class exposed'\nfi\n)"
      },
      {
        "title": "读取两次真实累计字节计数",
        "why": "用实际采样时长校正速率。实验不主动发送流量。若计数器回退，应舍弃该时间窗并核实设备重置。",
        "expect": "会得到起止计数和实际时间。没有本地流量时 bits_per_s 可以为 0，这与采样失败是两种情况。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d07\"\npython3 - <<'PY' | tee loopback.txt\nfrom pathlib import Path\nimport time\np = Path('/sys/class/net/lo/statistics/tx_bytes')\na = int(p.read_text())\nt = time.monotonic()\ntime.sleep(1)\nb = int(p.read_text())\ndt = time.monotonic() - t\nprint('start', a, 'end', b, 'seconds', round(dt, 3))\nif b < a:\n    print('counter reset')\nelse:\n    print('bits_per_s', round((b - a) * 8 / dt, 2))\nPY\n)"
      },
      {
        "title": "按业务端口关联同一时间窗的样例",
        "why": "列为作业、传输、接口、交换机端口、秒数、起止 GB、线速 Gb/s、前后打开延迟毫秒。GB 为十进制，换算成 Gb 只需乘 8。",
        "expect": "得到 A/802 RoCEv2 p1 E17 450 60 60 76。发送 450 GB，平均 60 Gb/s，达到线速的 60%，文件打开 P95 同期增加 76 毫秒。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d07\"\ncat > window.txt <<'EOF'\nA/802 RoCEv2 p1 E17 60 200 650 100 9 85\nEOF\nawk '{\n  if (NF!=10 || $7<$6 || $5<=0 || $8<=0) exit 2\n  bytesGB=$7-$6\n  rate=bytesGB*8/$5\n  print $1,$2,$3,$4,bytesGB,rate,100*rate/$8,$10-$9\n}' window.txt | tee path.txt\n)"
      },
      {
        "title": "注入一次计数回退，确认不会算出负吞吐量",
        "why": "故意把历史样例末值改为 10 GB，再检查该窗口能否被拒绝。实际计数与虚构分析分别验收。",
        "expect": "看到 DISCARD A/802 E17 和 PASS d07。原始 window.txt 保留不变。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d07\"\nawk '{$7=10; print}' window.txt > reset.txt\nawk '$7<$6 {print \"DISCARD\", $1, $4}' reset.txt | tee verdict.txt\ngrep -Eq '^lo[[:space:]]' interfaces.txt\ngrep -Eq '^(bits_per_s|counter reset)' loopback.txt\ngrep -qx 'A/802 RoCEv2 p1 E17 450 60 60 76' path.txt\ngrep -qx 'DISCARD A/802 E17' verdict.txt\necho 'PASS d07'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "本机 lo 速率为零，无法找到 p1 或 E17",
        "fix": "lo 是本机回环，p1 与 E17 来自虚构记录。目标没有实际暴露时保留未知状态，不要补造吞吐量。",
        "check": "(\ncd \"$HOME/hpc-labs/d07\" || exit 1\nip -br link\ncat loopback.txt window.txt\n)"
      },
      {
        "symptom": "管理网正常，但作业仍慢或计数出现回退",
        "fix": "回退样本应重新取基线。现场应分别核对 E17 同优先级的 ECN、PFC 和排队峰值，再对齐各进程到达同步点的时间与存储时延。管理网可达性无法验证 RoCE 数据路径。",
        "check": "(\ncd \"$HOME/hpc-labs/d07\" || exit 1\ncat path.txt reset.txt verdict.txt\nip -s link show dev lo\n)"
      }
    ]
  },
  {
    "id": "d08",
    "title": "把 BMC、内核与作业日志统一到一条时间线",
    "goal": "将无序的四条 UTC 和 UTC+8 事件转换成北京时间并排序，自动核对告警到故障的间隔。",
    "explain": "就像对齐交换机和路由器的 syslog，先把事件转换成带偏移量的绝对时间。BMC 单部件状态、机框汇总状态和计算作业结果属于不同层次，先后顺序只能提供调查线索。",
    "boundary": "只处理虚构的硬件日志，不登录带外管理口或读取生产主机的内核日志，也不改变系统时间。",
    "deliverable": "用 sorted.txt 和 gaps.txt 写一条首报，注明机柜 R2、槽位 U18、节点 A/c03、作业 A/802、已观察事实和待厂商核实的供电与 PCIe 映射。",
    "steps": [
      {
        "title": "核实本机时钟显示方式并建立样例",
        "why": "故意将虚构事件打乱顺序。每行保留时区偏移、机器、事件源与证据标识，避免丢失现场定位信息。",
        "expect": "本机当前时区可与样例不同，events.txt 应有 4 行。没有时区标识的现场日志需要先核实来源时区。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d08\"\ncd \"$HOME/hpc-labs/d08\"\ndate '+local %FT%T%:z'\ndate -u '+UTC %FT%TZ'\ncat > events.txt <<'EOF'\n2026-04-02T10:13:00+08:00 A/c03 JOB A/802_EXIT\n2026-04-02T02:10:01+00:00 A/c03 BMC Chassis_Warning\n2026-04-02T10:12:14+08:00 A/c03 KERNEL PCIe_FATAL_0000:41:00.0\n2026-04-02T02:10:00+00:00 A/c03 BMC PSU2_Critical\nEOF\nwc -l events.txt\n)"
      },
      {
        "title": "标准化并按绝对时间排序",
        "why": "使用 Python 的带时区 datetime 对象排序。主动拒绝没有时区的时间戳，避免按终端所在时区默默解释。",
        "expect": "四行均以 +08:00 表示时区，依次为 10:10:00、10:10:01、10:12:14 和 10:13:00。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d08\"\ncat > timeline.py <<'PY'\nfrom datetime import datetime, timezone, timedelta\nfrom pathlib import Path\nimport sys\nchina = timezone(timedelta(hours=8))\nevents = []\nfor line in Path(sys.argv[1]).read_text().splitlines():\n    stamp, node, src, event = line.split()\n    t = datetime.fromisoformat(stamp)\n    if t.tzinfo is None:\n        raise ValueError('missing timezone')\n    events.append((t, node, src, event))\nfor t, node, src, event in sorted(events):\n    print(t.astimezone(china).isoformat(), node, src, event)\nPY\npython3 timeline.py events.txt | tee sorted.txt\n)"
      },
      {
        "title": "按事件名求差，复现时区缺失错误",
        "why": "通过部件、PCIe 地址和作业号定位时间点。另建一条缺失偏移量的错误输入，验证程序会拒绝它。",
        "expect": "前一间隔 134 秒，后一间隔 46 秒。最后一行 ValueError: missing timezone 是预期的拒绝结果，原文件没有变化。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d08\"\npython3 - <<'PY' | tee gaps.txt\nfrom datetime import datetime\ntimes = {}\nfor row in open('sorted.txt'):\n    t, node, source, event = row.split()\n    times[event] = datetime.fromisoformat(t)\npower = times['PSU2_Critical']\npcie = times['PCIe_FATAL_0000:41:00.0']\njob = times['A/802_EXIT']\nprint('power_to_pcie', int((pcie-power).total_seconds()))\nprint('pcie_to_job', int((job-pcie).total_seconds()))\nPY\nsed '1s/+08:00//' events.txt > bad.txt\nif python3 timeline.py bad.txt 2> bad.err; then\n  echo 'unexpected acceptance'\n  exit 1\nfi\ngrep 'ValueError: missing timezone' bad.err\n)"
      },
      {
        "title": "检查事件顺序及拒绝记录",
        "why": "将有原始时间依据的事实和需要厂商确认的原因分开。",
        "expect": "确认第一条为电源模块告警、最后一条为作业退出，出现 PASS d08。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d08\"\ntest \"$(wc -l < sorted.txt)\" -eq 4\nhead -n 1 sorted.txt | grep -F '10:10:00+08:00 A/c03 BMC PSU2_Critical'\ntail -n 1 sorted.txt | grep -F '10:13:00+08:00 A/c03 JOB A/802_EXIT'\ngrep -qx 'power_to_pcie 134' gaps.txt\ngrep -qx 'pcie_to_job 46' gaps.txt\ngrep -q 'missing timezone' bad.err\necho 'PASS d08'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "第一条告警时间相差整整八小时",
        "fix": "确认源记录标的是 +00:00 还是 +08:00。对同一时间只做一次转换，已标北京时间的记录无需再加八小时。",
        "check": "(\ncd \"$HOME/hpc-labs/d08\" || exit 1\ndate -u\nhead -n 4 events.txt\nhead -n 4 sorted.txt\n)"
      },
      {
        "symptom": "正常输入也提示 missing timezone 或 KeyError",
        "fix": "对照第一步按原样恢复 events.txt。只有故障样例 bad.txt 故意缺失偏移量。真实工单中缺时区或事件标识要联系日志来源确认，不能猜测补值。",
        "check": "(\ncd \"$HOME/hpc-labs/d08\" || exit 1\nnl -ba events.txt\ncat bad.err\n)"
      }
    ]
  },
  {
    "id": "d09",
    "title": "用 Linux 脚本回放监控告警与样本缺失",
    "goal": "区分零值和未采到值，按分钟回放持续 5 分钟的告警条件，再核对 10 分钟无样本查询。",
    "explain": "告警持续时间类似网络故障检测中的保持定时器。up 为 0 表示此次抓取失败。时间窗口内根本没有样本时，需要单独检查目标存在性。这里只回放固定规则的判定条件，不模拟 Prometheus 引擎的完整查询行为。",
    "boundary": "执行真实 Python 和 awk 命令，监控源为本地固定样本。未安装或查询 Prometheus，未覆盖标签变更、陈旧标记或 rate 的外推算法。",
    "deliverable": "附上两条 10:05 结果并解释差异，再写明如何区分失败、窗口缺失与正常抓取。",
    "steps": [
      {
        "title": "准备按分钟排列的采集表",
        "why": "c03 连续失败，c08 在边界恢复，c09 的 NA 表示无样本。另用一列保存 c09 在当前窗口内实际可见的样本数。",
        "expect": "共 6 行，c03 抓取失败 6 次。首尾间隔只有 5 分钟，不能把样本数当作经过的分钟数。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d09\"\ncd \"$HOME/hpc-labs/d09\"\ncat > samples.txt <<'EOF'\n10:00 0 0 NA 0\n10:01 0 0 NA 0\n10:02 0 0 NA 0\n10:03 0 0 NA 0\n10:04 0 0 NA 0\n10:05 0 1 NA 0\nEOF\nnl -ba samples.txt\nawk '$2==0 {n++} END {print \"c03 failed scrapes\", n}' samples.txt\n)"
      },
      {
        "title": "编写一个带等待状态的最小规则回放器",
        "why": "每个节点分别记下首次为零的时间，恢复为 1 时清除等待状态。c09 的 10 分钟窗口额外提供已知观测数，不从 6 行数据外推。",
        "expect": "10:00 到 10:04 两个故障节点均为 pending。10:05 首列状态为 firing，次列为 ok，c09 为 absent。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d09\"\ncat > replay.py <<'PY'\nimport sys\nfrom datetime import datetime\nsince = {}\ndef state(node, value, now):\n    if value == '1':\n        since.pop(node, None)\n        return 'ok'\n    if value != '0':\n        raise ValueError('expected 0 or 1')\n    start = since.setdefault(node, now)\n    return 'firing' if (now-start).total_seconds() >= 300 else 'pending'\nfor row in open(sys.argv[1]):\n    stamp, a, b, missing, cnt = row.split()\n    now = datetime.strptime(stamp, '%H:%M')\n    c = 'absent' if missing == 'NA' and int(cnt) == 0 else 'present'\n    print(stamp, state('c03', a, now), state('c08', b, now), c)\nPY\npython3 replay.py samples.txt | tee states.txt\n)"
      },
      {
        "title": "改变边界条件和滚动窗口样本数",
        "why": "让 c08 在 10:05 仍为零。另假设 c09 在 09:59 有一条历史样本，这条记录在 10:00 至 10:05 的每个十分钟窗口中都还有效。比较两种规则。",
        "expect": "原表末行是 10:05 firing ok absent，改动版末行是 10:05 firing firing present。present 在这里只表示窗口仍有样本，当前采集仍可能缺失。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d09\"\nawk '$1==\"10:05\" {$3=0} {$5=1; print}' samples.txt > changed.txt\npython3 replay.py changed.txt | tee changed-states.txt\ntail -n 1 states.txt\ntail -n 1 changed-states.txt\n)"
      },
      {
        "title": "断言首次触发时刻及缺失条件",
        "why": "将两份输出同 PromQL 的 up == 0 和 absent_over_time 对照。若计算累计接收字节对应的速率，单位应为字节每秒，再乘 8 才是比特每秒。",
        "expect": "示例速率 250000 B/s 对应 2000000 bit/s。两组边界条件均正确后输出 PASS d09。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d09\"\ntest \"$(grep -c 'pending pending' states.txt)\" -eq 5\ntest \"$(grep -c 'firing' states.txt)\" -eq 1\ngrep -qx '10:05 firing ok absent' states.txt\ngrep -qx '10:05 firing firing present' changed-states.txt\nawk 'BEGIN {print \"example bit/s\", 250000*8}'\necho 'PASS d09'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "10:04 就出现 firing，或恢复时仍报错",
        "fix": "核对首次失败时间是否以实际时间差计算。若从第一个样本就累计一分钟，会过早告警。恢复时应清除该节点的等待起点。",
        "check": "(\ncd \"$HOME/hpc-labs/d09\" || exit 1\npaste samples.txt states.txt\ngrep -nE '300|pop' replay.py\n)"
      },
      {
        "symptom": "缺样本节点也被判为抓取失败",
        "fix": "请保持 NA 与数字 0 分离。实际平台还需核对目标发现、标签是否变化和单独的缺样本规则。所给窗口计数只是演练输入。",
        "check": "(\ncd \"$HOME/hpc-labs/d09\" || exit 1\nawk '{print $1,$4,$5}' samples.txt\ntail -n 1 changed-states.txt\n)"
      }
    ]
  },
  {
    "id": "d10",
    "title": "用实时 Slurm 快照与虚构事件完成巡检交接",
    "goal": "采集本地服务只读状态，生成按集群与节点区分的巡检表，处理缺失值并验证一次恢复假设。",
    "explain": "同名交换机要加站点标识，同名节点也要带集群名。采集、分类、汇总分层保存，交接时能够回查数据来源。先截取本机实时证据，再用虚构 A、B 两组案例测试巡检逻辑。",
    "boundary": "实时快照只来自本机。A、B 事件和修改后的恢复状态都是虚构数据。校验和可帮助发现文件变化，不能单独证明采集来源可信。",
    "deliverable": "交接 live.txt、checks.csv、report.txt 与 evidence.sha256，另写一条模拟升级通知，列出 A/c03、A/c09 的下一步、责任方和更新时间。",
    "steps": [
      {
        "title": "采集带 UTC 时间戳的本机快照",
        "why": "把控制器响应、节点状态和家目录容量保存在同一个文件。只读取本机实验集群状态，不对节点执行变更。",
        "expect": "看到时间、主机、控制器响应、一个或多个节点，以及练习目录所在挂载点。节点显示 idle 或 allocated 取决于其他练习。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\nmkdir -p \"$HOME/hpc-labs/d10\"\ncd \"$HOME/hpc-labs/d10\"\n{\n  date -u '+%FT%TZ'\n  hostname\n  scontrol ping\n  sinfo -N -h -o '%N %T %P'\n  df -PT .\n} > live.txt\ncat live.txt\n)"
      },
      {
        "title": "建立跨集群事件原始表",
        "why": "A/c03 与 B/c03 分开记录，A/c09 的 Up 留空。对照第 8 天的硬件事件和第 9 天的缺样本情况。",
        "expect": "六个唯一的集群/节点组合，每个出现一次。只按 c03 聚合会混淆两个独立对象。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d10\"\ncat > checks.csv <<'EOF'\nCluster,Node,Up,Event\nA,c03,0,PCIE_FATAL\nA,c08,1,IO_SLOW\nA,c09,,NONE\nB,c03,1,NONE\nB,c08,0,NONE\nB,c09,1,NONE\nEOF\nawk -F, 'NR>1 {print $1 \"/\" $2}' checks.csv | sort | uniq -c\n)"
      },
      {
        "title": "给事件分级并导出摘要",
        "why": "优先保留明确的致命硬件事件，其次识别未知和抓取失败。脚本拒绝重复键，避免多算。",
        "expect": "escalate、unknown、scrape_failed、follow_up 各 1，ok 为 2。A/c03 应升级，B/c03 正常。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d10\"\ncat > inspect_nodes.py <<'PY'\nimport csv, sys\nfrom collections import Counter\nseen = set()\ncounts = Counter()\nwith open(sys.argv[1], newline='') as fh:\n    for row in csv.DictReader(fh):\n        key = row['Cluster'] + '/' + row['Node']\n        if key in seen:\n            raise ValueError('duplicate ' + key)\n        seen.add(key)\n        up, event = row['Up'], row['Event']\n        if event == 'PCIE_FATAL': state = 'escalate'\n        elif up not in ('0','1'): state = 'unknown'\n        elif up == '0': state = 'scrape_failed'\n        elif event != 'NONE': state = 'follow_up'\n        else: state = 'ok'\n        print(key, state, event)\n        counts[state] += 1\nfor state in ('escalate','unknown','scrape_failed','follow_up','ok'):\n    print('count', state, counts[state])\nPY\npython3 inspect_nodes.py checks.csv | tee report.txt\n)"
      },
      {
        "title": "仅改变一条样例记录，做回归验证",
        "why": "向另一个文件写入假设恢复的 c09 数据，保留原始 CSV。验证正常数增加、未知数减少，原来的致命事件不受影响。",
        "expect": "修改后 ok 变为 3，unknown 变为 0。三个交接文件的校验结果均成功，最后出现 PASS d10。",
        "code": "(\nset -euo pipefail\numask 077\nexport LC_ALL=C\ncd \"$HOME/hpc-labs/d10\"\nsed 's/^A,c09,,NONE$/A,c09,1,NONE/' checks.csv > whatif.csv\npython3 inspect_nodes.py whatif.csv | tee whatif.txt\ngrep -qw UP live.txt\ntest \"$(grep -c '^[AB]/' report.txt)\" -eq 6\nfor flag in escalate unknown scrape_failed follow_up; do\n  grep -qx \"count $flag 1\" report.txt\ndone\ngrep -qx 'count ok 2' report.txt\ngrep -qx 'count unknown 0' whatif.txt\ngrep -qx 'count ok 3' whatif.txt\ngrep -qx 'A/c03 escalate PCIE_FATAL' whatif.txt\ngrep -qx 'B/c03 ok NONE' whatif.txt\nsha256sum live.txt checks.csv report.txt > evidence.sha256\nsha256sum -c evidence.sha256\necho 'PASS d10'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "脚本报 duplicate 或汇总数量不对",
        "fix": "检查 CSV 是否重复导入或把同名节点错误合并。恢复第 2 步输入后重新计算。实际环境还须按时间和采集批次区分记录。",
        "check": "(\ncd \"$HOME/hpc-labs/d10\" || exit 1\nawk -F, 'NR>1 {print $1 \"/\" $2}' checks.csv | sort | uniq -c\nnl -ba checks.csv\n)"
      },
      {
        "symptom": "sha256sum 提示内容变化或没有检测到控制器 UP",
        "fix": "先保留前次证据，核对快照时间和文件是否被覆盖。控制器异常时回到环境页排查。确认原因后重新完成本日训练，避免对来源不明的文件直接重建校验记录。",
        "check": "(\ncd \"$HOME/hpc-labs/d10\" || exit 1\ncat live.txt\nsha256sum -c evidence.sha256\nscontrol ping\n)"
      }
    ]
  },
  {
    "id": "d11",
    "title": "交付一份经过数值验收的批作业",
    "goal": "生成第一份 sbatch 脚本，读出真实作业编号，用退出状态和已知和数双重验收。",
    "explain": "从控制面、执行面和文件路径三处采证。scontrol ping 只测试调度控制器，sinfo 描述节点和分区，真正运行的脚本还要回写当前目录。每一段命令都在子 Shell 内运行，出错会停止这一段，不会关掉当前终端。请先完成上一步再继续。",
    "boundary": "使用实验集群真正提交 CPU 作业。节点名由本机配置决定，同机模拟不会验证跨主机共享存储。",
    "deliverable": "记录实际编号、节点、退出码、求和结果与两个日志路径，画出登录端到文件目录的完整路径。",
    "steps": [
      {
        "title": "确认提交身份和可用分区",
        "why": "普通 Linux 身份随任务进入执行节点。分区名后的星号表示默认分区，先核实它能否接受任务。",
        "expect": "看到当前用户、命令路径和控制器 UP。找出默认分区、节点名和 CPU 数。节点应有可调度资源。如果全为 down 或 drain，先看排障。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d11\"\ncd \"$HOME/hpc-labs/d11\"\nid\ncommand -v sbatch squeue sinfo scontrol python3\nscontrol ping\nsinfo -N -o '%N %P %c %T'\npwd\n)"
      },
      {
        "title": "手写脚本与断言",
        "why": "首行指定解释器。#SBATCH 指令放在脚本第一条执行语句之前，%j 会被真实作业号替换。引号包住 BATCH，变量留到计算端再展开。",
        "expect": "bash -n 语法检查成功时没有额外输出。检查脚本中的 $SLURM_JOB_ID 仍是变量名，输出和错误分别写入 .out 和 .err。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d11\"\ncd \"$HOME/hpc-labs/d11\"\ncat > sum.sbatch <<'BATCH'\n#!/bin/bash\n#SBATCH --job-name=d11-sum\n#SBATCH --ntasks=1\n#SBATCH --time=00:02:00\n#SBATCH --output=sum-%j.out\n#SBATCH --error=sum-%j.err\nset -eu\necho \"job=$SLURM_JOB_ID\"\necho \"node=$SLURM_JOB_NODELIST\"\necho \"user=$(id -un)\"\npython3 - <<'PY'\ntotal = sum(range(1, 101))\nprint(\"total=\" + str(total))\nif total != 5050:\n    raise SystemExit(7)\nPY\nBATCH\nbash -n sum.sbatch\nhead -n 9 sum.sbatch\n)"
      },
      {
        "title": "递交并记录退出结果",
        "why": "--parsable 返回便于处理的编号，可能还带分号及集群名。--wait 等待执行完毕。即使执行失败，也先保存本次编号用于排查。",
        "expect": "出现正整数作业号和 rc=0。等待数秒正常。提交命令失败、作业失败或等待中断都需要核对本次编号与日志。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d11\"\ncd \"$HOME/hpc-labs/d11\"\nrc=0\nref=$(sbatch --parsable --wait sum.sbatch) || rc=$?\njid=${ref%%;*}\nprintf 'job=%s rc=%s\\n' \"$jid\" \"$rc\"\nprintf '%s\\n' \"$jid\" > last.id\nprintf '%s\\n' \"$rc\" > last.rc\n[[ $jid =~ ^[0-9]+$ ]]\ntest \"$rc\" -eq 0\n)"
      },
      {
        "title": "用提交侧记录交叉验证",
        "why": "逐项比对编号、身份、计算结果和退出码。短作业可能早已从 squeue 消失，保留输出可继续核对。",
        "expect": "输出中应有实际执行节点、同一个作业号、当前用户名和 total=5050。部分行因 grep 校验会显示两次，最后为 PASS d11。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d11\"\ncd \"$HOME/hpc-labs/d11\"\njid=$(cat last.id)\n[[ $jid =~ ^[0-9]+$ ]]\ntest \"$(cat last.rc)\" = 0\ncat \"sum-$jid.out\"\ngrep -Fx \"job=$jid\" \"sum-$jid.out\"\ngrep -Fx \"user=$(id -un)\" \"sum-$jid.out\"\ngrep -Fx 'total=5050' \"sum-$jid.out\"\nsqueue -u \"$(id -un)\" -o '%.12i %.15j %.10T %R'\nprintf '%s\\n' 'PASS d11'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "控制器不通，或一直等不到运行",
        "fix": "先回到环境页核对本地实验服务。若仅节点不可用，记录节点和 Reason。若显示 Resources，先等待现有实验结束。中断 --wait 不一定会取消已提交的作业。",
        "check": "(cd \"$HOME/hpc-labs/d11\" && {\nscontrol ping\nsinfo -R\nsqueue -u \"$(id -un)\" -o '%i %j %T %R'\n})"
      },
      {
        "symptom": "退出码非零或结果不等于 5050",
        "fix": "若退出码为 7，核对 range 的右端点 101 是否被改成 100。若看不到日志，先确认提交目录可写且计算节点可见。保留失败记录，修正后只重跑提交和验证两步。",
        "check": "(cd \"$HOME/hpc-labs/d11\" && {\ncat last.id last.rc\njid=$(cat last.id)\ncat \"sum-$jid.err\" \"sum-$jid.out\"\nnl -ba sum.sbatch\n})"
      }
    ]
  },
  {
    "id": "d12",
    "title": "制造一次可解释的排队，再恢复执行",
    "goal": "提交自己暂缓启动的作业，查明等待原因并释放，比较真实状态与虚构回填窗口。",
    "explain": "像排查队列调度一样，先分清准入、挂起和资源不足。用户主动挂起会阻止调度，优先级再高也不能自动解除。回填能否启动还取决于资源形状、时限和保留窗口。",
    "boundary": "挂起和释放作用于练习者自行提交的短作业。卡数与回填窗口是虚构数据，不改变调度策略，也不承诺实际启动时刻。",
    "deliverable": "保存 pending.txt、held.txt 和作业日志，解释用户挂起与资源等待的差别。",
    "steps": [
      {
        "title": "读取本机调度策略",
        "why": "记录实际调度插件和优先级插件，先确定站点是否可能做回填。",
        "expect": "通常可看到 SchedulerType 和 PriorityType 两行。若调度器没有使用 sched/backfill，最后的回填推算仍只用于离线比较。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d12\"\ncd \"$HOME/hpc-labs/d12\"\nscontrol show config > config.txt\ngrep -E '^[[:space:]]*(SchedulerType|PriorityType)[[:space:]]*=' config.txt\nsinfo -o '%P %a %l %D %T'\n)"
      },
      {
        "title": "在同一段命令内挂起、取证、释放",
        "why": "--hold 让这一个新任务停在等待态。先把队列和任务细节保存到本地，再仅释放刚取得的编号。EXIT 陷阱用于意外退出时尝试释放。",
        "expect": "队列会出现 PENDING，常见原因为 JobHeldUser，优先级可能显示为 0。最后显示 released 与本次编号。挂起原因的措辞因版本而异。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d12\"\ncd \"$HOME/hpc-labs/d12\"\nref=$(sbatch --parsable --hold -J d12-hold -t 00:01:00 -o 'held-%j.log' --wrap='echo \"finished $SLURM_JOB_ID\"')\njid=${ref%%;*}\n[[ $jid =~ ^[0-9]+$ ]]\ntrap 'scontrol release \"$jid\" || true' EXIT\nprintf '%s\\n' \"$jid\" > last.id\nsqueue -j \"$jid\" -o '%i %T %P %l %r' | tee pending.txt\nscontrol show job \"$jid\" > held.txt\ngrep -E 'JobState=|Priority=|TimeLimit=' held.txt\nscontrol release \"$jid\"\ntrap - EXIT\necho \"released $jid\"\n)"
      },
      {
        "title": "观察解除后是否真正产出",
        "why": "释放只表示允许参与调度。每两秒检查一次本地输出，最多等一分钟，不反复向控制器发送请求。",
        "expect": "出现 finished 和同一编号。已经完成的任务通常不再出现在 squeue，旧的 held.txt 保留了排队证据。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d12\"\ncd \"$HOME/hpc-labs/d12\"\njid=$(cat last.id)\n[[ $jid =~ ^[0-9]+$ ]]\ngrep -F 'JobState=PENDING' held.txt\nfor i in {1..30}; do\n  if grep -qx \"finished $jid\" \"held-$jid.log\" 2>/dev/null; then break; fi\n  sleep 2\ndone\ngrep -Fx \"finished $jid\" \"held-$jid.log\"\nsqueue -u \"$(id -un)\" -o '%i %T %r'\n)"
      },
      {
        "title": "计算哪些任务有资格填入空档",
        "why": "给定空闲 2 张卡、40 分钟窗口。对每份请求独立判断卡数与时间两个条件，避免把先到先得当作唯一排序规则。",
        "expect": "B 有 15 分钟余量，C 超出 20 分钟，C-short 有 10 分钟余量。它们是分别尝试的情形，最后看到 PASS d12。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d12\"\ncd \"$HOME/hpc-labs/d12\"\njid=$(cat last.id)\ngrep -Fx \"finished $jid\" \"held-$jid.log\"\npython3 - <<'PY'\nrequests = [('B', 2, 25), ('C', 1, 60), ('C-short', 1, 30)]\nfit = []\nfor name, cards, limit in requests:\n    allowed = cards <= 2 and limit <= 40\n    print(name, \"fits\" if allowed else \"wait\", \"margin_min\", 40-limit)\n    if allowed:\n        fit.append(name)\nassert fit == ['B', 'C-short']\nPY\nprintf '%s\\n' 'PASS d12'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "中途关掉终端后仍有挂起任务",
        "fix": "只在编号、本人身份、名称 d12-hold 与用户主动挂起原因全部对应时，在当前目录执行 scontrol release \"$(cat last.id)\"，随后重做第三步。若是管理员挂起，请保留信息并联系维护方。",
        "check": "(cd \"$HOME/hpc-labs/d12\" && {\njid=$(cat last.id)\nscontrol show job \"$jid\"\nsqueue -u \"$(id -un)\" -o '%i %j %T %r'\n})"
      },
      {
        "symptom": "释放成功但没有日志",
        "fix": "若等待原因变为 Resources 或 Priority，释放已经生效，需要等调度。若队列为空，检查输出位置和写权限，别直接提交第二份。",
        "check": "(cd \"$HOME/hpc-labs/d12\" && {\nsinfo -R\nsqueue -u \"$(id -un)\" -o '%i %T %l %R'\nls -l held*\n})"
      }
    ]
  },
  {
    "id": "d13",
    "title": "运行六项作业数组，修复后只补跑一项",
    "goal": "让索引 4 可控失败，保存各项日志，再仅提交这一项并确认另五项无需重算。",
    "explain": "数组主编号像同一批业务的标识，索引像区分样本的子编号。%A 和 %a 组合可防止数组内不同任务写入同一文件。并发上限只约束同时运行数量，实际并发仍受可用资源限制。",
    "boundary": "真实 Slurm 数组使用 6 个极短的 CPU 任务和 1 个补跑任务。输入全部是本地创建的虚构数字。",
    "deliverable": "整理七个日志名和最终的六项来源表，说明为什么新作业号不能替代原数组的依赖凭证。",
    "steps": [
      {
        "title": "创建六份可复现的虚构样例",
        "why": "每个输入文件只存一个小整数，特意把第四份改成无效文本。脚本先验证格式，再计算平方。",
        "expect": "按序显示 1、2、3、invalid、5、6。脚本中的退出码 4 是本课主动约定的输入错误。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d13\"\ncd \"$HOME/hpc-labs/d13\"\nmkdir -p samples\nfor i in {1..6}; do printf '%s\\n' \"$i\" > \"samples/$i.txt\"; done\nprintf '%s\\n' invalid > samples/4.txt\ncat > sample.sbatch <<'BATCH'\n#!/bin/bash\n#SBATCH --job-name=d13-array\n#SBATCH --time=00:01:00\n#SBATCH --output=slurm-%A_%a.out\nset -eu\ni=$SLURM_ARRAY_TASK_ID\nv=$(cat \"samples/$i.txt\")\nif [[ $v =~ ^[0-9]+$ ]]; then\n  printf 'sub-%02d OK %d\\n' \"$i\" \"$((v*v))\"\nelse\n  printf 'sub-%02d BAD_INPUT\\n' \"$i\"\n  exit 4\nfi\nBATCH\nbash -n sample.sbatch\ncat samples/*.txt\n)"
      },
      {
        "title": "提交数组并捕获预期失败",
        "why": "--array=1-6%2 请求六项，最多同时跑两项。--wait 会等到整个数组结束。本轮预期非零，显式保留退出码，不把其他错误当作成功。",
        "expect": "看到六份独立输出，第四份为 BAD_INPUT，数组返回 4。部分版本会同时向终端报告失败元素，这是刻意注入的故障。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d13\"\ncd \"$HOME/hpc-labs/d13\"\nrc=0\nref=$(sbatch --wait --parsable --array=1-6%2 sample.sbatch) || rc=$?\nbase=${ref%%;*}\n[[ $base =~ ^[0-9]+$ ]]\nprintf '%s\\n' \"$base\" > first.id\necho \"array=$base rc=$rc\"\nfor i in {1..6}; do\n  file=\"slurm-${base}_$i.out\"\n  printf '%s  ' \"$file\"\n  cat \"$file\"\ndone\ntest \"$rc\" -eq 4\ngrep -Fx 'sub-04 BAD_INPUT' \"slurm-${base}_4.out\"\n)"
      },
      {
        "title": "只修复第四项",
        "why": "先复核问题文本，再修正该样本。新数组另有主编号，保留旧日志作为失败前后的对照。",
        "expect": "新的主编号与第一次不同，日志应为 sub-04 OK 16。单项补跑不会自动改写旧依赖关系。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d13\"\ncd \"$HOME/hpc-labs/d13\"\nbase=$(cat first.id)\ngrep -Fx 'sub-04 BAD_INPUT' \"slurm-${base}_4.out\"\ncat samples/4.txt\nprintf '4\\n' > samples/4.txt\nretry=$(sbatch --wait --parsable --array=4 sample.sbatch)\nretry=${retry%%;*}\n[[ $retry =~ ^[0-9]+$ ]]\ntest \"$retry\" != \"$base\"\nprintf '%s\\n' \"$retry\" > retry.id\ncat \"slurm-${retry}_4.out\"\n)"
      },
      {
        "title": "合并六项成功结果",
        "why": "对 1、2、3、5、6 使用第一次输出，只有 4 使用补跑结果，逐条校验索引和运算值。",
        "expect": "得到六行通过核验的结果和 PASS d13，第四行使用补跑编号。保留初次六份和补跑一份共七份日志。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d13\"\ncd \"$HOME/hpc-labs/d13\"\npython3 - <<'PY'\nfrom pathlib import Path\nbase, retry = [Path(f).read_text().strip() for f in ('first.id','retry.id')]\nassert base.isdigit() and retry.isdigit() and base != retry\nassert len(list(Path('.').glob('slurm-'+base+'_*.out'))) == 6\nassert len(list(Path('.').glob('slurm-'+retry+'_*.out'))) == 1\nassert 'BAD_INPUT' in Path(f'slurm-{base}_4.out').read_text()\nfor i in range(1,7):\n    aid = retry if i == 4 else base\n    path = Path(f'slurm-{aid}_{i}.out')\n    expected = f'sub-{i:02} OK {i*i}'\n    assert expected in path.read_text().splitlines(), path\n    print(path, expected)\nPY\nprintf '%s\\n' 'PASS d13'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "提交被拒绝，未返回数组主编号",
        "fix": "确认最大允许索引覆盖 6，且分区可用。如果站点禁用数组，记录限制，请维护方确认实验配置，勿自行改全局限制。",
        "check": "(cd \"$HOME/hpc-labs/d13\" && {\nscontrol show config | grep -E 'MaxArraySize|SchedulerParameters'\nsinfo -o '%P %a %l %T'\nbash -n sample.sbatch\n})"
      },
      {
        "symptom": "补跑仍失败，或者结果和样本对不上",
        "fix": "样例 4 应只含数字 4 和换行。若行末有 ^M，按第三步重新生成该文件。确认取的是新编号对应的 _4.out。原数组失败后，afterok 和 aftercorr 下游依赖须另行核对。",
        "check": "(cd \"$HOME/hpc-labs/d13\" && {\ncat first.id retry.id\nnl -ba sample.sbatch\ncat -A samples/4.txt\nls -lt slurm-*.out | head -n 10\n})"
      }
    ]
  },
  {
    "id": "d14",
    "title": "在计算节点测量进程 CPU 时间与内存峰值",
    "goal": "用同一段小计算对比纯计算与额外等待，分开记录墙钟时间、进程 CPU 时间及进程峰值内存。",
    "explain": "接口占用率要说明时间窗口。在程序内，墙钟时间包括休眠，CPU 时间只累计该进程实际消耗的处理器时间。进程峰值 RSS 来自 Linux 资源统计，不等于整个 Slurm 作业的内存总峰值。",
    "boundary": "运行的是小型单进程任务。没有制造内存溢出或用本地进程统计替代正式计费。",
    "deliverable": "提交两行实测值和两行模拟历史值，写清采样范围、分配 CPU 时、利用率与不可推断的指标。",
    "steps": [
      {
        "title": "准备测量程序",
        "why": "用 Python 标准库读单个进程指标，固定申请一个任务和一个 CPU。第二轮只增加 0.4 秒休眠，避免用大内存触发故障。",
        "expect": "语法检查无报错。peak_KiB 是同一进程从启动到采样时的最高值，第二轮可能与第一轮相同。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d14\"\ncd \"$HOME/hpc-labs/d14\"\ncat > measure.py <<'PY'\nimport csv, os, resource, time\nprint('job', os.environ['SLURM_JOB_ID'], 'nodes', os.environ['SLURM_JOB_NODELIST'])\nwith open('metrics.csv', 'w', newline='') as fh:\n    w = csv.writer(fh)\n    w.writerow(['phase','value','wall_s','cpu_s','peak_KiB'])\n    for phase, wait in [('compute',0),('with_wait',0.4)]:\n        w0, c0 = time.monotonic(), time.process_time()\n        value = sum(i*i for i in range(1,50001))\n        if wait:\n            time.sleep(wait)\n        cpu, wall = time.process_time()-c0, time.monotonic()-w0\n        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss\n        w.writerow([phase,value,wall,cpu,peak])\nPY\npython3 -m py_compile measure.py\n)"
      },
      {
        "title": "在真实 CPU 分配内采集",
        "why": "srun 申请一个单任务步骤并等待返回。--cpus-per-task=1 将本实验的分配 CPU 数设为 1。",
        "expect": "第一行含 Slurm 作业编号与节点名。CSV 有两个数据行，数值结果相同，with_wait 的墙钟时长至少约 0.4 秒。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d14\"\ncd \"$HOME/hpc-labs/d14\"\nsrun --ntasks=1 --cpus-per-task=1 --time=00:02:00 python3 measure.py </dev/null\ncat metrics.csv\n)"
      },
      {
        "title": "检查数值与单位，再复算历史配置",
        "why": "只对进程测量窗口估算占用比例。随后对虚构的两行完整作业历史另算分配量，区分两种证据口径。",
        "expect": "进程百分比随主机负载波动，无需与示例完全一致。两组历史值依次为 8 CPU 时、20% 和 2.2 CPU 时、75%，节约 5.8 CPU 时，最后为 PASS d14。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d14\"\ncd \"$HOME/hpc-labs/d14\"\npython3 - <<'PY'\nimport csv\nwith open('metrics.csv', newline='') as fh:\n    rows = list(csv.DictReader(fh))\nassert [r['phase'] for r in rows] == ['compute', 'with_wait']\nassert {int(r['value']) for r in rows} == {50000*50001*100001//6}\nfor r in rows:\n    wall, cpu = float(r['wall_s']), float(r['cpu_s'])\n    assert wall > 0 and cpu >= 0 and int(r['peak_KiB']) > 0\n    print(r['phase'], 'approx_cpu_pct', round(cpu/wall*100, 1),\n          'peak_MiB', round(int(r['peak_KiB'])/1024, 2))\nassert float(rows[1]['wall_s']) >= 0.39\nhours = []\nfor cpus, minutes, busy in [(16,30,96),(4,33,99)]:\n    hours.append(cpus*minutes/60)\n    print('case', cpus, 'CPU_h', hours[-1], 'busy_pct', 100*busy/(cpus*minutes))\nassert round(hours[0]-hours[1], 1) == 5.8\nPY\nprintf '%s\\n' 'PASS d14'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "看不到作业号或提示缺少 SLURM_JOB_ID",
        "fix": "确认执行的是第二步的 srun，而非在登录终端直接运行 Python。若控制器正常而 srun 卡住，在第二个终端查本人的排队原因并检查节点状态。",
        "check": "(cd \"$HOME/hpc-labs/d14\" && {\ncommand -v srun\nscontrol ping\nsinfo -N -o '%N %P %c %T'\n})"
      },
      {
        "symptom": "采样值与预想不符，或两轮的 RSS 完全相同",
        "fix": "先看计算结果是否相同，再确认休眠没有被删掉。ru_maxrss 是历史峰值，两个阶段共用一个进程，数值相同很常见。排查真实 OOM 另需作业级限制与事件证据。",
        "check": "(cd \"$HOME/hpc-labs/d14\" && {\ncat metrics.csv\nhead -n 20 measure.py\n})"
      }
    ]
  },
  {
    "id": "d15",
    "title": "用 srun 观察真实任务编号和线程预算",
    "goal": "启动两个独立任务，核实全局和节点内编号，发现与修正线程预算超配。",
    "explain": "路由表决定流量去向，任务分布决定进程在哪个节点启动。Slurm 的任务编号、每任务申请 CPU 数和 OpenMP 线程数属于不同层。先采集调度器提供的环境，再决定并行程序如何配置。",
    "boundary": "两个真实 Slurm 进程只打印环境。未调用 MPI 集体通信或 OpenMP 并行区，无法验证跨机带宽和真实线程绑定。",
    "deliverable": "画出两轮作业的节点序号、本地编号和全局编号关系，注明超配倍率及修正参数。",
    "steps": [
      {
        "title": "查看资源与可用插件",
        "why": "确认默认分区可以同时分配两个任务。列出本机集成的 MPI 插件，本课无需安装 MPI 库。",
        "expect": "记录可用 CPU 与插件列表。插件可能含 none、pmi2 或 pmix 等，具体取决于镜像。可用插件列表不能证明外部 MPI 程序的 ABI 兼容性。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d15\"\ncd \"$HOME/hpc-labs/d15\"\nsinfo -N -o '%N %P %c %T'\nsrun --mpi=list 2>&1 | tee plugins.txt\nscontrol show config | grep -E '^[[:space:]]*(SelectType|TaskPlugin|MpiDefault)[[:space:]]*='\n)"
      },
      {
        "title": "生成任务身份探针",
        "why": "每个任务独立读取自己的进程号、节点内编号、调度编号及 CPU 预算。这里只检查配置，不实际创建额外线程。",
        "expect": "探针共输出七列，依次为作业号、全局编号、本地编号、节点序号、PID、每任务 CPU 数及线程设置。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d15\"\ncd \"$HOME/hpc-labs/d15\"\ncat > ranks.py <<'PY'\nimport os\ne = os.environ\nvalues = [e['SLURM_JOB_ID'],e['SLURM_PROCID'],e['SLURM_LOCALID'],\n          e['SLURM_NODEID'],str(os.getpid()),e['SLURM_CPUS_PER_TASK'],\n          e['OMP_NUM_THREADS']]\nprint(' '.join(values), flush=True)\nPY\npython3 -m py_compile ranks.py\n)"
      },
      {
        "title": "分别模拟超配和匹配的线程参数",
        "why": "向两次 srun 传递不同的 OMP_NUM_THREADS。-n 2 启动两项，-c 1 给每个任务一个 CPU 单位，节点数量交给调度器决定。",
        "expect": "两轮各有两条任务记录，全局编号各为 0、1。在同一节点上本地编号通常为 0、1，分到不同节点时两者都可以为 0。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d15\"\ncd \"$HOME/hpc-labs/d15\"\nfor n in 2 1; do\n  OMP_NUM_THREADS=$n srun --mpi=none -n 2 -c 1 -t 00:02:00 python3 ranks.py </dev/null > \"ranks-$n.txt\"\n  sort -k2,2n \"ranks-$n.txt\"\ndone\n)"
      },
      {
        "title": "验证进程分布与预算",
        "why": "只比较同一轮的编号和总预算。如果执行环境看得见更多 CPU，那也不能据此扩大申请量。",
        "expect": "第一轮共申请 2 CPU，潜在线程数 4，显示 over。第二轮为 2 与 2，显示 fits，最后为 PASS d15。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d15\"\ncd \"$HOME/hpc-labs/d15\"\npython3 - <<'PY'\nfrom pathlib import Path\nfor n in (2,1):\n    rows = [list(map(int, x.split())) for x in Path(f'ranks-{n}.txt').read_text().splitlines() if x.strip()]\n    assert len(rows) == 2 and all(len(r) == 7 for r in rows)\n    assert len({r[0] for r in rows}) == 1\n    assert sorted(r[1] for r in rows) == [0,1]\n    assert len({(r[3],r[2]) for r in rows}) == 2\n    cpus, requested = sum(r[5] for r in rows), sum(r[6] for r in rows)\n    assert (cpus,requested) == (2,2*n)\n    print('hosts', len({r[3] for r in rows}), 'cpus', cpus, 'thread_budget', requested,\n          'over' if requested > cpus else 'fits')\nPY\nprintf '%s\\n' 'PASS d15'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "任务长期排队，或者提示请求的节点配置不可用",
        "fix": "检查默认分区 CPU 汇总中的空闲数。如果资源正被其他练习占用，等其结束。若整个实验只有 1 CPU，请恢复本机课程预设的至少 2 CPU 配置后重做。",
        "check": "(cd \"$HOME/hpc-labs/d15\" && {\nsinfo -o '%P %a %D %C %T'\nsqueue -u \"$(id -un)\" -o '%i %C %T %R'\n})"
      },
      {
        "symptom": "探针缺列，或误将两轮输出混在一起",
        "fix": "确认提交参数含 -c 1，且脚本由 srun 启动。不同轮次应写入不同文件，两个全局编号都从 0 开始。遇到 MPI 插件错误先检查是否显式选择了 none。",
        "check": "(cd \"$HOME/hpc-labs/d15\" && {\ncat ranks-2.txt ranks-1.txt\ncat plugins.txt\nnl -ba ranks.py\n})"
      }
    ]
  },
  {
    "id": "d16",
    "title": "核对隔离证据，独立试算三次并发申请",
    "goal": "收集真实 CPU 作业内的限制信息，用独立的规则检查器演练项目、用户和单作业三层额度。",
    "explain": "像验证 ACL 与带宽策略一样，先确认准入范围，再检查实际执行环境。项目和个人额度决定能否继续分配资源，进程隔离限制已运行程序能触及的资源范围。两个问题需要分别验收。",
    "boundary": "本节查询 CPU 任务的身份与配置。GPU 额度使用 Python 规则模型。到「账号与计费」用两名 brain 用户提交实际 CPU 任务，核对账户并发上限与单作业 QoS 限制。",
    "deliverable": "提交真实 CPU 作业证据和三行模拟准入结果，另列出仍需现场验证的设备绑定、项目授权与跨集群并发。",
    "steps": [
      {
        "title": "定位本机的策略组件",
        "why": "读取调度器公开配置，建立一份只含相关字段的本地快照。",
        "expect": "观察是否出现 task/cgroup、task/none 以及记账插件。若 GRES 为空，表示本课不据此声称有 GPU 资源。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d16\"\ncd \"$HOME/hpc-labs/d16\"\nscontrol show config | grep -E '^[[:space:]]*(TaskPlugin|ProctrackType|AccountingStorageType|AccountingStorageEnforce|SelectType)[[:space:]]*=' | tee controls.txt\nsinfo -o '%P %a %G %C'\n)"
      },
      {
        "title": "让任务自报身份、CPU 和 cgroup",
        "why": "在普通作业内读取本进程的 CPU 可见列表及 cgroup 路径。只读自身信息，不触碰其他用户的进程。",
        "expect": "记录 job、uid、requested=1 以及 allowed_cpus。进程能看到几个逻辑 CPU 取决于系统及绑定策略，这个数值并不直接等于计费核数。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d16\"\ncd \"$HOME/hpc-labs/d16\"\ncat > evidence.py <<'PY'\nimport os, json\nfrom pathlib import Path\ndata = {\n    \"job\": os.environ['SLURM_JOB_ID'],\n    \"uid\": os.getuid(),\n    \"requested\": int(os.environ['SLURM_CPUS_PER_TASK']),\n    \"allowed_cpus\": sorted(os.sched_getaffinity(0)),\n    \"cgroup\": Path('/proc/self/cgroup').read_text().splitlines()\n}\nprint(json.dumps(data))\nPY\nsrun -n 1 -c 1 -t 00:01:00 python3 evidence.py </dev/null > evidence.json\npython3 -m json.tool evidence.json\n)"
      },
      {
        "title": "编写三层准入规则",
        "why": "三名用户当前占 2、1、0 张卡。每次从同一初始状态单独模拟一次请求。将所有命中的规则都列出来。",
        "expect": "lin 命中个人上限，wu 申请两张时命中项目上限，zhou 单独追加一张可通过。最后的断言额外验证申请 3 张时三条规则会同时命中。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d16\"\ncd \"$HOME/hpc-labs/d16\"\ncat > limits.py <<'PY'\nused = {'lin':2, 'zhou':1, 'wu':0}\ndef check(who, n):\n    constraints = [('job', n, 2), ('user', used[who]+n, 2),\n                   ('project', sum(used.values())+n, 4)]\n    return [name for name, value, limit in constraints if value > limit]\ncases = [('lin',1), ('wu',2), ('zhou',1)]\nactual = [check(who,n) for who,n in cases]\nfor req, result in zip(cases, actual):\n    print(req, result or 'eligible')\nassert actual == [['user'],['project'],[]]\nassert check('wu',3) == ['job','user','project']\nPY\npython3 limits.py\n)"
      },
      {
        "title": "将真实证据与演练结论分栏",
        "why": "检查作业身份、CPU 申请和现场可见值。为每组结论注明证据来源，防止把模拟限额写成系统已启用的规则。",
        "expect": "应出现 REAL_CPU_JOB、GPU_ENFORCEMENT UNVERIFIED、三次规则结果和 PASS d16。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d16\"\ncd \"$HOME/hpc-labs/d16\"\npython3 - <<'PY'\nimport os, json\nwith open('evidence.json') as f:\n    data = json.load(f)\nassert data['job'].isdigit() and data['uid'] == os.getuid()\nassert data['requested'] == 1 and len(data['allowed_cpus']) >= 1\nprint('REAL_CPU_JOB', data['job'], 'allowed_count', len(data['allowed_cpus']))\nprint('GPU_ENFORCEMENT', 'UNVERIFIED')\nPY\ntest -s controls.txt\npython3 limits.py\nprintf '%s\\n' 'PASS d16'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "申请 1 CPU，却看到多个可用 CPU",
        "fix": "记录 TaskPlugin、绑定方式和 cgroup 路径。实验环境可能没有强制绑核。仅凭可见列表不能证明或否定墙钟计量、CPU 带宽限制或 GPU 隔离。",
        "check": "(cd \"$HOME/hpc-labs/d16\" && {\ncat controls.txt\npython3 -m json.tool evidence.json\n})"
      },
      {
        "symptom": "规则检查结果不一致，或三次都被拒绝",
        "fix": "核对项目初始用量是 3 卡，三个请求之间没有修改 used。比较符应为大于，恰好达到上限仍允许通过本项检查。恢复第三步代码再核验。",
        "check": "(cd \"$HOME/hpc-labs/d16\" && {\nnl -ba limits.py\npython3 limits.py\n})"
      }
    ]
  },
  {
    "id": "d17",
    "title": "把控制器、执行节点和记账链路分开验收",
    "goal": "采集一次真实控制器与作业探针结果，演练记账异常和控制器异常的不同处置方式。",
    "explain": "双机网关仍可能共享上游故障点。Slurm 控制器、节点执行服务和账务服务也有不同的依赖。查询命令响应、作业执行成功、历史计量完整分别需要证据。",
    "boundary": "本节执行真实查询和短作业。计费版由 SlurmDBD 写入作业记录。故障快照只供脚本演练，不中断服务、不改数据库表。",
    "deliverable": "保留 handover.txt，并写一条包含影响范围、当前事实、待核实项、临时措施和下次复报时间的首报。",
    "steps": [
      {
        "title": "检查控制器与共享依赖",
        "why": "抓取控制器应答、节点列表及状态目录配置。只读配置名称，不访问系统状态目录。",
        "expect": "通常可看到至少一条 UP。按配置记录控制器与记账方式。仅有主控制器时，在记录中注明未发现备用控制器。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d17\"\ncd \"$HOME/hpc-labs/d17\"\ndate -Is | tee time.txt\nscontrol ping | tee ping.txt\nsinfo -N -o '%N %P %T' | tee nodes.txt\nscontrol show config | grep -E '^[[:space:]]*(SlurmctldHost|ControlMachine|StateSaveLocation|AccountingStorageType|ClusterName)[^=]*=' | tee topology.txt\n)"
      },
      {
        "title": "用最小作业单独核验执行回执",
        "why": "让本次作业回写自己的编号、节点和时间，证明至少有一条执行路径能工作。",
        "expect": "日志中的编号与提交时一致，含执行节点和时间。另在终端运行 sacct -a -X -j $(cat ~/hpc-labs/d17/last.id) 查同一编号，核对作业记录。执行日志与数据库记录分开留证。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d17\"\ncd \"$HOME/hpc-labs/d17\"\nref=$(sbatch --parsable --wait -J d17-probe -t 00:01:00 -o 'probe-%j.log' --wrap='echo \"job=$SLURM_JOB_ID\"; echo \"nodes=$SLURM_JOB_NODELIST\"; date -Is')\njid=${ref%%;*}\n[[ $jid =~ ^[0-9]+$ ]]\nprintf '%s\\n' \"$jid\" > last.id\ncat \"probe-$jid.log\"\ngrep -Fx \"job=$jid\" \"probe-$jid.log\"\n)"
      },
      {
        "title": "用虚构故障快照生成处置建议",
        "why": "通过修改输入记录演练故障，不停服务，也不触发主备切换。第一条模拟控制器和执行均正常、记账探针超时。第二条模拟控制器失联。",
        "expect": "A 暂缓账单确认，B 检查控制器且避免重复提交，C 标明尚未测试。记账未配置和意外超时要分开表述。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d17\"\ncd \"$HOME/hpc-labs/d17\"\ncat > triage.py <<'PY'\ncases = [('A', 'UP', 'OK', 'TIMEOUT'), ('B', 'DOWN', 'UNKNOWN', 'UNKNOWN'),\n         ('C', 'UP', 'OK', 'UNCONFIGURED')]\ndef route(control, run, accounting):\n    if control != 'UP':\n        return 'CHECK_CONTROLLER_NO_RESUBMIT'\n    if run != 'OK':\n        return 'CHECK_EXECUTION'\n    if accounting == 'TIMEOUT':\n        return 'CHECK_ACCOUNTING_HOLD_BILL'\n    if accounting == 'UNCONFIGURED':\n        return 'ACCOUNTING_NOT_TESTED'\n    return 'VERIFY_HISTORY'\nactions = [route(*row[1:]) for row in cases]\nfor case, action in zip(cases, actions):\n    print('DRILL', case[0], action)\nassert actions == ['CHECK_ACCOUNTING_HOLD_BILL','CHECK_CONTROLLER_NO_RESUBMIT','ACCOUNTING_NOT_TESTED']\nPY\npython3 triage.py\n)"
      },
      {
        "title": "核验探针并形成首报底稿",
        "why": "先验证已有证据，再组合时间、应答、拓扑与执行输出。把假设性处置建议单独标明，留出影响范围和复报时间由你补写。",
        "expect": "handover.txt 含 LOCAL EVIDENCE 和 FICTIONAL CASES 两部分。最后输出 PASS d17。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d17\"\ncd \"$HOME/hpc-labs/d17\"\njid=$(cat last.id)\n[[ $jid =~ ^[0-9]+$ ]]\ngrep -Eiq '(^|[[:space:]])UP([[:space:]]|$)' ping.txt\ngrep -Fxq \"job=$jid\" \"probe-$jid.log\"\ngrep -Eq '^nodes=.+' \"probe-$jid.log\"\n{\n  echo 'LOCAL EVIDENCE'\n  cat time.txt ping.txt nodes.txt topology.txt \"probe-$jid.log\"\n  echo 'FICTIONAL CASES'\n  python3 triage.py\n} > handover.txt\ncat handover.txt\nprintf '%s\\n' 'PASS d17'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "控制器报告 UP，探针仍无输出",
        "fix": "先确认是否仍处于正常排队。如果出现节点不可用，收集原因和时间。已完成但无日志时检查提交目录与 Slurm 输出路径。先查证再决定是否补交。",
        "check": "(cd \"$HOME/hpc-labs/d17\" && {\nsqueue -u \"$(id -un)\" -o '%i %T %R'\nsinfo -R\nls -l probe-*.log\n})"
      },
      {
        "symptom": "没有备用控制器，或查询不到记账服务",
        "fix": "先运行 lab-admin status，核对 SlurmDBD 和 MariaDB 状态。计费版还应查该作业归属和入库时间。若版本与配置不符，记录差异，先暂停确认账单。只有一台控制器时，主备切换仍属未验证。",
        "check": "(cd \"$HOME/hpc-labs/d17\" && {\ncat topology.txt ping.txt\nscontrol show config | grep -E 'AccountingStorageType|JobAcctGatherType'\n})"
      }
    ]
  },
  {
    "id": "d18",
    "title": "提交一笔跨月变价的 Slurm 对账作业",
    "goal": "把虚构的四条使用记录写入 CSV，在计算节点按集群和段号去重、切分账期并重算金额。",
    "explain": "两台交换机可以同时拥有接口 1，两个集群也可能都有 r1。先定义业务唯一键，再过滤账期、按费率生效时刻切段。用整数秒和分保存基础信息，避免把调度权重直接解释成金额。",
    "boundary": "本节批作业内的跨月卡时和费率使用教学样例。计费版会单独记录运行核算程序的 CPU 作业。请用 sacct -X -j 作业号 查询，区分本机分配核时和案例里的卡时。",
    "deliverable": "交付源文件指纹、真实核算作业号、三段有效明细、两版总额及冲突处理说明。",
    "steps": [
      {
        "title": "建立保留重复行的原始数据",
        "why": "A、B 的编号只在本集群内唯一。第四行是导入重复，先保留原样，后续由代码判断。时间按固定的北京时间 UTC+08:00 解释。",
        "expect": "共五行，含一行表头。第二和第五行相同。另存源文件指纹以便复查期间发现意外修改。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d18\"\ncd \"$HOME/hpc-labs/d18\"\ncat > usage.csv <<'CSV'\ncluster,segment,start,end,cards\nA,r1,2026-03-31T23:30,2026-04-01T00:30,2\nA,r2,2026-04-01T00:30,2026-04-01T01:00,1\nB,r1,2026-04-02T12:00,2026-04-02T13:30,2\nA,r1,2026-03-31T23:30,2026-04-01T00:30,2\nCSV\nnl -ba usage.csv\nsha256sum usage.csv > source.sha256\n)"
      },
      {
        "title": "实现账期裁剪、变价切分和冲突拦截",
        "why": "在半开区间 [开始,结束) 上取交集。400 和 600 是每卡时的模拟分值。先处理相同键但字段不同的冲突，再合计唯一记录。",
        "expect": "程序应通过语法检查。它会分别计算原始记录、延时半小时以及同键冲突三种情况，原始 CSV 始终不变。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d18\"\ncd \"$HOME/hpc-labs/d18\"\ncat > bill.py <<'PY'\nimport csv, os\nfrom datetime import datetime\nfrom fractions import Fraction\ndef t(s):\n    return datetime.fromisoformat(s + '+08:00')\nlo, cut, hi = map(t, ['2026-04-01T00:00', '2026-04-01T00:30', '2026-05-01T00:00'])\ndef bill(rows):\n    seen, seconds, cents = {}, 0, Fraction(0)\n    for r in rows:\n        key = (r['cluster'],r['segment'])\n        if key in seen:\n            if seen[key] != r:\n                raise ValueError('conflicting segment')\n            print('DUPLICATE', *key)\n            continue\n        seen[key] = r\n        start, end, n = t(r['start']), t(r['end']), int(r['cards'])\n        if not (start < end and n > 0):\n            raise ValueError('invalid record')\n        for a,b,price in [(lo,cut,400),(cut,hi,600)]:\n            dt = max(0, int((min(end,b)-max(start,a)).total_seconds()))\n            if dt:\n                seconds += n*dt\n                cents += Fraction(n*dt*price, 3600)\n                print(*key, 'card_seconds', n*dt, 'rate_cents', price)\n    return seconds, cents\nwith open('usage.csv', newline='') as f:\n    raw = list(csv.DictReader(f))\nprint('job', os.environ['SLURM_JOB_ID'])\nbase = bill(raw)\nassert base == (16200, 2500)\nprint('BASE', base[0]/3600, 'card_hours', base[1], 'cents')\nlate = [dict(r, end='2026-04-02T14:00') if r['cluster']=='B' else r for r in raw]\nassert bill(late) == (19800, 3100)\nprint('LATE 3100 cents')\ntry:\n    bill(raw[:-1] + [dict(raw[-1], cards='3')])\nexcept ValueError as exc:\n    assert str(exc) == 'conflicting segment'\n    print('CONFLICT held')\nelse:\n    raise AssertionError('missing conflict')\nPY\npython3 -m py_compile bill.py\n)"
      },
      {
        "title": "用实际批作业运行脚本",
        "why": "--wrap 把短命令交给批处理脚本。日志只按本次作业号取回，便于比对同一组输入的多次复算。",
        "expect": "日志中应有真实编号和三轮计算明细。前两轮各有一条 DUPLICATE，第三轮同键数据不同，应转为 CONFLICT。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d18\"\ncd \"$HOME/hpc-labs/d18\"\nsha256sum -c source.sha256\nrc=0\nref=$(sbatch --parsable --wait -J d18-bill -t 00:02:00 -o 'bill-%j.log' --wrap='python3 bill.py') || rc=$?\njid=${ref%%;*}\n[[ $jid =~ ^[0-9]+$ ]]\nprintf '%s\\n' \"$jid\" > last.id\ncat \"bill-$jid.log\"\ntest \"$rc\" = 0\n)"
      },
      {
        "title": "核对金额和异常处理",
        "why": "必须同时满足源文件未改、日志所属编号正确、两笔金额正确、冲突挂起四个条件。",
        "expect": "原始场景 4.5 卡时、25 元，延时场景 5.5 卡时、31 元。价格差 6 元，冲突需要人工复核。最后输出 PASS d18。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d18\"\ncd \"$HOME/hpc-labs/d18\"\njid=$(cat last.id)\nsha256sum -c source.sha256\ngrep -Fx \"job $jid\" \"bill-$jid.log\"\ngrep -Fx 'BASE 4.5 card_hours 2500 cents' \"bill-$jid.log\"\ngrep -Fx 'LATE 3100 cents' \"bill-$jid.log\"\ngrep -Fx 'CONFLICT held' \"bill-$jid.log\"\nprintf '%s\\n' 'PASS d18'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "源文件指纹变化或提示 conflicting segment",
        "fix": "核对重复行是否被误改。实际工作应把冲突数据移交复核，避免直接选取后到的一行。练习时恢复第一步的样例，再按顺序重跑。",
        "check": "(cd \"$HOME/hpc-labs/d18\" && {\nsha256sum -c source.sha256\nnl -ba usage.csv\n})"
      },
      {
        "symptom": "金额比预计多一笔，或跨月费用错了",
        "fix": "检查唯一键是否包含 cluster，账期左端是否为 4 月 1 日 00:00，变价点是否为 00:30。A/r1 只算 3600 卡秒，A/r2 为 1800 卡秒，B/r1 为 10800 卡秒。",
        "check": "(cd \"$HOME/hpc-labs/d18\" && {\njid=$(cat last.id)\ncat \"bill-$jid.log\"\ngrep -nE 'key =|lo, cut|price|dt =' bill.py\n})"
      }
    ]
  },
  {
    "id": "d19",
    "title": "用 SQLite 查出缺价和重复费率",
    "goal": "让 Slurm 运行一份 SQLite 左连接审计，将无法唯一配价的使用段单独列出。",
    "explain": "如果端口台账里同一个键出现两次，接口统计连接后也会出现两份。在计费系统中先按用量段统计非空单价匹配数，只有恰好匹配一条时才可进入试算。",
    "boundary": "本次 SQLite 左连接在内存中核对本地样例。计费版的作业历史由 SlurmDBD 保存在 MariaDB 中。先完成 A09，再检查 exceptions.csv 的暂缓原因，不直接修改账库。",
    "deliverable": "交付 seed.sql、check.sql、audit.txt 和一条给主管的暂缓结算说明，注明尚未能定价的使用段。",
    "steps": [
      {
        "title": "创建内存数据库和模拟记录",
        "why": "Python 标准库内含 SQLite 接口。数据库只存在于任务内，每次执行都从相同的四份用量和三条价格开始。",
        "expect": "终端打印 SQLite 版本。费率表故意不设资源唯一键，用于第二轮注入重复价格。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d19\"\ncd \"$HOME/hpc-labs/d19\"\npython3 -c 'import sqlite3; print(sqlite3.sqlite_version)'\ncat > seed.sql <<'SQL'\nCREATE TABLE usage(cluster TEXT, seg TEXT, project TEXT, resource TEXT,\n                   qty INTEGER, seconds INTEGER, PRIMARY KEY(cluster,seg));\nCREATE TABLE rate(resource TEXT NOT NULL, cents INTEGER NOT NULL);\nINSERT INTO usage VALUES\n('A','101','alpha','Acard',2,5400),\n('B','101','alpha','CPU',8,7200),\n('B','102','beta','Bcard',1,1800),\n('A','105','beta','unknown',1,3600);\nINSERT INTO rate VALUES ('Acard',400), ('CPU',10), ('Bcard',600);\nSQL\nwc -l seed.sql\n)"
      },
      {
        "title": "写一条可对照两种计数的审计 SQL",
        "why": "COUNT(*) 统计连接后行数，COUNT(r.cents) 只统计非空价格。把定价逻辑放进 CASE，异常段的金额保留空值。",
        "expect": "保留没有匹配价格的 usage 行。只有唯一价的分支才计算数量 × 秒 × 每小时单价，除以 3600 后得到分。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d19\"\ncd \"$HOME/hpc-labs/d19\"\ncat > check.sql <<'SQL'\nSELECT u.cluster,u.seg,u.project,COUNT(*) AS joined_rows,\n       COUNT(r.cents) AS matched_rates,\n       CASE WHEN COUNT(r.cents)=1\n            THEN u.qty*u.seconds*MAX(r.cents)\n            ELSE NULL END AS cents_seconds\nFROM usage AS u\nLEFT JOIN rate AS r ON u.resource=r.resource\nGROUP BY u.cluster,u.seg,u.project,u.qty,u.seconds\nORDER BY u.cluster,u.seg;\nSQL\ncat check.sql\n)"
      },
      {
        "title": "在计算任务中执行两版审计",
        "why": "先核验正常价目，再增加每 CPU 时 12 分的重复价。用分数精确累加，避免显示舍入掩盖连接错误。",
        "expect": "审计输出每行依次为版本、集群、段号、项目、连接行数、单价匹配数和分秒乘积。None 表示暂挂，不能解释为零价。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d19\"\ncd \"$HOME/hpc-labs/d19\"\ncat > audit.py <<'PY'\nfrom pathlib import Path\nfrom fractions import Fraction\nimport os, sqlite3\nprint('job',os.environ['SLURM_JOB_ID'])\ndb = sqlite3.connect(':memory:')\ndb.executescript(Path('seed.sql').read_text())\nquery = Path('check.sql').read_text()\nfor stage in ('BASE','DUP'):\n    if stage == 'DUP':\n        db.execute(\"INSERT INTO rate VALUES ('CPU',12)\")\n    totals = {'alpha':Fraction(0), 'beta':Fraction(0)}\n    rows = list(db.execute(query))\n    assert len(rows) == 4\n    for cluster,seg,project,joined,matched,value in rows:\n        print(stage,cluster,seg,project,joined,matched,value)\n        if matched == 1:\n            totals[project] += Fraction(value,3600)\n        else:\n            assert value is None\n    assert totals['alpha'] == (1360 if stage=='BASE' else 1200)\n    assert totals['beta'] == 300\n    print(stage,'cents',totals['alpha'],totals['beta'])\nPY\nsrun -n 1 -t 00:02:00 python3 audit.py </dev/null > audit.txt\ncat audit.txt\n)"
      },
      {
        "title": "核验两条异常和两版项目金额",
        "why": "检查缺价记录仍在，重复价记录没有被默认选取，两个版本的暂计值都与手算一致。",
        "expect": "alpha 暂计从 13.60 元变成 12.00 元，beta 维持 3.00 元。A/105 缺价，B/101 第二版有两条单价。最后输出 PASS d19。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d19\"\ncd \"$HOME/hpc-labs/d19\"\ngrep -Ex 'job [0-9]+' audit.txt\ngrep -Fx 'BASE A 105 beta 1 0 None' audit.txt\ngrep -Fx 'DUP B 101 alpha 2 2 None' audit.txt\ngrep -Fx 'BASE cents 1360 300' audit.txt\ngrep -Fx 'DUP cents 1200 300' audit.txt\nprintf '%s\\n' 'PASS d19'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "缺价的 A/105 消失",
        "fix": "核对使用的是 LEFT JOIN。不要在 WHERE 中加入要求右表价格非空的条件。修复第二步，再执行第三和第四步。",
        "check": "(cd \"$HOME/hpc-labs/d19\" && {\ncat check.sql\ngrep -F '105' seed.sql audit.txt\n})"
      },
      {
        "symptom": "重复 CPU 费率后金额反而提高",
        "fix": "确认 GROUP BY 包含集群和段号，且只有 COUNT(r.cents)=1 时才放行。不要以 SUM 或平均单价掩盖重复定价。",
        "check": "(cd \"$HOME/hpc-labs/d19\" && {\ngrep -F '101 alpha' audit.txt\ngrep -nE 'COUNT|CASE|GROUP BY' check.sql\n})"
      }
    ]
  },
  {
    "id": "d20",
    "title": "生成附证据编号的开放验收报告",
    "goal": "以本机真实作业回执为一项基础检查，再逐项诊断五条虚构的跨组、跨集群验收记录。",
    "explain": "网络验收要同时覆盖正常授权和拒绝路径。算力平台还要把用户、项目、设备与计量记录串联起来。一份成功作业回执只覆盖单次运行，不能证明跨项目开放条件已满足。",
    "boundary": "本节的作业提交与输出为本机实测，E1 至 E5 取自虚构的两套集群。完成后到「账号与计费」复核两个本地项目的目录、账户与 CPU 用量，勿将单集群结果当作跨集群限额证据。",
    "deliverable": "把报告整理成一页交接意见。逐项写清责任人、复验标准、下次时间、暂缓范围和谁有权批准重新开放。",
    "steps": [
      {
        "title": "先完成单集群最小作业验收",
        "why": "获取控制器状态，提交一个固定输出的 CPU 任务。用实际编号区分当前回执与旧的回执。",
        "expect": "真实回执含 job、nodes、user、result 四项。作业执行使用本地用户，不把它伪装成跨组课题组。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d20\"\ncd \"$HOME/hpc-labs/d20\"\nscontrol ping | tee controller.txt\nref=$(sbatch --wait --parsable -J d20-probe -t 00:01:00 -o 'receipt-%j.txt' --wrap='echo \"job=$SLURM_JOB_ID\"; echo \"nodes=$SLURM_JOB_NODELIST\"; echo \"user=$(id -un)\"; echo \"result=42\"')\njid=${ref%%;*}\n[[ $jid =~ ^[0-9]+$ ]]\nprintf '%s\\n' \"$jid\" > last.id\ncat \"receipt-$jid.txt\"\n)"
      },
      {
        "title": "录入五项虚构观察",
        "why": "将批准的上限和观察值分开。跨组读取、令牌状态和卡数只是教师提供的案例字段，练习不尝试任何实际越权。",
        "expect": "检查两套集群同时占用共 5 卡，物理卡证据为空，旧令牌状态为 true。使用 null 表示缺证，不能视为通过。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d20\"\ncd \"$HOME/hpc-labs/d20\"\ncat > observations.json <<'JSON'\n{\n  \"expected_project\": \"alpha\",\n  \"recorded_project\": \"alpha\",\n  \"cross_group_read_allowed\": true,\n  \"group_limit\": 4,\n  \"concurrent_cards\": {\"A\": 3, \"B\": 2},\n  \"physical_card_ids\": null,\n  \"old_token_still_valid\": true\n}\nJSON\npython3 -m json.tool observations.json\n)"
      },
      {
        "title": "创建逐项判定和暂缓规则",
        "why": "对照五项证据逐一给出结论和复验动作。对真实回执独立校验，并将示例判断限制在本地文件内。",
        "expect": "第一行 LOCAL 只表示本机 CPU 探针通过。后续 E1 至 E5 是虚构验收项目。设备证据补齐后仍应由责任人复核，不按设备编号自动推定隔离。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d20\"\ncd \"$HOME/hpc-labs/d20\"\ncat > accept.py <<'PY'\nimport json, os, pwd, re\nfrom pathlib import Path\ndef read(p):\n    return Path(p).read_text()\njid = read('last.id').strip()\nassert jid.isdigit()\nreceipt = read('receipt-'+jid+'.txt').splitlines()\nassert 'job='+jid in receipt\nassert 'user='+pwd.getpwuid(os.getuid()).pw_name in receipt\nassert 'result=42' in receipt\nassert any(x.startswith('nodes=') and len(x)>6 for x in receipt)\nassert re.search(r'\\bUP\\b', read('controller.txt'), re.I)\nprint('LOCAL', jid, 'CPU_OK')\nr = json.loads(read('observations.json'))\nchecks = [\n    ('project', r['expected_project']==r['recorded_project'], 'billing_owner'),\n    ('data', not r['cross_group_read_allowed'], 'data_owner'),\n    ('quota', sum(r['concurrent_cards'].values()) <= r['group_limit'], 'scheduler_owner'),\n    ('device', None if not r['physical_card_ids'] else r.get('device_review_passed'), 'hardware_review'),\n    ('revocation', not r['old_token_still_valid'], 'identity_owner')\n]\nstates = []\nfor i,(item,ok,owner) in enumerate(checks,1):\n    status = 'UNKNOWN' if ok is None else ('OK' if ok else 'FAIL')\n    states.append(status)\n    print('E'+str(i), item, status, owner)\nprint('DRILL', 'REVIEW' if all(s=='OK' for s in states) else 'HOLD')\nPY\npython3 accept.py > report.txt\ncat report.txt\n)"
      },
      {
        "title": "验证报告并封存演练证据",
        "why": "检查预设演练结果，保存输入、回执、判定程序和报告的指纹。此处 PASS 表示正确识别阻塞项，开放结论仍应为 HOLD。",
        "expect": "得到 1 项通过、3 项失败、1 项待补证。五份文件应全部通过指纹复核，最后为 PASS d20。本次只能建议继续授权范围内的隔离测试。",
        "code": "(\nset -euo pipefail\numask 077\nmkdir -p \"$HOME/hpc-labs/d20\"\ncd \"$HOME/hpc-labs/d20\"\njid=$(cat last.id)\ngrep -Fx \"LOCAL $jid CPU_OK\" report.txt\ngrep -Fx 'E1 project OK billing_owner' report.txt\ngrep -Fx 'E2 data FAIL data_owner' report.txt\ngrep -Fx 'E3 quota FAIL scheduler_owner' report.txt\ngrep -Fx 'E4 device UNKNOWN hardware_review' report.txt\ngrep -Fx 'E5 revocation FAIL identity_owner' report.txt\ngrep -Fx 'DRILL HOLD' report.txt\nsha256sum controller.txt \"receipt-$jid.txt\" observations.json accept.py report.txt > evidence.sha256\nsha256sum -c evidence.sha256\nprintf '%s\\n' 'PASS d20'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "报告未生成或本地回执校验失败",
        "fix": "核对用户身份、真实编号和计算节点列表。若回执与本次编号不符，先确定是否混用了其他练习目录。保留差异并只对未通过的部分重新取证。",
        "check": "(cd \"$HOME/hpc-labs/d20\" && {\ncat controller.txt last.id\njid=$(cat last.id)\ncat \"receipt-$jid.txt\"\nid -un\n})"
      },
      {
        "symptom": "设备项一直为 UNKNOWN，或报告校验失败",
        "fix": "练习输入故意没有物理卡证据。实际复核需同一时间窗的节点、设备标识、分配方式和人工验收结论。若自己改过输入，保存变体，恢复第二步规定内容再运行验收。",
        "check": "(cd \"$HOME/hpc-labs/d20\" && {\npython3 -m json.tool observations.json\ncat report.txt\nsha256sum -c evidence.sha256\n})"
      }
    ]
  },
  {
    "id": "d21",
    "title": "核对宿主目录，复现一份容器路径故障",
    "goal": "定位输入路径偏差，把结果写到独立目录，并用校验清单证明源文件保持原样。",
    "explain": "像核对地址转换前后的两个地址一样，把宿主路径、容器路径和访问模式分列。下面用路径映射表复现错误和修正，数据的读写、求和及校验在 Linux 中真实执行。",
    "boundary": "本题用 Python 模拟 Apptainer 的路径解析，ro 和 rw 只用于检查规则。没有启动容器或施加内核级只读挂载。",
    "deliverable": "交付 environment.txt、两份校验清单及一张映射对照表。补写迁移到另一种 CPU 架构时需核对的镜像和二进制依赖。",
    "steps": [
      {
        "title": "建立两条路径并保存基线",
        "why": "创建一份只有两行数值的事件表。先记下架构、解释器、输入摘要，之后复现实验才能区分文件变化与运行环境变化。",
        "expect": "看到 CPU 架构、Python 版本和路径，以及 events.tsv 的 64 位十六进制摘要。架构和解释器路径按本机实际输出记录。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d21\"\ncd \"$HOME/hpc-labs/d21\"\nmkdir -p share/D4 work/demo-B2\nprintf 'onset\\tvalue\\n4\\t12\\n8\\t13\\n' > share/D4/events.tsv\nsha256sum share/D4/events.tsv > INPUT.sha256\n{ uname -m; python3 -V; command -v python3; } > environment.txt\ncat environment.txt INPUT.sha256\n)"
      },
      {
        "title": "重现“文件存在但程序找不到”",
        "why": "把容器访问 /in/events.tsv 简化为字典查表。第一轮故意把输入声明在 /data，检查工具应给出代码 3。仅把这个预期失败当作实验成功的一部分。",
        "expect": "依次出现 MISSING /in/events.tsv 和 expected rc=3。此时不要在宿主根目录创建 /in。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d21\"\ncat > route.py <<'PY'\nfrom pathlib import Path\nimport csv, sys\nmounts = {}\nfor rule in sys.argv[1:]:\n    src, dest, mode = rule.split(':')\n    mounts[dest] = (Path(src), mode)\nif '/in' not in mounts:\n    print('MISSING /in/events.tsv')\n    sys.exit(3)\nsrc, r = mounts['/in']\ndst, w = mounts['/out']\nif (r, w) != ('ro', 'rw') or src.resolve() == dst.resolve():\n    sys.exit('CHECK BIND MODES OR PATHS')\nwith (src / 'events.tsv').open() as f:\n    total = sum(int(row['value']) for row in csv.DictReader(f, delimiter='\\t'))\n(dst / 'result.txt').write_text(str(total) + '\\n')\nprint('SUM', total)\nPY\nif python3 route.py share/D4:/data:ro work/demo-B2:/out:rw; then\n  echo 'unexpected success'; exit 1\nelse\n  rc=$?\n  test \"$rc\" -eq 3\n  echo \"expected rc=$rc\"\nfi\n)"
      },
      {
        "title": "修正映射并验收输出",
        "why": "把输入目标改成 /in。保存本次命令涉及的脚本、环境和结果摘要，防止验收时只看返回码。",
        "expect": "出现 SUM 25，输入和运行清单均核对成功，最后输出 PASS d21。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d21\"\npython3 route.py share/D4:/in:ro work/demo-B2:/out:rw\ntest \"$(cat work/demo-B2/result.txt)\" = 25\nsha256sum -c INPUT.sha256\nsha256sum route.py environment.txt work/demo-B2/result.txt > RUN.sha256\nsha256sum -c RUN.sha256\necho \"PASS d21\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "报错 MISSING /in/events.tsv",
        "fix": "先确认宿主文件存在，再检查三段式绑定中的第二段。保留源文件名，用 share/D4:/in:ro 重跑最后一步。",
        "check": "(\ncd \"$HOME/hpc-labs/d21\" || exit 1\npwd\nls -l share/D4/events.tsv\ngrep -n '/in' route.py\n)"
      },
      {
        "symptom": "输入校验失败或求和异常",
        "fix": "核对表头及制表符。若是自己修改了本题的合成样例，先记录差异，再从第一步重新生成。真实科研输入异常时保留原件和原有清单，交数据负责人确认。",
        "check": "(\ncd \"$HOME/hpc-labs/d21\" || exit 1\nsha256sum -c INPUT.sha256\ncat -A share/D4/events.tsv\ncat environment.txt\n)"
      }
    ]
  },
  {
    "id": "d22",
    "title": "复现内核包路径差异，验收后台作业",
    "goal": "识别两个同名内核的启动差异，验证真实的 Python 导入路径，并用 Slurm 作业记录核对退出状态。",
    "explain": "网络设备的同名实例可能属于不同的转发表。这里让两个模拟内核共用解释器，却使用不同的模块搜索路径。用启动参数和实际导入结果双向验证。",
    "boundary": "只执行真实 Python 探测和 CPU 作业。两个内核描述都是本地样例，不会注册内核、启动网页服务或分配 GPU。",
    "deliverable": "保存 K1.json、K2.json、job.id 和对应日志，列出实际 Jupyter 会话中需要核实的内核、服务进程、调度作业三层状态。",
    "steps": [
      {
        "title": "创建最小模块与两份启动描述",
        "why": "模拟 Jupyter 的 display_name、argv 和 env 字段。两个内核显示相同名称，只有 K2 配置了本次实验的包目录。",
        "expect": "K1 和 K2 都显示 Brain，解释器相同。K1 的 PYTHONPATH 为空，K2 的路径以 d22/brain 结束。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d22\"\ncd \"$HOME/hpc-labs/d22\"\nmkdir -p brain\nprintf 'VALUE = 42\\n' > brain/hpc_d22_marker.py\npython3 - <<'PY'\nfrom pathlib import Path\nimport json, sys\nfor key in ['K1','K2']:\n    spec = {'display_name':'Brain', 'argv':[sys.executable, '-m', 'ipykernel_launcher', '-f', '{connection_file}'],\n            'env':{'PYTHONPATH':str(Path('brain').resolve()) if key=='K2' else ''}}\n    Path(key+'.json').write_text(json.dumps(spec, indent=2))\n    print(key, spec['display_name'], spec['argv'][0], spec['env'])\nPY\n)"
      },
      {
        "title": "按两份环境配置探测模块",
        "why": "在独立 Python 子进程中读取模块位置。-S 跳过 site 初始化，让结果不受本机已装包影响。直接调用解释器进行探测，无须启动 Jupyter。",
        "expect": "K1 返回非零并显示 ModuleNotFoundError，K2 返回 0 且文件位于 brain，数值为 42。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d22\"\ncat > probe.py <<'PY'\nimport json, os, subprocess, sys\nfor key in ['K1','K2']:\n    with open(key+'.json') as file:\n        cfg = json.load(file)\n    command = \"import hpc_d22_marker as m; print(m.__file__,m.VALUE)\"\n    p = subprocess.run([cfg['argv'][0],'-S','-c',command],\n                       env={**os.environ, **cfg['env']}, text=True, capture_output=True)\n    print(key, p.returncode, (p.stderr or p.stdout).strip().splitlines()[-1])\n    if key == 'K1':\n        assert p.returncode and 'ModuleNotFoundError' in p.stderr\n    else:\n        assert p.returncode == 0 and p.stdout.strip().endswith(' 42')\nPY\npython3 probe.py\n)"
      },
      {
        "title": "交给 Slurm 再跑并核实作业结束",
        "why": "通过 sbatch --wait 等待自己的小作业退出。作业号写入独立日志，后续可以用它区分真正完成与队列里暂时查不到。",
        "expect": "日志列出作业号、节点、两份探测结果和 PROBE_OK。active.txt 中应无该作业号，允许有其他自己的作业。最后为 PASS d22。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d22\"\ncat > kernel.sbatch <<'JOB'\n#!/bin/bash\n#SBATCH --job-name=d22-probe\n#SBATCH --time=00:01:00\n#SBATCH --output=kernel-%j.log\nset -eu\necho \"job=$SLURM_JOB_ID node=$(uname -n)\"\npython3 probe.py\necho 'PROBE_OK'\nJOB\nraw=$(sbatch --parsable --wait kernel.sbatch)\njid=$(printf '%s\\n' \"$raw\" | cut -d';' -f1)\nprintf '%s\\n' \"$jid\" > job.id\ncat \"kernel-$jid.log\"\ngrep -Fxq PROBE_OK \"kernel-$jid.log\"\nsqueue -h -u \"$(id -un)\" -o '%i %T %j' > active.txt\ncat active.txt\nif grep -q \"^$jid \" active.txt; then echo 'job still listed'; exit 1; fi\necho \"PASS d22\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "K2 也报告 ModuleNotFoundError",
        "fix": "若本题目录位置变化，K2.json 内的绝对路径会失效。从第一步重建描述，再运行 probe.py。真实环境先记录 sys.executable 和包来源，再按已验证的内核版本切换。",
        "check": "(\ncd \"$HOME/hpc-labs/d22\" || exit 1\ncat K2.json\nls -l brain/hpc_d22_marker.py\npython3 -V\n)"
      },
      {
        "symptom": "命令一直等待或日志缺少 PROBE_OK",
        "fix": "在第二个终端执行检查。排队时先看原因，运行中先等待。失败时读取对应编号日志，核对是否从 d22 提交、计算端是否能看见相同的项目路径。不要仅凭网页关闭判断资源已归还。",
        "check": "(\ncd \"$HOME/hpc-labs/d22\" || exit 1\nsqueue -u \"$(id -un)\" -o '%i %j %T %R'\nls -lt kernel-*.log\ncat kernel.sbatch\n)"
      }
    ]
  },
  {
    "id": "d23",
    "title": "从坐标矩阵和事件表核对扫描记录",
    "goal": "读取两份合成的空间变换，计算坐标差，并生成以首个保存帧为时间零点的事件表。",
    "explain": "如同交换机端口编号与物理位置必须依靠映射表关联，体素下标要通过仿射变换才能得到空间位置。时间也有各自的原点。本题同时检查坐标、单位、符号和首帧。",
    "boundary": "使用简化 JSON 演示已选定的仿射矩阵。未读取真实 NIfTI 文件，也未执行配准、临床分析或完整的 BIDS 验证。",
    "deliverable": "保存 header.json、spatial.log 和 events.tsv，写出是否可直接叠加和仍需研究者确认的空间信息。",
    "steps": [
      {
        "title": "制作最小元数据集",
        "why": "为影像和掩膜各准备一个 4×4 仿射矩阵，单位为毫米。固定两者的 x 轴步长，只改变平移量。",
        "expect": "能看到 4×4 的两组矩阵、长度为 4 的齐次坐标及两次刺激时刻。最后一个坐标 1 让平移量参与运算。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d23\"\ncd \"$HOME/hpc-labs/d23\"\ncat > header.json <<'JSON'\n{\n  \"image\": [[2,0,0,-126],[0,2,0,0],[0,0,2,0],[0,0,0,1]],\n  \"mask\":  [[2,0,0,-130],[0,2,0,0],[0,0,2,0],[0,0,0,1]],\n  \"voxel\": [63,0,0,1],\n  \"tr_seconds\": 2,\n  \"discarded\": 3,\n  \"stimulus_seconds\": [4,10]\n}\nJSON\npython3 -m json.tool header.json\nsha256sum header.json > input.sha256\n)"
      },
      {
        "title": "写脚本计算物理坐标与事件时间",
        "why": "将矩阵每行与坐标向量相乘求和。时间起点取丢弃的帧数乘以 TR。事件发生在首帧之前时，保留负号。",
        "expect": "image_x 为 0，mask_x 和 delta_mm 均为 -4，首帧时间为 6 秒。两个 onset 依次为 -2、4，duration 为 0 表示瞬时事件。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d23\"\ncat > spatial.py <<'PY'\nimport json, csv\nwith open('header.json') as f:\n    h = json.load(f)\ndef position(m):\n    assert len(m) == 4 and all(len(r) == 4 for r in m)\n    return [sum(c*v for c,v in zip(row, h['voxel'])) for row in m]\na, b = position(h['image']), position(h['mask'])\nt0 = h['tr_seconds'] * h['discarded']\nprint('image_x', a[0], 'mask_x', b[0], 'delta_mm', b[0]-a[0], 'first_s', t0)\nwith open('events.tsv','w',newline='') as f:\n    out = csv.writer(f, delimiter='\\t', lineterminator='\\n')\n    out.writerow(['onset','duration','trial_type'])\n    for t in h['stimulus_seconds']:\n        out.writerow([t-t0, 0, 'pulse'])\nPY\npython3 spatial.py > spatial.log\ncat spatial.log events.tsv\n)"
      },
      {
        "title": "按已知答案验证产物",
        "why": "用独立读取程序核对输出顺序和数值，再验证原始头信息清单。结果异常时停止向后续处理交付。",
        "expect": "出现 events_ok 2、header.json 校验成功和 PASS d23。负起点事件仍然保留。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d23\"\ngrep -Fx 'image_x 0 mask_x -4 delta_mm -4 first_s 6' spatial.log\npython3 - <<'PY'\nimport csv\nwith open('events.tsv') as f:\n    rows = list(csv.DictReader(f, delimiter='\\t'))\nassert [float(r['onset']) for r in rows] == [-2,4]\nassert all(r['trial_type']=='pulse' for r in rows)\nprint('events_ok',len(rows))\nPY\nsha256sum -c input.sha256\necho \"PASS d23\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "计算的差值是 +4 或 0",
        "fix": "核对 image 与 mask 的平移项。本题差值约定为掩膜坐标减影像坐标。若相同下标对应不同位置，保留原矩阵和空间标识，交研究者决定后续配准。",
        "check": "(\ncd \"$HOME/hpc-labs/d23\" || exit 1\ncat header.json\ngrep -nE 'position|delta_mm' spatial.py\n)"
      },
      {
        "symptom": "onset 全部为正或无法按列读入",
        "fix": "首个保存帧起点为 6 秒，不能把最早的刺激当作 0 秒。cat -A 中 ^I 是制表符。检查分隔符与时间单位，然后重跑第二步。",
        "check": "(\ncd \"$HOME/hpc-labs/d23\" || exit 1\ncat -A events.tsv\ngrep -nE 'tr_seconds|discarded|stimulus' header.json\n)"
      }
    ]
  },
  {
    "id": "d24",
    "title": "从 EEG 采样点生成可追溯的事件表",
    "goal": "计算首样本偏移和采样舍入误差，构建一份可复核的输入、处理脚本、输出清单。",
    "explain": "抓包归因依赖时钟与捕获位置。脑电记录的事件编号也需要知道首个采样点和采样率。先还原连续时间，再将其映射到新的采样网格。",
    "boundary": "本题只变换合成事件的采样时间，不进行真实脑电波形的滤波或重采样。元数据为教学简化格式。",
    "deliverable": "交出 R42 目录与 timing.py，说明如何由 R42 回查 DS9-v2 和 B3，并记录采样率、参考电极及舍入误差。",
    "steps": [
      {
        "title": "登记合成批次和通道单位",
        "why": "把采集信息、事件样本位置和运行号分别写入文件。如果只有结果而没有清单，之后很难证明处理的是哪个版本。",
        "expect": "R42 指向 DS9-v2 和 B3。采样率为 500 Hz，首样本为 1000，事件为 1625，通道单位为 uV。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d24\"\ncd \"$HOME/hpc-labs/d24\"\nmkdir -p B3 R42\ncat > B3/eeg.json <<'JSON'\n{\"SamplingFrequency\":500,\"EEGReference\":\"Cz\",\"first_samp\":1000}\nJSON\nprintf 'name\\ttype\\tunits\\nPz\\tEEG\\tuV\\n' > B3/channels.tsv\nprintf 'sample\\tevent\\n1625\\ttrigger\\n' > B3/markers.tsv\nprintf 'run=R42\\ndataset=DS9-v2\\nbatch=B3\\ntarget_hz=250\\n' > R42/run.txt\nsha256sum B3/eeg.json B3/channels.tsv B3/markers.tsv > R42/source.sha256\ncat R42/run.txt B3/eeg.json B3/channels.tsv B3/markers.tsv\n)"
      },
      {
        "title": "显式记录舍入方式",
        "why": "事件时间等于编号差除以原采样率。此处计算的是相对首样本的偏移量，换成新网格后还要说明小数点正好落在一半时如何取整。",
        "expect": "相对时间 1.25 秒，理论偏移 312.5，按 Python 的就近取偶规则得到 312，绝对误差 2.0 毫秒。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d24\"\ncat > timing.py <<'PY'\nimport csv, json\nfrom pathlib import Path\nh = json.loads(Path('B3/eeg.json').read_text())\ncfg = dict(line.split('=',1) for line in Path('R42/run.txt').read_text().splitlines())\nwith open('B3/markers.tsv') as f:\n    marker = next(csv.DictReader(f, delimiter='\\t'))\nt = (int(marker['sample']) - h['first_samp']) / h['SamplingFrequency']\nrate = int(cfg['target_hz'])\nraw = t * rate\nrounded = round(raw)\nerror_ms = abs(raw - rounded) * 1000 / rate\nprint('onset_s\\toffset_exact\\toffset_round_even\\terror_ms')\nprint(t,raw,rounded,error_ms,sep='\\t')\nPY\npython3 timing.py > R42/events.tsv\ncat R42/events.tsv\n)"
      },
      {
        "title": "验证结果并封存清单",
        "why": "先核对输入原件，再将运行参数、程序和输出联立。保存清单时不把清单自身列入其中。",
        "expect": "先看到三个输入校验通过，再出现 timing verified、四个运行文件校验通过和 PASS d24。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d24\"\nsha256sum -c R42/source.sha256\npython3 - <<'PY'\nfrom pathlib import Path\nline = Path('R42/events.tsv').read_text().splitlines()[1]\nassert list(map(float,line.split('\\t'))) == [1.25,312.5,312,2]\nprint('timing verified')\nPY\nsha256sum timing.py R42/run.txt R42/source.sha256 R42/events.tsv > R42/run.sha256\nsha256sum -c R42/run.sha256\necho \"PASS d24\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "得到 3.25 秒或误差单位不同",
        "fix": "直接用 1625 除以 500 会多算 1000 个样本。先减首样本。误差要除以目标采样率，再乘 1000 换算为毫秒。",
        "check": "(\ncd \"$HOME/hpc-labs/d24\" || exit 1\ncat B3/eeg.json B3/markers.tsv R42/run.txt\ngrep -nE 'first_samp|error_ms' timing.py\n)"
      },
      {
        "symptom": "sha256sum 报路径不存在或校验不符",
        "fix": "校验清单的相对路径从 d24 解析，切勿在 R42 内直接重算。若哈希改变，保存差异并回看输入批次，避免用重写的清单掩盖版本变化。",
        "check": "(\ncd \"$HOME/hpc-labs/d24\" || exit 1\npwd\ncat R42/source.sha256\nsha256sum -c R42/source.sha256\n)"
      }
    ]
  },
  {
    "id": "d25",
    "title": "在隔离目录恢复匹配批次并核查撤权",
    "goal": "找出可恢复的最后一致批次，验证文件与目录库，识别需要补做的权限核对。",
    "explain": "像验证主备切换一样，要同时验收数据面与控制面。这里用文件模拟快照、库索引和独立的最新授权单，实际完成复制与读回。",
    "boundary": "本节通过同盘目录演示恢复步骤，不能证明具备异地容灾能力。成员清单不改 Linux 账号或 ACL。请到「账号与计费」撤销实验中的临时授权，用目标身份新建进程重新验证目录访问。",
    "deliverable": "交出 chosen.txt、恢复目录和一份验收单，列明未恢复的时间窗、RPO/RTO、权限复核以及下一次由研究者试跑的安排。",
    "steps": [
      {
        "title": "生成三个只用于练习的恢复点",
        "why": "09:00、11:00、13:00 各保存一份文件，目录库只支持还原到 12:25。13:10 的撤权单保存在独立路径，不随旧快照回退。",
        "expect": "index/available 只含 0900、1100，最新授权里只有 lead。这里的成员名属于演练数据。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d25\"\ncd \"$HOME/hpc-labs/d25\"\nmkdir -p bank index approval\nfor t in 0900 1100 1300; do\n  mkdir -p \"bank/$t\"\n  printf 'P07 batch=%s value=42\\n' \"$t\" > \"bank/$t/data.txt\"\n  (cd \"bank/$t\" && sha256sum data.txt > files.sha256)\ndone\nprintf '0900\\n1100\\n' > index/available\nprintf 'lead\\nformer\\n' > bank/1100/old.members\nprintf 'lead\\n' > approval/current.members\ncat index/available approval/current.members\n)"
      },
      {
        "title": "计算一致点、数据回退与业务中断",
        "why": "只允许恢复快照与目录库都可用的时点。选择最近交集后，分别与 13:40 故障时间、16:10 业务恢复时间比较。",
        "expect": "point 1100，loss_min 160，RPO_ok False，down_min 150，RTO_ok True。数据回退比 120 分钟目标多 40 分钟。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d25\"\npython3 - <<'PY'\nfrom pathlib import Path\ndef mins(t):\n    return 60*int(t[:2])+int(t[2:])\nfiles = {p.name for p in Path('bank').iterdir() if (p/'data.txt').is_file()}\nindex = set(Path('index/available').read_text().split())\npoint = max(files & index)\nloss = mins('1340') - mins(point)\ndown = mins('1610') - mins('1340')\nassert (point,loss,down) == ('1100',160,150)\nPath('chosen.txt').write_text(point+'\\n')\nprint('point',point,'loss_min',loss,'RPO_ok',loss<=120,'down_min',down,'RTO_ok',down<=180)\nPY\n)"
      },
      {
        "title": "独立恢复并复核业务值",
        "why": "先检查选定快照自身，再复制到独立目录。最新成员清单单独核对，避免把已离组的模拟用户重新纳入。",
        "expect": "data.txt 在快照和恢复目录各通过一次校验，业务值为 42，出现 former excluded from plan，最后为 PASS d25。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d25\"\npoint=$(cat chosen.txt)\ntest \"$point\" = 1100\ngrep -Fxq \"$point\" index/available\n(cd \"bank/$point\" && sha256sum -c files.sha256)\nmkdir -p restore/P07\ncp \"bank/$point/data.txt\" \"bank/$point/files.sha256\" restore/P07/\n(cd restore/P07 && sha256sum -c files.sha256)\ngrep -Fx 'P07 batch=1100 value=42' restore/P07/data.txt\ncp approval/current.members restore/P07/effective.members\ngrep -Fxq former bank/1100/old.members\ngrep -Fxq lead restore/P07/effective.members\nif grep -Fxq former restore/P07/effective.members; then exit 1; fi\necho 'former excluded from plan'\necho \"PASS d25\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "想选 13:00 却找不到可恢复索引",
        "fix": "仅有较新的文件不足以构成完整项目。保留 13:00 材料以便追加恢复，先用 11:00 批次开展隔离验收。",
        "check": "(\ncd \"$HOME/hpc-labs/d25\" || exit 1\nls -1 bank\ncat index/available chosen.txt\n)"
      },
      {
        "symptom": "恢复校验失败或离组成员仍在清单中",
        "fix": "来源校验正确时，查恢复目标是否选错或复制不完整。若来源也失败，暂停开放并核查独立备份。成员不一致时以最新有效审批为准，先核实真实身份与目录权限。",
        "check": "(\ncd \"$HOME/hpc-labs/d25\" || exit 1\n(cd bank/1100 && sha256sum -c files.sha256)\n(cd restore/P07 && sha256sum -c files.sha256)\ncat approval/current.members restore/P07/effective.members\n)"
      }
    ]
  },
  {
    "id": "d26",
    "title": "分开调查真实 CPU 节点和两种加速卡日志",
    "goal": "读取真实 Slurm 资源配置，再以合成日志识别 CUDA 构建差异与昇腾依赖加载故障。",
    "explain": "接口物理状态、链路协商和业务通达分属不同证据层。对加速卡也要分别检查资源声明、分配、运行库、框架导入与算子结果。",
    "boundary": "真实执行 sinfo 和日志解析。两组设备、版本、框架状态均来自本题虚构的 CSV，未调用 GPU 或昇腾算子。",
    "deliverable": "交出 nodes.txt 与 triage.log，分开标明本机实测事实、模拟卡状态和仍需现场执行的同卡复测。",
    "steps": [
      {
        "title": "观察本机与调度器的资源视角",
        "why": "第一条命令读取实际节点和 GRES 声明。随后只检查工具路径，不安装驱动或向调度器申请不存在的设备。",
        "expect": "至少有一行节点信息。CPU 实验环境的 GRES 可能为 (null)。即使宿主侧工具出现在 PATH 中，也不能据此认定 Slurm 已配置卡资源。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d26\"\ncd \"$HOME/hpc-labs/d26\"\nsinfo -N -h -o '%N | CPU=%c | GRES=%G | state=%T' > nodes.txt\ntest -s nodes.txt\ncat nodes.txt\nuname -m\nfor tool in nvidia-smi npu-smi; do\n  command -v \"$tool\" || echo \"$tool not in PATH\"\ndone\n)"
      },
      {
        "title": "构造正常与异常的配对日志",
        "why": "两个平台各放一条正常对照和一条故障记录。先按同平台、同组别比较，避免把驱动支持上限当成框架构建版本。",
        "expect": "文件包含一个表头、四条数据。NVIDIA 两行的 driver_cap 相同，Ascend 用户行 import_state 为 missing_library。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d26\"\ncat > cards.csv <<'CSV'\nplatform,run,allocated,device,driver_cap,framework_cuda,import_state,matrix\nNVIDIA,known,1,ok,12.4,12.1,ok,ok\nNVIDIA,user,1,ok,12.4,None,ok,not_run\nAscend,known,1,ok,NA,NA,ok,ok\nAscend,user,1,ok,NA,NA,missing_library,not_run\nCSV\ncat cards.csv\nwc -l cards.csv\n)"
      },
      {
        "title": "自动找出最早失败的环节",
        "why": "先确认正常对照通过，再按分配、设备、导入、框架、算子排列检查顺序。分类结果用于选择下一步取证，不能独立确定最终根因。",
        "expect": "看到 NVIDIA check_framework_build、Ascend library_import 和 PASS d26。下一次复测应先做已验环境的小算子对照。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d26\"\ncat > triage.py <<'PY'\nimport csv\nwith open('cards.csv') as f:\n    rows = list(csv.DictReader(f))\nresult = {}\nfor r in rows:\n    if r['run'] == 'known':\n        assert r['matrix'] == 'ok'\n        continue\n    stage = 'review_matrix'\n    if r['allocated'] != '1':\n        stage = 'allocation'\n    elif r['device'] != 'ok':\n        stage = 'device'\n    elif r['import_state'] != 'ok':\n        stage = 'library_import'\n    elif r['platform'] == 'NVIDIA' and r['framework_cuda'] == 'None':\n        stage = 'check_framework_build'\n    result[r['platform']] = stage\n    print(r['platform'], stage)\nassert result == {'NVIDIA':'check_framework_build','Ascend':'library_import'}\nPY\npython3 triage.py > triage.log\ncat triage.log\necho \"PASS d26\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "sinfo 没有节点或无法连接控制器",
        "fix": "先确认本地训练集群已经启动。控制器未响应时记录原始错误，按仓库说明检查部署状态，勿先改动驱动或 GRES。",
        "check": "(\ncd \"$HOME/hpc-labs/d26\" || exit 1\nscontrol ping\nsinfo -N -l\n)"
      },
      {
        "symptom": "误把 None 当作驱动坏了，或将导入失败当作设备离线",
        "fix": "先查运行环境与已验镜像的差异。A 核对框架构建是否支持 CUDA，B 比较 Python、PyTorch、TorchNPU、CANN 与依赖库路径。只有正常对照也失败时才扩大排查。",
        "check": "(\ncd \"$HOME/hpc-labs/d26\" || exit 1\ngrep -E '^NVIDIA|^Ascend' cards.csv\ncat triage.log\npython3 -c 'import sys,platform; print(sys.executable,platform.machine())'\n)"
      }
    ]
  },
  {
    "id": "d27",
    "title": "用 Slurm 批作业生成模型显存预算表",
    "goal": "把同一测算脚本在终端和计算节点各运行一次，检查两档上下文的容量并比对输出。",
    "explain": "在网络带宽预算里要扣除固定开销和突发余量。本题把 80 亿参数的权重、工作区和安全余量独立统计，再按每条序列的输入加输出总长度估算缓存。",
    "boundary": "真实调度 CPU 作业，产出的是特定假设下的容量估算。未加载模型或分配真实显存，未计入引擎分块、碎片或缓存共享。",
    "deliverable": "提交 budget.py、批脚本、日志及两档结果表，说明实测还需检查峰值显存、首词延迟与请求错误率。",
    "steps": [
      {
        "title": "建立可重复运行的预算程序",
        "why": "GiB 按 2 的 30 次方字节计。KV 的首个 2 代表键和值，最后一个 2 是每元素字节数。使用整数除法计算满足余量的并发上限。",
        "expect": "8192 对应 1.00 GiB、候选并发 4、四条余量 2.10 GiB。10240 对应 1.25 GiB、候选并发 3、四条余量 1.10 GiB。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d27\"\ncd \"$HOME/hpc-labs/d27\"\ncat > budget.py <<'PY'\nG = 2**30\nweights = 8_000_000_000 * 2\nper_token = 2 * 32 * 8 * 128 * 2\ncapacity = 24*G\nworkspace = 3*G\nreserve = 2*G\nprint('tokens,kv_gib,candidate,free_at_four_gib')\nfor n in [8192,10240]:\n    kv = n * per_token\n    limit = (capacity - weights - workspace - reserve) // kv\n    free4 = (capacity - weights - workspace - 4*kv) / G\n    print(f'{n},{kv/G:.2f},{limit},{free4:.2f}')\nPY\npython3 budget.py > local.csv\ncat local.csv\n)"
      },
      {
        "title": "提交纯 CPU 批作业",
        "why": "把预算算法交给默认分区。使用 %j 让不同运行互不覆盖，--parsable 便于获取作业号，--wait 将失败状态传回终端。",
        "expect": "出现实际节点与作业号，以及两行预算结果。作业只做数值计算，未申请显卡。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d27\"\ncat > budget.sbatch <<'JOB'\n#!/bin/bash\n#SBATCH --job-name=d27-budget\n#SBATCH --ntasks=1\n#SBATCH --time=00:01:00\n#SBATCH --output=budget-%j.log\nset -eu\necho \"node=$(uname -n) id=$SLURM_JOB_ID\"\npython3 budget.py > \"budget-$SLURM_JOB_ID.csv\"\nJOB\nraw=$(sbatch --wait --parsable budget.sbatch)\njid=$(printf '%s\\n' \"$raw\" | cut -d';' -f1)\nprintf '%s\\n' \"$jid\" > job.id\ncat \"budget-$jid.log\" \"budget-$jid.csv\"\n)"
      },
      {
        "title": "比较两处输出，再做独立阈值检查",
        "why": "内容校验相同能证明两次运行一致。还要检查 2 GiB 安全阈值，防止两次一起算错。",
        "expect": "两个文件摘要相同，四条并发仅在 8192 档满足预留要求，最后为 PASS d27。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d27\"\njid=$(cat job.id)\nsha256sum local.csv \"budget-$jid.csv\"\npython3 - \"$jid\" <<'PY'\nimport csv, sys\nfrom pathlib import Path\nf = Path('budget-'+sys.argv[1]+'.csv')\nassert f.read_bytes() == Path('local.csv').read_bytes()\nwith f.open() as stream:\n    rows = list(csv.DictReader(stream))\nassert [int(r['candidate']) for r in rows] == [4,3]\nassert float(rows[0]['free_at_four_gib']) >= 2 > float(rows[1]['free_at_four_gib'])\nprint('same output; four sequences pass only at 8192')\nPY\necho \"PASS d27\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "找不到 budget-编号.csv 或脚本未返回",
        "fix": "在另一终端先确认排队原因。作业若已退出，读最新对应日志，检查提交目录是否可见、计算节点是否有 python3、目录是否可写。修正后重交本题作业。",
        "check": "(\ncd \"$HOME/hpc-labs/d27\" || exit 1\nsqueue -u \"$(id -un)\" -o '%i %j %T %R'\nls -lt budget-*.log\ncat budget.sbatch\n)"
      },
      {
        "symptom": "两个输出不同或四条都被判断为可用",
        "fix": "检查脚本修改时间与作业号，重新生成两份输出。计算 limit 时扣安全余量，计算 free4 时只扣真实占用。不要混用十进制 GB 与二进制 GiB。",
        "check": "(\ncd \"$HOME/hpc-labs/d27\" || exit 1\ncat local.csv\ncat \"budget-$(cat job.id).csv\"\ngrep -nE 'weights|workspace|reserve|limit' budget.py\n)"
      }
    ]
  },
  {
    "id": "d28",
    "title": "离线重放请求日志并核算项目调用量",
    "goal": "从逐条模拟记录计算达标率、合格吞吐和隔离结论，区分执行次数与计费次数。",
    "explain": "如同按会话标识对齐链路日志，推理服务应按项目和逻辑请求号串起各次尝试。性能通过、访问隔离与计费正确是三个独立验收项。",
    "boundary": "全程只读写自建 CSV，未发起网络请求或尝试跨组访问。性能、越权标记和计价均为教学样例。",
    "deliverable": "提交 decision.txt、重试去重结果和一条给主管的模拟开放建议。注明异常记录里哪些字段可用于后续复核。",
    "steps": [
      {
        "title": "生成两组请求及独立重试样例",
        "why": "窗口固定 100 秒。失败和首词超时用互斥状态表示，另设独立的跨组隔离测试表。只记测试状态，不记录任何请求正文。",
        "expect": "共 201 行，含一个表头。A 前四个请求依次为一次 failed 和三次 late，随后出现 ok。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d28\"\ncd \"$HOME/hpc-labs/d28\"\npython3 - <<'PY'\nimport csv\nwith open('requests.csv','w',newline='') as f:\n    w = csv.writer(f)\n    w.writerow(['pool','id','status','tokens'])\n    for pool, fail, total in [('A',1,9000),('B',2,12000)]:\n        unit, remainder = divmod(total,100-fail)\n        for i in range(100):\n            status = 'failed' if i < fail else ('late' if i < 4 else 'ok')\n            tokens = 0 if i < fail else unit + int(i-fail < remainder)\n            w.writerow([pool, i, status, tokens])\nPY\nprintf 'pool,unexpected_access\\nA,0\\nB,1\\n' > isolation.csv\nprintf 'project,id,attempt,state\\nP1,R7,1,timeout\\nP1,R7,2,ok\\n' > retry.csv\nwc -l requests.csv\nhead -n 6 requests.csv\n)"
      },
      {
        "title": "按服务池计算性能和开放门槛",
        "why": "逐条汇总状态和词元数。隔离测试用独立的拒绝条件，避免高吞吐把越权问题抵消。",
        "expect": "A 为 96% 0.96 9000 RETEST，B 为 96% 0.96 12000 HOLD。B 的输出更高，但跨组访问用例失败。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d28\"\ncat > service.py <<'PY'\nimport csv\nwith open('isolation.csv') as f:\n    blocked = {r['pool']: int(r['unexpected_access']) for r in csv.DictReader(f)}\nwith open('requests.csv') as f:\n    rows = list(csv.DictReader(f))\nfor pool in ['A','B']:\n    group = [r for r in rows if r['pool']==pool]\n    assert len(group) == len({r['id'] for r in group}) == 100\n    good = sum(r['status']=='ok' for r in group)\n    tokens = sum(int(r['tokens']) for r in group)\n    rate = good / len(group)\n    decision = 'RETEST' if rate >= .95 and blocked[pool] == 0 else 'HOLD'\n    print(pool, f'{rate:.0%}', good/100, tokens, decision)\nPY\npython3 service.py > decision.txt\ncat decision.txt\n)"
      },
      {
        "title": "按逻辑请求去重并验收",
        "why": "独立样例 R7 第一次超时、第二次成功。按演练规则，仅最终成功的逻辑请求计一次。保留两条原始尝试供排查。",
        "expect": "执行尝试数 2，逻辑请求数 1，模拟计费次数 1，最后为 PASS d28。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d28\"\ngrep -Fxq 'A 96% 0.96 9000 RETEST' decision.txt\ngrep -Fxq 'B 96% 0.96 12000 HOLD' decision.txt\npython3 - <<'PY'\nimport csv\nwith open('retry.csv') as f:\n    rows = sorted(csv.DictReader(f), key=lambda r:int(r['attempt']))\nfinal = {(r['project'],r['id']):r['state'] for r in rows}\nbilled = sum(state=='ok' for state in final.values())\nassert (len(rows),len(final),billed) == (2,1,1)\nprint('attempts',len(rows),'logical',len(final),'billable',billed)\nPY\necho \"PASS d28\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "A 和 B 达标率相同却给出不同结论",
        "fix": "B 的独立隔离测试记录一次异常，应保留 HOLD。实际出现类似证据时停止相关共享并按授权流程上报，只保留时间、项目、请求号和状态。",
        "check": "(\ncd \"$HOME/hpc-labs/d28\" || exit 1\ncat decision.txt isolation.csv\ngrep -n 'decision =' service.py\n)"
      },
      {
        "symptom": "R7 被重复计费或达标率不等于 96%",
        "fix": "计费按项目加逻辑 ID 分组，尝试号用于排序。性能窗口只包含 requests.csv 的 200 个数据行，不得把重试表或隔离表算成额外性能请求。",
        "check": "(\ncd \"$HOME/hpc-labs/d28\" || exit 1\ncat retry.csv\nhead -n 6 requests.csv\nwc -l requests.csv\n)"
      }
    ]
  },
  {
    "id": "d29",
    "title": "做一次受控的失败、暂停和回退演练",
    "goal": "在隔离目录重现两次连续读库失败，保留时间线和首报，再回退模拟试点并验证对照结果。",
    "explain": "如同灰度发布网络配置，先选试点和不参与变更的对照。门槛必须事先写清楚。这里用 c01、c02、c03 三个目录代替机器，状态文件只影响自己的实验。",
    "boundary": "所有变更都局限于 d29 的模拟文件和逻辑时刻。三个目录不对应真实节点，未操作系统服务、Ansible 或 Slurm 节点状态。",
    "deliverable": "交付 incident.log、notice.txt、recovery.log 和清单，另写清授权回退责任人及重新开放前仍需核实的业务。",
    "steps": [
      {
        "title": "创建试点和对照",
        "why": "E1 有可读参数，E2 模拟新版本缺少依赖。试点 c01 使用 E2，c02 和 c03 使用已验证的参数路径。检查程序在读取失败时返回代码 42。",
        "expect": "c02、c03 均显示 E1 OK 42。c01 只切换了本地版本标记，尚未检查。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d29\"\ncd \"$HOME/hpc-labs/d29\"\nmkdir -p E1 E2\nprintf '42\\n' > E1/parameter.txt\nprintf 'E2\\n' > c01.active\nprintf 'E1\\n' > c02.active\nprintf 'E1\\n' > c03.active\ncat > check.sh <<'SH'\n#!/bin/bash\nset -eu\nversion=$(cat \"$1.active\")\nfile=\"$version/parameter.txt\"\nif ! test -r \"$file\"; then\n  echo \"$1 $version FAIL missing_parameter\"\n  exit 42\nfi\nvalue=$(cat \"$file\")\ntest \"$value\" = 42\necho \"$1 $version OK $value\"\nSH\nbash check.sh c02\nbash check.sh c03\n)"
      },
      {
        "title": "注入两次预期失败并停止扩大",
        "why": "用固定的演练时刻跑两轮真实文件检查。只将返回码 42 计为这次预期故障，其他错误直接停止，避免混淆脚本错误与样例结果。",
        "expect": "日志包含两行 FAIL missing_parameter，第三行为 09:15 PAUSE。首报说明现象、已采取措施、未知事项与下一次更新时间。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d29\"\n: > incident.log\nfailures=0\nfor t in 09:12 09:15; do\n  if result=$(bash check.sh c01); then\n    failures=0\n  else\n    rc=$?\n    test \"$rc\" -eq 42\n    failures=$((failures+1))\n  fi\n  printf '%s %s\\n' \"$t\" \"$result\" >> incident.log\n  if test \"$failures\" -eq 2; then\n    printf '%s PAUSE\\n' \"$t\" >> incident.log\n    break\n  fi\ndone\ncat incident.log\ngrep -Fxq '09:15 PAUSE' incident.log\nprintf '09:16 c01 failed twice, c02/c03 OK. Paused. Cause pending. Next update 09:30.\\n' > notice.txt\ncat notice.txt\n)"
      },
      {
        "title": "仅在练习目录回退并重新验收",
        "why": "保留变更前后的版本指向，核实三份输出都恢复到已知值。对真实生产节点必须先按批准流程协调在跑作业。",
        "expect": "三行恢复记录均以 E1 OK 42 结尾。三份文件校验成功，最后输出 PASS d29。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d29\"\ngrep -Fxq '09:15 PAUSE' incident.log\nprintf 'E1\\n' > c01.active\nfor n in c01 c02 c03; do\n  bash check.sh \"$n\"\ndone > recovery.log\ncat recovery.log\ntest \"$(grep -c ' E1 OK 42$' recovery.log)\" -eq 3\nsha256sum incident.log notice.txt recovery.log > evidence.sha256\nsha256sum -c evidence.sha256\necho \"PASS d29\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "第二步没有出现 PAUSE",
        "fix": "检查是否已经回退到 E1，或 E2 中另有同名参数文件。重新演练时从第一步建立试点状态，不得通过删除真实库文件制造故障。",
        "check": "(\ncd \"$HOME/hpc-labs/d29\" || exit 1\ncat c01.active incident.log\nls -la E1 E2\n)"
      },
      {
        "symptom": "回退后仍未得到三个 OK",
        "fix": "先确认对照能读到值 42，再核对版本标记和读取权限。若对照也失败，应暂停继续发布并调查共同依赖。",
        "check": "(\ncd \"$HOME/hpc-labs/d29\" || exit 1\ncat c01.active c02.active c03.active\nls -l E1/parameter.txt\nbash check.sh c03\n)"
      }
    ]
  },
  {
    "id": "d30",
    "title": "把真实作业证据和三集群验收结论分开交付",
    "goal": "提交一份有数值断言的 CPU 作业，复核两套集群的同号记录，并生成可交接的文字报告与证据清单。",
    "explain": "与设备开局验收相同，平台交付要能回查原始证据。先单独验收本机最小作业，再独立核算 H、A、B 规划案例。真实作业成功不能替代计划中的撤权、恢复和跨集群限额测试。",
    "boundary": "交接时给本机 CPU 作业附上作业号和文件比对结果，另用 sacct 和 A09 的 jobs.csv 核对该作业的账户和核秒。H、A、B 权限、卡时、费率及网络中断均为模拟，不能作为正式上线或收费凭证。",
    "deliverable": "用 handover.txt 和 evidence.sha256 做五分钟汇报，补充每个责任岗位的联系方式来源、复验期限和升级路径。",
    "steps": [
      {
        "title": "从本机集群获取真实作业证据",
        "why": "先查看资源，再申请一个短作业。日志同时记录调度作业号、主机名和 1 至 100 的求和结果。",
        "expect": "显示本机节点信息，日志包含本次作业号、实际节点名和 sum 5050。每次正式重跑会获得新的作业号。",
        "code": "(\nset -eu\nmkdir -p \"$HOME/hpc-labs/d30\"\ncd \"$HOME/hpc-labs/d30\"\nsinfo -N -h -o '%N %T %c' > nodes.txt\ntest -s nodes.txt\ncat nodes.txt\ncat > verify.sbatch <<'JOB'\n#!/bin/bash\n#SBATCH --job-name=d30-accept\n#SBATCH --time=00:01:00\n#SBATCH --ntasks=1\n#SBATCH --output=verify-%j.log\nset -eu\necho \"job=$SLURM_JOB_ID node=$(uname -n)\"\npython3 - <<'PY'\ntotal = sum(range(1,101))\nassert total == 5050\nprint('sum', total)\nPY\nJOB\nraw=$(sbatch --parsable --wait verify.sbatch)\njid=$(printf '%s\\n' \"$raw\" | cut -d';' -f1)\nprintf '%s\\n' \"$jid\" > job.id\ngrep -Fq \"job=$jid node=\" \"verify-$jid.log\"\ngrep -Fxq 'sum 5050' \"verify-$jid.log\"\ncat \"verify-$jid.log\"\n)"
      },
      {
        "title": "复核两条同号但独立的分配记录",
        "why": "A 和 B 都出现 101。此演练采用集群名和唯一分配号作联合键，用整数分钟和分计价，避免直接拿作业号去重。",
        "expect": "A 计 3 卡时，B 计 2 卡时。汇总 5 卡时，旧报表少记 2 卡时，模拟金额 20 元。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d30\"\ncat > ledger.csv <<'CSV'\ncluster,allocation,job,project,cards,minutes,cents_per_hour\nA,a001,101,P1,2,90,400\nB,b001,101,P1,1,120,400\nCSV\ncat > settle.py <<'PY'\nimport csv\nfrom fractions import Fraction\nwith open('ledger.csv') as f:\n    rows = list(csv.DictReader(f))\nkeys = {(r['cluster'],r['allocation']) for r in rows}\nassert len(keys) == len(rows) == 2\nhours, cents = 0, 0\nfor r in rows:\n    h = Fraction(int(r['cards'])*int(r['minutes']),60)\n    hours += h\n    cents += h * int(r['cents_per_hour'])\n    print(r['cluster'],r['allocation'],'job',r['job'],'card_hours',h)\nassert hours == 5 and cents == 2000\nprint('total_hours',hours,'missing_hours',hours-3,'trial_yuan',cents/100)\nPY\npython3 settle.py > settlement.txt\ncat settlement.txt\n)"
      },
      {
        "title": "形成交接报告并验证可追溯性",
        "why": "将本机日志和模拟验收结论分段编排。先明确允许范围与阻塞项，再列复验责任人和证据，最后对报告及原始记录建立摘要。",
        "expect": "核验八份文件，报告分别列出实测 CPU 作业、模拟账务和三套平台的复验项，最后出现 PASS d30。",
        "code": "(\nset -eu\ncd \"$HOME/hpc-labs/d30\"\njid=$(cat job.id)\n{\n  echo '[LOCAL CPU JOB]'\n  cat nodes.txt \"verify-$jid.log\"\n  echo '[SIMULATED ACCOUNTING]'\n  cat settlement.txt\n  echo '[SIMULATED HANDOVER]'\n  echo 'H: internal only; data owner to test isolated restore.'\n  echo 'A: approved pilot only; operator to verify shared limits.'\n  echo 'B: HOLD sharing; identity owner to retest revocation.'\n  echo 'A+B: local limits 4+4 may allow 8; test global 4 and link loss.'\n  echo 'Billing pending approval. Escalate to supervisor and remote support.'\n} > handover.txt\ngrep -Fxq 'sum 5050' handover.txt\ngrep -Fxq 'total_hours 5 missing_hours 2 trial_yuan 20' handover.txt\nsha256sum verify.sbatch job.id \"verify-$jid.log\" nodes.txt ledger.csv settle.py settlement.txt handover.txt > evidence.sha256\nsha256sum -c evidence.sha256\ncat handover.txt\necho \"PASS d30\"\n)"
      }
    ],
    "faults": [
      {
        "symptom": "作业提交后没有 sum 5050",
        "fix": "先检查控制器和排队原因，再核对本次编号的日志及 Python 运行错误。若本次提交失败，不要拿上一次的 job.id 作为本次验收依据。",
        "check": "(\ncd \"$HOME/hpc-labs/d30\" || exit 1\nscontrol ping\nsqueue -u \"$(id -un)\" -o '%i %j %T %R'\nls -lt verify-*.log\ncat verify.sbatch\n)"
      },
      {
        "symptom": "账单少 2 卡时或报告摘要不匹配",
        "fix": "按集群和唯一分配号回溯，核对分钟到卡时的换算。重新提交会产生新编号，先区分不同批次，再按三步顺序重建报告。正式收费需取得管理方批准。",
        "check": "(\ncd \"$HOME/hpc-labs/d30\" || exit 1\ncat ledger.csv settlement.txt job.id\nsha256sum -c evidence.sha256\n)"
      }
    ]
  },
  {
    "id": "a01",
    "title": "从提交端追到 MariaDB 的记账链路",
    "goal": "以 trainee 身份核实计算与记账两条链路，分别留下控制器、计算节点、SlurmDBD、MariaDB 和数据库查询的证据。",
    "explain": "类似数通中的控制平面和流量记录，作业能运行和用量能入库需要分别验收。slurmctld 负责调度，slurmd 执行任务，SlurmDBD 接收记账事件并通过本地 Unix 套接字写入 MariaDB。所有金额采用本机教学费率，未发起扣款。命令块整段执行，等提示符回来再操作下一步。",
    "boundary": "本机只有一个控制器与一套记账数据库。链路检测不能证明异地容灾或历史数据已全量恢复。",
    "deliverable": "交接表记录 UTC 时间、控制器、两台节点、数据库检查和三条用户关联。",
    "steps": [
      {
        "title": "确认实验身份和节点",
        "why": "从 Shell.cmd 进入专用网络。先看实际身份，避免把指令发给其他集群。",
        "expect": "本机主机名为 control，Slurmctld(primary) 应为 UP。c01 与 c02 各申报 2 CPU，lab* 的星号标记默认分区。空闲时两行均为 idle，若出现 down 或 drain，先排查节点。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ntest \"$(id -un)\" = trainee\ndate -u '+%FT%TZ' | tee a01.utc\nhostname\nscontrol ping | tee a01.control\nsinfo -N -h -o '%N %P %c %T' | tee a01.nodes\ngrep -qw UP a01.control\ngrep -qw c01 a01.nodes\ngrep -qw c02 a01.nodes\n)"
      },
      {
        "title": "核对调度器实际配置",
        "why": "作业限额取决于控制器执行记账约束。核对运行配置比只看磁盘文件更可靠。",
        "expect": "预期 AccountingStorageEnforce 为 associations,limits,qos。127.0.0.1 的 16820 是记账服务端口，集群登记行中的 16817 是控制器端口。MariaDB 显示 socket_only，后面有数据库版本和 recorded_jobs。记录数会随练习变化。先找 PASS accounting-services，再做下一步。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nscontrol show config > a01.config\ngrep -E '^(ClusterName|AccountingStorageType|AccountingStorageEnforce|AccountingStorageHost|AccountingStoragePort|JobAcctGatherType)[[:space:]]*=' a01.config\ngrep -Eq '^AccountingStorageType[[:space:]]*=.*slurmdbd' a01.config\nlab-admin status | tee a01.status\n)"
      },
      {
        "title": "从数据库读回登记信息",
        "why": "sacctmgr 通过 SlurmDBD 读取账户关联和集群登记信息，无需向学员分发数据库口令。-nP 隐藏标题并用竖线分列。",
        "expect": "找到 hpc-lab 及 training、brain、signal 的用户关联，还会看到 root 管理记录。到 PASS a01 表示读回检查通过。第 4 课提交新作业，第 8 课再按作业号验证写入。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show cluster format=Cluster | tee a01.cluster\nsacctmgr -nP show assoc where cluster=hpc-lab format=Account,User | tee a01.assoc\ngrep -Fxq hpc-lab a01.cluster\ngrep -Fxq 'training|trainee' a01.assoc\ngrep -Fxq 'brain|brain01' a01.assoc\ngrep -Fxq 'signal|signal01' a01.assoc\necho 'PASS a01'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "控制器在线但历史查询报错",
        "fix": "先区分调度器故障和记账链路故障。核对 SlurmDBD、MariaDB、认证及控制器目标。保存报错时间和作业号，暂缓结算，恢复后核对缺失记录。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nscontrol ping\nlab-admin status\nsacctmgr -nP show cluster format=Cluster\n)"
      },
      {
        "symptom": "提示命令缺失或学员不对",
        "fix": "用配套启动器重进当前版本的 HPC-Lab。直接进入默认 WSL 可能未加入实验节点网络，不能据此判定数据库离线。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nid\nhostname\ncommand -v lab-admin lab-as sacctmgr hpc-bill\n)"
      }
    ]
  },
  {
    "id": "a02",
    "title": "把个人身份、课题组和作业账户连起来",
    "goal": "对照四个 Linux 用户的 UID、补充组、Slurm 关联和默认 QoS，确认每个人只归入获批项目。",
    "explain": "组内成员使用自己的身份，课题组作为资源归属和费用汇总单位。Linux 组控制文件，Slurm 账户关联决定提交范围。lab-as 只在受限教学环境中以指定用户运行一条命令，返回后仍是 trainee。每个用户的家目录独立。",
    "boundary": "本机实验身份已预建。上线还需统一身份、审批、离组回收和跨集群 UID 一致性。",
    "deliverable": "留存四人 UID、项目组、默认账户和 QoS 的批准对照表。",
    "steps": [
      {
        "title": "核对 UID 与补充组",
        "why": "检查四个用户能否分别以各自身份执行，尤其注意共享项目是补充组。",
        "expect": "四个 UID 不同，目录应分别位于 /home/用户名。brain 两名用户所属组包含 lab-brain，signal 用户所属组包含 lab-signal。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\n: > a02.uids\nfor u in brain01 brain02 signal01 signal02; do\n  lab-as \"$u\" id\n  lab-as \"$u\" id -u >> a02.uids\n  lab-as \"$u\" pwd\ndone\ntest \"$(sort -u a02.uids | wc -l)\" -eq 4\n)"
      },
      {
        "title": "读取默认归属和项目关联",
        "why": "默认账户决定未写 -A 时的归属。账户层的空用户行表示该项目整体，切勿当作一个人。",
        "expect": "关联行 brain||brainq|brainq|cpu=2 中，空白的第二列说明这条约束适用于整个项目。brainq 单作业上限为 2 CPU，signalq 为 1 CPU，两者都显示 00:05:00 和 DenyOnLimit。组总额与单作业上限数值相同，作用范围不同。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show user format=User,DefaultAccount | tee a02.defaults\nsacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,QOS,DefaultQOS,GrpTRES | tee a02.assoc\nsacctmgr -nP show qos format=Name,MaxTRESPerJob,MaxWall,Flags | tee a02.qos\n)"
      },
      {
        "title": "按审批矩阵核对",
        "why": "只核对本机这四个测试用户。多出一个未审批的关联就停止后面的额度实验。",
        "expect": "逐人输出归属，四条全部 OK。下节将单独验证文件权限。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nfor u in brain01 brain02 signal01 signal02; do\n  group=${u%??}\n  grep -Fxq \"$u|$group\" a02.defaults\n  awk -F'|' -v u=\"$u\" -v a=\"$group\" '\n    $2==u {n++; if($1==a) ok++}\n    END {exit !(n==1 && ok==1)}' a02.assoc\n  lab-as \"$u\" id -nG | tr ' ' '\\n' | grep -Fxq \"lab-$group\"\n  echo \"$u -> $group OK\"\ndone\ngrep -q '^brainq|' a02.qos\ngrep -q '^signalq|' a02.qos\necho 'PASS a02'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "组目录能读却无法选择账户",
        "fix": "分别核对 Linux 补充组和 Slurm 关联。目录授权不会自动新增计算额度或修改账单归属。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-as brain01 id\nsacctmgr -nP show assoc where user=brain01 format=Account,User,QOS,DefaultQOS\n)"
      },
      {
        "symptom": "个人行的限额为空",
        "fix": "用户行的 GrpTRES 为空时，先查所属账户行，再查作业采用的 QoS。例如 brain01 的个人行没有单列总额，仍与 brain02 共享组级 2 CPU。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES,QOS\nsacctmgr -nP show qos where name=brainq format=Name,MaxTRESPerJob,MaxWall,Flags\n)"
      }
    ]
  },
  {
    "id": "a03",
    "title": "验证目录共享、临时授权与撤权",
    "goal": "对 signal02 临时开放 brain 目录，核对读写权限及 Slurm 账户关联，再撤销目录权限并复查隔离。第 5 课另做跨组提交测试。",
    "explain": "先看目录每一级执行权限，再看属组和 ACL。setgid 使新文件继承项目组，sticky 位限制成员移除他人的目录项。文件实际权限还取决于程序创建方式和 ACL 掩码。本课只用虚构样本，操作会真实修改测试用户的补充组。",
    "boundary": "仅演练测试账户的临时目录权限。撤销补充组不能撤回已读数据，也不能替代账号停用。",
    "deliverable": "保存授权前、授权中、撤销后三份访问结果和 Slurm 关联快照，记录授权范围和人工复查项。",
    "steps": [
      {
        "title": "保存变更前的证据",
        "why": "先确认起点是标准隔离状态。若 signal02 已获得 brain 访问权，须先核对上次授权，避免误撤原有权限。",
        "expect": "本机目录模式为 0o3770。drwxrws--T+ 中的 s 表示继承目录属组，T 表示已设 sticky 位且其他用户没有执行权限，+ 提示继续查看 ACL。brain01 应为 ALLOW read=1 write=1，signal02 应为 DENY read=0 write=0。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-admin project status | tee a03.before\nls -ld /srv/projects/brain /srv/projects/signal\ngetfacl -p /srv/projects/brain\nlab-admin project check brain01 brain | tee a03.owner\nlab-admin project check signal02 brain | tee a03.other\ngrep -wq ALLOW a03.owner\ngrep -wq DENY a03.other\nlab-as brain01 cat /srv/projects/brain/.lab-proof\n)"
      },
      {
        "title": "临时授权，验证后立即撤销",
        "why": "整段运行。trap 在子 Shell 异常退出时尽力回收临时权限。通过新进程读取实际文件，再确认信号组成员的作业账户未发生变化。",
        "expect": "授权后新进程的 id 同时列出 lab-brain 和 lab-signal，能读到 HPC-Lab brain。a03.billing 保存 signal|signal02。随后看到 Removing user 和 DENY。New sessions only 提醒你检查已有进程和打开的文件。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-admin project check signal02 brain > a03.check\ngrep -wq DENY a03.check\ntrap 'lab-admin project revoke signal02 brain' EXIT\nlab-admin project grant signal02 brain\nlab-as signal02 id\nlab-as signal02 cat /srv/projects/brain/.lab-proof\nlab-admin project check signal02 brain | tee a03.granted\ngrep -wq ALLOW a03.granted\nsacctmgr -nP show assoc where user=signal02 format=Account,User > a03.billing\ngrep -Fxq 'signal|signal02' a03.billing\n! grep -Fxq 'brain|signal02' a03.billing || exit 1\nlab-admin project revoke signal02 brain\ntrap - EXIT\n)"
      },
      {
        "title": "从新进程重新验证拒绝",
        "why": "check 的返回码表示实测是否符合预期，允许或拒绝请看输出字段。另用 cat 作为独立证据。",
        "expect": "跨组读取 .lab-proof 时应出现 Permission denied，标准错误可能被显示在日志末尾。本组仍能读取 HPC-Lab signal。verify 验证两组内部双向共享和跨组拒绝，确认 PASS project-verify 与 PASS a03 均出现。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ngrep -wq ALLOW a03.granted\nlab-admin project check signal02 brain | tee a03.revoked\ngrep -wq DENY a03.revoked\nif lab-as signal02 cat /srv/projects/brain/.lab-proof; then\n  echo 'Unexpected read after revocation' >&2\n  exit 1\nfi\nlab-as signal02 cat /srv/projects/signal/.lab-proof\nlab-admin project verify | tee a03.final\ngrep -Fq 'PASS project-verify' a03.final\necho 'PASS a03'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "终端中断，无法确定临时授权是否回收",
        "fix": "若确认只剩本次实验的临时授权，执行 lab-admin project revoke signal02 brain，再做第 3 步。勿按脚本猜测回收是否成功。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-admin project check signal02 brain\nlab-as signal02 id\n)"
      },
      {
        "symptom": "组成员已删除但旧程序仍能读",
        "fix": "存量进程保留创建时的补充组和已打开的文件。按批准流程处置旧会话、任务、个人 ACL 和复制件，再用新会话复验。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-as signal02 id\nlab-admin project check signal02 brain\nsqueue -u signal02\n)"
      }
    ]
  },
  {
    "id": "a04",
    "title": "以四名成员各提交一份真实批作业",
    "goal": "为两个课题组各生成两笔真实 CPU 分配，保存提交人、账户、作业号与节点证据。",
    "explain": "执行者通过 lab-as 切换为真实 Linux UID。-A 明确费用归属，-c 申请每任务 CPU 数，--wait 会等待结束。短睡眠占用分配窗口，便于观察按分配时长试算。每重跑一次都会产生新的用量。",
    "boundary": "真实作业计入本机 SlurmDBD，使用教学费率。短作业仅用于验证归属和计量，不能作为峰值性能依据。",
    "deliverable": "交付 a04.tsv 与 a04.receipts，保留原始时间戳清单。第 8–10 课使用本课数据。",
    "steps": [
      {
        "title": "核对测试前提",
        "why": "检查分区、账户关联和现有作业。若有其他实验占满资源，先等它们结束。",
        "expect": "确认两个节点可用且四个账户关联完整，按作业号追踪后续提交。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nscontrol ping\nsinfo -N -o '%N %P %c %T'\nsqueue -o '%i %u %a %t %C %R'\nsacctmgr -nP show assoc format=Account,User | tee a04.accounts\nfor a in brain signal; do\n  for i in 01 02; do grep -Fxq \"$a|$a$i\" a04.accounts; done\ndone\n)"
      },
      {
        "title": "串行提交短作业",
        "why": "每份作业申请 1 个任务、1 CPU，最长运行 1 分钟。id -un 打印用户名。作业号、用户名与节点名一起写入成员家目录下的 slurm-作业号.out。四次 --wait 串行执行，通常需要几十秒。",
        "expect": "终端每次显示用户名、课题组账户和一个新编号。全部提交成功后，带时间戳的清单会复制为 ~/hpc-labs/ledger/a04.tsv。sleep 6 的实际记账秒数以最终记录为准。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nstamp=$(date -u '+%Y%m%dT%H%M%S')-$$\nlog=\"a04-$stamp.tsv\"\nfor u in brain01 brain02 signal01 signal02; do\n  a=${u%??}\n  ref=$(lab-as \"$u\" sbatch --parsable --wait -J \"acct-$u\" \\\n    -A \"$a\" -n1 -c1 -t 00:01:00 -o 'slurm-%j.out' \\\n    --wrap='echo \"$SLURM_JOB_ID $(id -un) $(hostname)\"; sleep 6')\n  jid=${ref%%;*}\n  [[ \"$jid\" =~ ^[0-9]+$ ]]\n  printf '%s\\t%s\\t%s\\n' \"$u\" \"$a\" \"$jid\" | tee -a \"$log\"\ndone\ncp \"$log\" a04.tsv\n)"
      },
      {
        "title": "对照输出文件",
        "why": "从每个用户的家目录读取作业回执，逐行比较作业号、执行用户名与节点名。第 2 课的 id 输出可用于核对用户名与 UID。",
        "expect": "每行应包含作业号、用户名和 c01 或 c02。四份作业可能都落在同一节点，串行任务可以复用已经释放的资源。第 8 课还要核对数据库中最终的费用归属和用量。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ntest \"$(wc -l < a04.tsv)\" -eq 4\ntest \"$(cut -f3 a04.tsv | sort -u | wc -l)\" -eq 4\n: > a04.receipts\nwhile read -r u a jid; do\n  row=$(lab-as \"$u\" cat \"slurm-$jid.out\" </dev/null)\n  echo \"$row\" | tee -a a04.receipts\n  read -r j who host <<<\"$row\"\n  [[ \"$j\" = \"$jid\" && \"$who\" = \"$u\" && \"$host\" =~ ^c0[12]$ ]]\ndone < a04.tsv\ntest \"$(wc -l < a04.receipts)\" -eq 4\necho 'PASS a04'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "等待较久没有新编号",
        "fix": "--wait 在作业结束才返回。另开 Shell.cmd 检查排队原因，核对关联和限额，避免并发重复提交。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsqueue -o '%i %u %a %t %C %R'\nsinfo -R\n)"
      },
      {
        "symptom": "有编号却找不到输出",
        "fix": "核对清单中的身份、作业号、-o 模板和实际目录。中途失败保留按时间戳命名的部分清单，查明已有用量后再补交。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-as brain01 pwd\nlab-as brain01 ls -lt\nls -lt a04*\n)"
      }
    ]
  },
  {
    "id": "a05",
    "title": "区分错账拒绝与单作业超额",
    "goal": "用一个未授权账户和一次超出单作业 CPU 上限的请求，验证提交入口是否拒绝错误申请。",
    "explain": "类似 ACL 验收，要给每条拒绝规则准备一个命中条件和一个合法对照。brain01 只能使用 brain 账户。signalq 单作业允许 1 CPU，DenyOnLimit 使超出单作业上限的请求在提交阶段被拒绝。这里有意保留非零退出码。",
    "boundary": "应用的是本机示例政策。其他站点可能接受请求后排队，必须先读取实际的执行策略。",
    "deliverable": "保留 a05.account、a05.limit 与 a05.ok。记录两次拒绝原因、合法对照的执行用户名及处理建议。说明哪些情形应核对项目授权，哪些情形应缩小单次申请。",
    "steps": [
      {
        "title": "读取控制器与 QoS 约束",
        "why": "检查是否满足这两条负向测试的前提，尤其记录单作业上限和标志位。",
        "expect": "brain01 只关联 brain，signalq 应列出 cpu=1 和 DenyOnLimit。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nscontrol show config | grep '^AccountingStorageEnforce'\nsacctmgr -nP show assoc where user=brain01 format=Account,User\nsacctmgr -nP show qos where name=signalq format=Name,MaxTRESPerJob,MaxWall,Flags | tee a05.qos\ngrep -qi 'DenyOnLimit' a05.qos\n)"
      },
      {
        "title": "验证未授权项目拒绝",
        "why": "用 brain01 请求将费用记在 signal。如果获得了有效作业号，停止后续操作，核对多余关联。",
        "expect": "预期出现 Invalid account or account/partition combination specified，随后显示 exit=1。检查 a05.account 中的原因。此例中 brain01 缺少 signal 关联，修改文件权限无效。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nrc=0\nlab-as brain01 sbatch --parsable -J wrong-account -A signal \\\n  -n1 -c1 -t 00:01:00 --wrap='hostname' > a05.account 2>&1 || rc=$?\ncat a05.account\necho \"exit=$rc\"\ntest \"$rc\" -ne 0\ngrep -Eiq 'account|association' a05.account\n)"
      },
      {
        "title": "验证正确项目也受单作业限制",
        "why": "保持 signal01 和 signal 不变，先申请 2 CPU，再以同一用户申请 1 CPU。",
        "expect": "2 CPU 请求触发 QOSMaxCpuPerJobLimit，随后显示策略拒绝和 exit=1。合法的 1 CPU 作业号由脚本内部校验，屏幕只会显示回执 signal01 和 PASS a05。两次提交拒绝均未取得分配。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nrc=0\nlab-as signal01 sbatch --parsable -J too-large -A signal \\\n  -n1 -c2 -t 00:01:00 --wrap='hostname' > a05.limit 2>&1 || rc=$?\ncat a05.limit\necho \"exit=$rc\"\ntest \"$rc\" -ne 0\ngrep -Eiq 'qos|limit|policy|violat' a05.limit\ngrep -Eiq 'account|association' a05.account\nref=$(lab-as signal01 sbatch --parsable --wait -J valid-size \\\n  -A signal -n1 -c1 -t 00:01:00 --wrap='id -un')\nj=${ref%%;*}\n[[ \"$j\" =~ ^[0-9]+$ ]]\nlab-as signal01 cat \"slurm-$j.out\" | tee a05.ok\ngrep -Fxq signal01 a05.ok\necho 'PASS a05'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "错误申请意外取得作业号",
        "fix": "先停止继续提交。按作业号查实际 Account、QOS 和申请资源，再核对错误用户是否意外获得多个关联。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsqueue -o '%i %u %a %q %C %T %R'\nsacctmgr -nP show assoc format=Account,User,QOS,DefaultQOS\n)"
      },
      {
        "symptom": "两个请求都报通信失败",
        "fix": "通信失败不算成功验证限额。确认控制器和记账链路恢复，重新做一组合法与非法请求。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nscontrol ping\nlab-admin status\n)"
      }
    ]
  },
  {
    "id": "a06",
    "title": "让同组两人竞争有限 CPU",
    "goal": "让 brain01 用满 2 CPU，再提交 brain02 的 2 CPU 请求，记录排队原因、集群剩余容量和释放后的执行顺序。",
    "explain": "课题组总限额作用于所有成员的同时分配。即使两份作业都符合单作业上限、全站有空闲 CPU，能分给本组的资源也可能已经用完。运行前确保本机没有其他课程作业。本课限于观察排队，不主动取消作业。",
    "boundary": "只验证单集群内的课题组并发额度。多集群并发上限和断联行为必须另设验收。",
    "deliverable": "保存 a06.queue 和 a06.final，标出在组额度用满时另一节点的可用 CPU、挂起原因和开始时间。",
    "steps": [
      {
        "title": "检查组池和节点余量",
        "why": "先核实 brain 组总额为 2，且有两个完整的空闲节点。若不符合条件，请等其他练习结束。",
        "expect": "brain 账户整体 GrpTRES 含 cpu=2。两个节点都空闲时，全站有 4 CPU。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES | tee a06.cap\nawk -F'|' '$1==\"brain\" && $2==\"\" && $3 ~ /(^|,)cpu=2(,|$)/ {ok=1} END {exit !ok}' a06.cap\nsqueue -o '%i %u %a %T %C %R'\nsinfo -N -h -o '%N %T %C' | tee a06.nodes\ntest \"$(awk '$2==\"idle\"{n++} END{print n+0}' a06.nodes)\" -ge 2\n)"
      },
      {
        "title": "连续提交并自动抓取排队证据",
        "why": "整段一起运行，先等第一个作业真正进入 RUNNING。循环会采样两个人的作业号、状态、原因和剩余 CPU，最长约一分钟。",
        "expect": "实测 brain01 为 RUNNING，brain02 的 PENDING 原因先显示 None，下一次采样变成 AssocGrpCpuLimit。squeue 的 %C 是该作业的 CPU 数。sinfo 的 %C 依次列出已分配、空闲、其他、总量。另一节点即使显示 0/2/0/2，本组也要等额度释放。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\na=$(lab-as brain01 sbatch -A brain --parsable -J pool-first \\\n  -n1 -c2 -t 00:01:00 --wrap='hostname; sleep 20')\na=${a%%;*}\n[[ \"$a\" =~ ^[0-9]+$ ]]\necho \"$a\" > a06.ids\nfor i in {1..35}; do\n  s=$(lab-as brain01 squeue -h -j \"$a\" -o '%T' || true)\n  [[ \"$s\" == RUNNING ]] && break\n  sleep 1\ndone\ntest \"$s\" = RUNNING\nb=$(lab-as brain02 sbatch -A brain --parsable -J pool-second \\\n  -n1 -c2 -t 00:01:00 --wrap='hostname; sleep 3')\nb=${b%%;*}\n[[ \"$b\" =~ ^[0-9]+$ ]]\necho \"$b\" >> a06.ids\n: > a06.queue\nfor i in {1..16}; do\n  date -u '+%T' >> a06.queue\n  lab-as brain01 squeue -h -j \"$a\" -o '%i %u %a %T %C %R' >> a06.queue || true\n  lab-as brain02 squeue -h -j \"$b\" -o '%i %u %a %T %C %R' >> a06.queue || true\n  sinfo -N -h -o '%N %C' >> a06.queue\n  grep -Eiq 'PENDING.*(AssocGrp|QOSGrp)' a06.queue && break\n  sleep 1\ndone\ntail -n 12 a06.queue\n)"
      },
      {
        "title": "核对入库记录与时间顺序",
        "why": "等待两份作业都结束并写入 SlurmDBD。按提交编号查顶层分配，以实际起止时间判断是否重叠。",
        "expect": "两份作业均为 COMPLETED，各占 2 CPU。NO OVERLAP 后依次是第一份的结束时刻和第二份的开始时刻。实测两者恰好同一秒，符合不重叠条件。第二份作业自动转入运行，无需重新提交。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nids=$(paste -sd, a06.ids)\nfor i in {1..60}; do\n  sacct -a -X -nP -j \"$ids\" -o JobIDRaw,User,Account,State,AllocCPUS,Start,End > a06.final\n  [[ $(grep -c '|COMPLETED|' a06.final || true) == 2 ]] && break\n  sleep 1\ndone\ncat a06.final\ngrep -Eiq 'PENDING.*(AssocGrp|QOSGrp)' a06.queue\npython3 - <<'PY'\nfrom pathlib import Path\na,b = Path(\"a06.ids\").read_text().split()\nrows = {r[0]:r for r in (line.split(\"|\") for line in Path(\"a06.final\").read_text().splitlines())}\nassert rows[a][1:5] == [\"brain01\",\"brain\",\"COMPLETED\",\"2\"]\nassert rows[b][1:5] == [\"brain02\",\"brain\",\"COMPLETED\",\"2\"]\nassert rows[a][6] <= rows[b][5]\nprint(\"NO OVERLAP\", rows[a][6], rows[b][5])\nPY\necho 'PASS a06'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "有排队但未抓到组限额原因",
        "fix": "若从始至终只有 Resources 或 Priority，不能据此证明组限额生效。核实是否有其他负载、真实分区状态和调度周期，等已提交任务完成后重做。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ncat a06.queue\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES\nsinfo -N -o '%N %T %C'\n)"
      },
      {
        "symptom": "sacct 暂时只有一条终态",
        "fix": "先确认另一份是否仍在排队。已退出队列时检查数据库链路，稍后只重复最后一步读取，避免再生成两笔用量。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ncat a06.ids\nsqueue -o '%i %u %a %T %R'\nlab-admin status\n)"
      }
    ]
  },
  {
    "id": "a07",
    "title": "变更课题组总额度并回退",
    "goal": "将 brain 的并发 CPU 总额度从 2 临时降到 1，验证一份 1 CPU 作业能运行，再恢复默认值并查操作留痕。",
    "explain": "与变更网络策略一样，先确认原值和影响范围，再做最小试验、复查和回退。此处修改 Slurm 账户关联上的 GrpTRES。单个作业的 QoS 与 Linux 目录权限保持不变。务必在没有其他实验作业时执行。",
    "boundary": "此变更真实影响本地同组用户。它限制并发资源，没有设置每月预算、卡时包或自动欠费停机。",
    "deliverable": "记录原值、临时值、验收作业号、恢复时间和受影响范围，保留 a07.* 作为变更凭证。",
    "steps": [
      {
        "title": "冻结基线与检查占用",
        "why": "拒绝覆盖意外配置，先确认 brain 为 2、signal 为 1。若已存在测试作业，等它们自然结束。",
        "expect": "a07.before 中应有 brain||cpu=2 和 signal||cpu=1。若出现 Wait for 和作业号，先等待该作业结束，再从本步重新开始。此时尚未修改额度。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,GrpTRES | tee a07.before\ngrep -Fxq 'brain||cpu=2' a07.before\ngrep -Fxq 'signal||cpu=1' a07.before\nfor u in brain01 brain02; do\n  busy=$(lab-as \"$u\" squeue -h -u \"$u\" -o '%i')\n  if [[ -n \"$busy\" ]]; then echo \"Wait for $busy\"; exit 1; fi\ndone\nlab-admin project status > a07.members\n)"
      },
      {
        "title": "临时变更并做一次小作业验收",
        "why": "整段执行。trap 先注册退出时的回退动作，提交后等待收据。恢复 2 CPU 后解除 trap。终端或实例意外终止时，务必人工复核配置。",
        "expect": "修改命令与后续查询都可能打印 brain||cpu=1。回执中作业号后的 1 表示每任务 1 CPU。最后再看到 brain||cpu=2。此步验证了变更值与小作业可用性，第 6 课的排队测试用于验证并发限制。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES > a07.start\ngrep -Fxq 'brain||cpu=2' a07.start\ntrap 'lab-admin quota brain 2' EXIT\nlab-admin quota brain 1\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES | tee a07.lower\ngrep -Fxq 'brain||cpu=1' a07.lower\nref=$(lab-as brain01 sbatch --parsable --wait -J limit-probe -A brain \\\n  -n1 -c1 -t 00:01:00 --wrap='echo \"$SLURM_JOB_ID $SLURM_CPUS_PER_TASK\"; sleep 3')\njid=${ref%%;*}\n[[ \"$jid\" =~ ^[0-9]+$ ]]\nlab-as brain01 cat \"slurm-$jid.out\" | tee a07.probe\ngrep -Fxq \"$jid 1\" a07.probe\nlab-admin quota brain 2\ntrap - EXIT\n)"
      },
      {
        "title": "回读确认并检查操作轨迹",
        "why": "不要只看修改命令是否返回成功。保存变更前后结果，核对关联和后续操作历史。",
        "expect": "diff 无输出表示变更前后的账户、用户和 GrpTRES 快照相同。按 UTC 时间找本次两条 admin 记录，先调为 1 再恢复 2，末尾返回码均应为 0。较早的 role 记录可能含第 5 课预期的拒绝码 1。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nlab-admin history | tee a07.history\nsacctmgr -nP show assoc where cluster=hpc-lab format=Account,User,GrpTRES | tee a07.after\ngrep -Fxq 'brain||cpu=1' a07.lower\ngrep -Fxq 'brain||cpu=2' a07.after\ngrep -Fxq 'signal||cpu=1' a07.after\ntest -s a07.probe\ndiff <(sort a07.before) <(sort a07.after)\ngrep -q quota a07.history\necho 'PASS a07'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "练习中断后只剩 1 CPU",
        "fix": "确认基线和本次变更后，执行 lab-admin quota brain 2，回读并保留操作时间。没有基线时不要覆盖别人的变更。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES\nlab-admin history\n)"
      },
      {
        "symptom": "额度和单作业上限看起来矛盾",
        "fix": "同时看组级总池、作业 QoS 和已有分配。调大某一层的限额不会自动增加其余层的配额。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacctmgr -nP show qos where name=brainq format=Name,MaxTRESPerJob,MaxWall,Flags\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES\n)"
      }
    ]
  },
  {
    "id": "a08",
    "title": "用 sacct 核对真实分配和核秒",
    "goal": "以第 4 课四个作业号为线索，核验提交人、项目、分配数量、运行秒数与数据库索引。",
    "explain": "先做第 4 课。sacct -X 只取作业分配记录，避免把 batch、extern 等步骤重复相加。分配核秒等于分配 CPU 数乘以实际记账秒数，与 TotalCPU 所表示的进程 CPU 消耗含义不同。这里核算四笔样本，整月切片由下一课完成。",
    "boundary": "本课核验四份样本的整笔用量。如果作业跨月，各月只取执行区间与对应账期的交集。",
    "deliverable": "保留 a04.tsv、a08.psv 和 a08.audit。选择一个提交人，手算一笔核秒与核时并对照结果。",
    "steps": [
      {
        "title": "对比任务层级",
        "why": "用第一个编号同时查询完整记录和顶层分配。检查表中哪些是步骤。",
        "expect": "实测顶层作业和 .batch 步骤都显示 1 CPU、6 秒，-X 后只保留顶层一行。该笔为 6 核秒，把两行相加会误算成 12 核秒。sleep 几乎不消耗处理器时间，TotalCPU 只有几毫秒也合理。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ntest -s a04.tsv || { echo '请先完成第 4 课'; exit 1; }\nj=$(awk 'NR==1 {print $3}' a04.tsv)\n[[ \"$j\" =~ ^[0-9]+$ ]]\nsacct -a -j \"$j\" -o JobID,User,Account,State,AllocCPUS,ElapsedRaw,TotalCPU\nsacct -a -X -j \"$j\" -o JobID,Account,AllocCPUS,ElapsedRaw,State\n)"
      },
      {
        "title": "按四个 ID 读取记账明细",
        "why": "使用 -nP 便于脚本解析。保留 DBIndex，方便在同号作业、历史记录和账单之间交叉核对。",
        "expect": "四行均应来自 hpc-lab。第二列是数据库索引 DBIndex，第三列是作业号 JobIDRaw，与 a04.tsv 第三列对照。每行应以 COMPLETED|0:0 结尾。若约 20 秒后仍缺行，先看本课排障。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nids=$(cut -f3 a04.tsv | paste -sd,)\n[[ \"$ids\" =~ ^[0-9]+(,[0-9]+){3}$ ]]\nfor i in {1..20}; do\n  sacct -a -X -nP -j \"$ids\" \\\n    -o Cluster,DBIndex,JobIDRaw,User,Account,AllocCPUS,ElapsedRaw,State,ExitCode > a08.psv\n  [[ $(grep -c '|COMPLETED|0:0$' a08.psv || true) == 4 ]] && break\n  sleep 1\ndone\ncat a08.psv\n)"
      },
      {
        "title": "复算样本核秒和按组用量",
        "why": "逐行对照提交清单，拒绝漏单、重复和错组。再观察 sreport 的月累计视图，注意它依赖周期汇总。",
        "expect": "若每份均为 6 秒，每组两份合计 12 核秒，即约 0.003333 核时。实测作业于 UTC 14 时提交，sreport 标题的统计范围只到 13:59:59，因此仅有表头也合理。检查四笔作业请看 a08.psv 和 a08.audit。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\npython3 - <<'PY' | tee a08.audit\nfrom pathlib import Path\nfrom collections import Counter\nwant = {j:(u,a) for u,a,j in (s.split() for s in Path('a04.tsv').read_text().splitlines())}\nkeys = set()\nusage = Counter()\nassert len(want)==4\nfor row in Path(\"a08.psv\").read_text().splitlines():\n    c,k,j,u,a,n,t,state,rc = row.split(\"|\")\n    assert c==\"hpc-lab\" and int(k)>0 and (c,k) not in keys\n    keys.add((c,k))\n    assert want.pop(j)==(u,a)\n    assert state==\"COMPLETED\" and rc==\"0:0\" and int(n)==1 and int(t)>0\n    usage[a]+=int(n)*int(t)\n    print(j, u, a, int(n)*int(t), \"CPU seconds\")\nassert not want and set(usage)=={\"brain\",\"signal\"}\nfor group,seconds in sorted(usage.items()):\n    print(group,seconds,round(seconds/3600,6),\"CPU hours\")\nPY\nsreport -t Seconds cluster AccountUtilizationByUser Start=\"$(date -u +%Y-%m-01)\" End=now\necho 'PASS a08'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "没有四条可见记录",
        "fix": "先核对是否用 trainee 查询、四个作业号是否已终结、记账服务是否连通和时间是否过短。不要对空明细直接开零元账单。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nls -l a04.tsv a08.psv\nid -un\nlab-admin status\n)"
      },
      {
        "symptom": "sreport 和样本时数不同",
        "fix": "样本与整月范围不同，sreport 也依赖汇总更新。统一 UTC、账户、账期、运行状态、单位和步骤过滤，再等待汇总周期。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nsacct -a -X -S \"$(date -u +%Y-%m-01)\" -o JobIDRaw,User,Account,ElapsedRaw,AllocCPUS,State\n)"
      }
    ]
  },
  {
    "id": "a09",
    "title": "生成两组月账单并核对个人视图",
    "goal": "将 SlurmDBD 里的真实作业导出为月度试算，分别核对全站、单课题组和单名成员的范围。",
    "explain": "先在同一个 UTC 月内完成第 4 课的四份样本。实验费率表 lab-v1 为 brain 每分配 CPU 核时 3.60 元，signal 7.20 元，training 0 元。账期从月初 00:00 UTC 起，到下月月初之前。换算成北京时间，分界点是每月 1 日 08:00。每次重跑保留旧版，仅做试算，未扣费。",
    "boundary": "演练中的 trainee 可切换四个角色，不应用作生产共享账号。个人命令的筛选只是一个验证点，真实开放前仍要独立审查数据库权限和报表下载权限。",
    "deliverable": "保存账期、全站和组级汇总、两个课题组的查询范围说明，以及一份仅含本人记录的个人样例。",
    "steps": [
      {
        "title": "保存账期并读取当前费率",
        "why": "读取 UTC 月份，保存本次核对所用账期。核实四条样本和价格政策。如果样本来自其他月份，替换 a09.month 中的月份或重新执行第 4 课。",
        "expect": "应看到费率版本、币种、三个不同账户和命令参数。历史月份应为 YYYY-MM。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ntest -s a04.tsv || { echo '请先完成第 4 课'; exit 1; }\ndate -u +%Y-%m | tee a09.month\ncat /etc/hpc-lab/rates.json\ncat a04.tsv\ntest \"$(wc -l < a04.tsv)\" -eq 4\nhpc-bill --help\n)"
      },
      {
        "title": "从数据库导出全站总表和课题组分表",
        "why": "--expect-job 要求作业已入库并有终态。控制器刚收到完成事件时，命令可能稍等几秒。每份报告包括原始记录、版本、明细、异常、汇总和 HTML。",
        "expect": "在 ~/hpc-labs/bills/YYYY-MM/ 打开 bill.html，summary.csv 看各组汇总，jobs.csv 看纳入明细，exceptions.csv 看待复核项。仅有异常表头表示当前没有异常行。brain/ 和 signal/ 各自保存分表。整月包含其他练习，作业数可以超过四笔。复核期间避免同时提交作业或刷新账单。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nm=$(cat a09.month)\nexpect=()\nwhile read -r u a j; do\n  [[ \"$j\" =~ ^[0-9]+$ ]]\n  expect+=(--expect-job \"$j\")\ndone < a04.tsv\nhpc-bill \"$m\" \"${expect[@]}\" | tee a09.full\nfor a in brain signal; do\n  hpc-bill \"$m\" --account \"$a\" | tee \"a09.$a\"\ndone\ncd \"$HOME/hpc-labs/bills/$m\"\ncat summary.csv\nhead -n 5 jobs.csv\nhead -n 5 exceptions.csv\n)"
      },
      {
        "title": "验证账户筛选和普通成员视角",
        "why": "普通成员查询时按调用身份限定本人。管理员读取两份分表，交叉验证账户唯一，再检查四个作业号和实际提交人的对应关系。",
        "expect": "脚本按集群和数据库索引比对两组分表与全站明细，核对四个样本作业号。个人报告保存在 /home/brain01/hpc-labs/bills/ 对应月份下，只含 brain01 的记录。Personal rows 是当月个人明细行数，可能包含前几课的其他作业。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nm=$(cat a09.month)\nlab-as brain01 hpc-bill \"$m\"\nlab-as brain01 cat \"hpc-labs/bills/$m/jobs.csv\" > a09.person.csv\npython3 - <<'PY'\nimport csv\nfrom pathlib import Path\nroot=Path.home()/\"hpc-labs\"/\"bills\"/Path(\"a09.month\").read_text().strip()\ndef read(p):\n    with p.open(encoding=\"utf-8-sig\",newline=\"\") as f:\n        return list(csv.DictReader(f))\nall_rows=read(root/\"jobs.csv\")\nfor account in [\"brain\",\"signal\"]:\n    part=read(root/account/\"jobs.csv\")\n    assert part and all(j[\"account\"]==account for j in part)\n    ids=lambda xs:{(j[\"cluster\"],j[\"db_index\"]) for j in xs}\n    assert ids(part)==ids(j for j in all_rows if j[\"account\"]==account)\n    print(account,len(part),\"jobs\")\nseen={(r[\"user\"],r[\"account\"],r[\"job_id\"]) for r in all_rows}\nfor s in Path(\"a04.tsv\").read_text().splitlines():\n    assert tuple(s.split()) in seen, s\nown=read(Path(\"a09.person.csv\"))\nassert own and all(r[\"user\"]==\"brain01\" and r[\"account\"]==\"brain\" for r in own)\nprint(\"Personal rows\",len(own))\nPY\necho 'PASS a09'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "报告提示未等到指定作业",
        "fix": "比较 UTC 起止时刻与账期、终态、可见范围。月末跨期的样本分月复核，不能混在同一个预期列表里。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\ndate -u\ncat a09.month a04.tsv\nsacct -a -X -nP -j \"$(cut -f3 a04.tsv | paste -sd,)\" -o JobIDRaw,Account,Start,End,State\n)"
      },
      {
        "symptom": "出现额外账项或个人金额与整组不一致",
        "fix": "重复提交也会形成新的作业分配。按数据库索引查明细。个人汇总分别舍入后相加会出现分位差异，按组最终口径复核。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nm=$(cat a09.month)\ncat \"$HOME/hpc-labs/bills/$m/summary.csv\"\nhead -n 6 a09.person.csv\n)"
      }
    ]
  },
  {
    "id": "a10",
    "title": "核对异常作业、金额与历史版本",
    "goal": "提交一份故意失败的短作业，核实它进入异常清单，独立复算本月组金额并留下可追溯的结算证据。",
    "explain": "先完成第 9 课。每笔按月内有效分配秒数乘 CPU 得到核秒，按集群和账户汇总后换算核时、乘费率、四舍五入到分。只计成功且退出码为 0:0、无暂停、时间一致的顶层分配。未完成、失败与冲突记录进入复核清单。",
    "boundary": "哈希可核对文件内容是否与保留清单一致，不能单独证明审批真实性。示例整月采用固定教学费率，不涉及正式扣费。",
    "deliverable": "提交月报、原始来源、明细、异常、汇总、费率表、清单及 a10.review，说明仍需谁复核、批准和更正。",
    "steps": [
      {
        "title": "制造一个可识别的异常作业",
        "why": "使用 brain02 运行只输出一行文本并以 7 退出的小任务。保留原账单的哈希和异常作业编号。若已跨月，先在当月重做第 4、9 课。",
        "expect": "应有数字作业号、intentional failure 和 exit=7。这里已取得作业号并实际运行，退出码来自作业脚本。第 5 课的两次 exit=1 则发生在提交被拒绝时。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nm=$(cat a09.month)\ntest \"$m\" = \"$(date -u +%Y-%m)\"\nsha256sum \"$HOME/hpc-labs/bills/$m/manifest.json\" > a10.before\nrc=0\nref=$(lab-as brain02 sbatch --parsable --wait -A brain -J audit-fail \\\n  -n1 -c1 -t 00:01:00 --wrap='echo \"intentional failure\"; sleep 2; exit 7') || rc=$?\njid=${ref%%;*}\n[[ \"$jid\" =~ ^[0-9]+$ ]]\ntest \"$rc\" -ne 0\necho \"$jid\" | tee a10.id\nlab-as brain02 cat \"slurm-$jid.out\"\necho \"exit=$rc\"\n)"
      },
      {
        "title": "重新采集并定位被排除的作业",
        "why": "确认失败作业已写入，复核原始状态及生成目录。正常账单重复生成时旧文件移入 history 子目录。",
        "expect": "sacct 应显示 FAILED 和 7:0，表示脚本退出码 7、终止信号 0。异常表对应行应为 UNSUCCESSFUL。若自上一份报告后仅增加这份失败作业，未纳入行数会增加 1，计费总额保持不变。下一步按编号核实。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nm=$(cat a09.month)\nj=$(cat a10.id)\nhpc-bill \"$m\" --expect-job \"$j\" | tee a10.run\nsacct -a -X -j \"$j\" -o JobIDRaw,User,Account,State,ExitCode,ElapsedRaw\ncd \"$HOME/hpc-labs/bills/$m\"\ntest -d history\nls -1 history | tail -n 3\nhead -n 3 exceptions.csv\n)"
      },
      {
        "title": "独立复算与验证归档",
        "why": "先在 history 中查找与旧清单哈希相同的版本，再按当前 manifest.json 校验 source.psv、rates.json、三份 CSV 和 bill.html。从 jobs.csv 的分配 CPU 和月内秒数重新算起，用 Decimal 和费率快照逐组复核。将各笔先舍入到分再相加会引入偏差。",
        "expect": "一次实测中，brain 为 71 × 3.60 ÷ 3600 = 0.071 元，舍入为 0.07 元。signal 为 13 × 7.20 ÷ 3600 = 0.026 元，舍入为 0.03 元。training 为 0 元，最终合计 0.10 元。你的数字会随作业变化。确认 Checked 行中的作业数、待复核数和总额，再看 PASS a10。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\npython3 - <<'PY' | tee a10.review\nimport csv, hashlib, json\nfrom collections import Counter\nfrom decimal import Decimal, ROUND_HALF_UP\nfrom pathlib import Path\nm=Path(\"a09.month\").read_text().strip()\nj=Path(\"a10.id\").read_text().strip()\np=Path.home()/\"hpc-labs\"/\"bills\"/m\ndigest=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()\nprevious=Path(\"a10.before\").read_text().split()[0]\nassert any(digest(f)==previous for f in (p/\"history\").glob(\"*/manifest.json\"))\nmeta=json.loads((p/\"manifest.json\").read_text())\nrates=json.loads((p/\"rates.json\").read_text())\nassert meta[\"month\"]==m and rates[\"version\"]==meta[\"version\"]\nassert len(meta[\"sha256\"])==6\nfor name,h in meta[\"sha256\"].items():\n    assert digest(p/name)==h, name\ndef rows(name):\n    with (p/name).open(encoding=\"utf-8-sig\",newline=\"\") as f:\n        return list(csv.DictReader(f))\nexceptions=rows(\"exceptions.csv\")\nassert any(x[\"job_id\"]==j and x[\"state\"]==\"FAILED\" for x in exceptions)\nusage=Counter()\nkeys=set()\nfor r in rows(\"jobs.csv\"):\n    key=r[\"cluster\"],r[\"db_index\"]\n    assert key not in keys and r[\"job_id\"]!=j\n    keys.add(key)\n    n=int(r[\"alloc_cpus\"])*int(r[\"seconds\"])\n    assert n==int(r[\"cpu_seconds\"])\n    usage[r[\"cluster\"],r[\"account\"]]+=n\ntotal=Decimal(0)\nfor r in rows(\"summary.csv\"):\n    a=r[\"account\"]\n    n=usage.pop((r[\"cluster\"],a))\n    assert n==int(r[\"cpu_seconds\"])\n    amount=(n*Decimal(rates[\"accounts\"][a])/3600).quantize(Decimal(\"0.01\"),ROUND_HALF_UP)\n    assert amount==Decimal(r[\"amount_yuan\"])\n    total+=amount\n    print(a,n,\"CPU seconds\",amount,\"CNY\")\nassert not usage and total==Decimal(meta[\"totals\"][\"amount_yuan\"])\nprint(\"Checked\",len(keys),\"jobs, held\",len(exceptions),\"rows, total\",total)\nPY\necho 'PASS a10'\n)"
      }
    ],
    "faults": [
      {
        "symptom": "校验不通过或汇总不平",
        "fix": "暂停交付。排查是否混用了不同批次，是否在对账中途刷新过报表，核对费率快照和异常项。先保留问题版本，再按同一范围重新生成。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nm=$(cat a09.month)\ncd \"$HOME/hpc-labs/bills/$m\"\ncat summary.csv\nhead -n 12 manifest.json\n)"
      },
      {
        "symptom": "失败作业没有出现在异常清单",
        "fix": "先确定它确实被接受并运行。提交前被策略拒绝通常没有分配记录。若作业仍未写入或终态未到，请稍后只重跑第 2、3 步。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/ledger\"\ncd \"$HOME/hpc-labs/ledger\"\nj=$(cat a10.id)\nsacct -a -X -nP -j \"$j\" -o JobIDRaw,User,Account,State,ExitCode,Start,End\n)"
      }
    ]
  },
  {
    "id": "a11",
    "title": "暂停个人提交，恢复后做回归验证",
    "goal": "模拟课题组成员暂时离岗。保留账目和身份，只暂停 signal02 的后续作业提交，并核对恢复后的新作业。",
    "explain": "MaxSubmitJobs 控制该用户关联下的作业数量。设为 0 后，新的提交被拦截。恢复继承值后，仍受 signal 的组总量及 signalq 单作业上限约束。目录权限、作业调度关联与登录权限分别管理。",
    "boundary": "仅限独占教学环境。确认 signal02 原值为空且没有排队或运行作业，才进入第二步。若期间中断，优先执行下方恢复指令。",
    "deliverable": "留下一条变更记录，写清对象、原值、拒绝原因、回退后的值及成功作业号。若要办理正式离组，还应分别核验数据交接、存储授权、登录及现有作业。",
    "steps": [
      {
        "title": "确认变更前的基线",
        "why": "确认没有需要保留的个性化上限，避免把自定义限额改回继承值。",
        "expect": "输出 signal|signal02|，最后出现 BASELINE_OK。没有通过时先停止操作。",
        "code": "(\nset -eu\nold=$(sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs)\necho \"$old\"\ntest \"$old\" = 'signal|signal02|'\ntest -z \"$(squeue -h -u signal02)\"\necho BASELINE_OK\n)"
      },
      {
        "title": "冻结、反向测试并立即恢复",
        "why": "整段执行。用子 Shell 的退出钩子保证正常报错或中断时也会尝试恢复。授予目录权限不能绕过调度冻结。",
        "expect": "先读到 signal|signal02|0。提交被 AssocMaxSubmitJobLimit 拒绝，然后钩子恢复并读到 signal|signal02|。",
        "code": "(\nset -eu\nexport LC_ALL=C.UTF-8\ntest \"$(sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs)\" = 'signal|signal02|'\ntest -z \"$(squeue -h -u signal02)\"\ntrap 'lab-admin submit signal02 resume' EXIT\nlab-admin submit signal02 pause\nsleep 2\nif output=$(lab-as signal02 sbatch -A signal -n1 -c1 -t 1 --wrap='hostname' 2>&1); then\n  echo \"Unexpected acceptance: $output\"\n  exit 1\nfi\nprintf '%s\\n' \"$output\" | grep AssocMaxSubmitJobLimit\n)"
      },
      {
        "title": "用原来的用户和账户重新提交",
        "why": "留存新作业号和审计记录，证明恢复成功。作业会占用一个核，结束后可刷新月度账单。",
        "expect": "恢复后的作业显示 signal02、signal、COMPLETED 和 0:0，审计尾部可找到暂停与恢复操作。",
        "code": "(\nset -eu\ntest \"$(sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs)\" = 'signal|signal02|'\njob=$(lab-as signal02 sbatch --parsable --wait -n1 -c1 -t 1 -A signal -J return02 --wrap='hostname; sleep 3')\necho \"$job\"\nfor i in {1..12}; do\n  row=$(sacct -nXP -j \"$job\" -o JobIDRaw,User,Account,State,ExitCode)\n  test \"$row\" = \"$job|signal02|signal|COMPLETED|0:0\" && break\n  sleep 1\ndone\necho \"$row\"\ntest \"$row\" = \"$job|signal02|signal|COMPLETED|0:0\"\nlab-admin history | tail -4\necho PASS a11\n)"
      }
    ],
    "faults": [
      {
        "symptom": "终端中断后，还是无法提交",
        "fix": "确认是本轮教学操作遗留的 0，再执行 lab-admin submit signal02 resume，等两秒后重读，并从第三步重试。",
        "check": "sacctmgr -nP show assoc where user=signal02 format=Account,User,MaxSubmitJobs\nlab-admin history | tail -8"
      },
      {
        "symptom": "提交后一直没有返回作业号",
        "fix": "另开 Shell.cmd 查看排队原因。--wait 会等到作业结束。若 signal01 正在占用组内唯一的核，请等待原作业释放。",
        "check": "squeue -u signal02 -o '%.12i %.10T %.24R'\nsinfo -N"
      }
    ]
  },
  {
    "id": "m01",
    "title": "启动监控，逐段确认采集和告警链路",
    "goal": "用 Shell.cmd 进入控制节点，确认控制器、采集器、Prometheus、Alertmanager 与 Grafana 已在本机工作。",
    "explain": "借用 HCIP 的分层排障思路，先定位管理入口与网络，再验证应用响应。Slurm 提供节点和任务状态，采集器把它们转成指标。Prometheus 周期抓取并计算规则。Alertmanager 负责将告警送到本地接收端。Grafana 读取 Prometheus 绘图。每个命令框整段执行，等提示符回来再继续。",
    "boundary": "监控服务位于 WSL 实验网络。双击 Grafana.cmd 可打开本机只读面板，命令请在 Shell.cmd 内运行。",
    "deliverable": "画一张本机监控拓扑图，标清抓取、规则计算、通知和面板读取的方向。m01.listen 与 m01.status 保存在 ~/hpc-labs/monitor-labs/。",
    "steps": [
      {
        "title": "核对专用网络与学员身份",
        "why": "先按仓库说明完成实验环境部署，再双击 Shell.cmd。普通 WSL 窗口可能没有进入控制节点的网络命名空间。",
        "expect": "看到身份 trainee、主机 control、集群 hpc-lab。管理平台的资源总览可用于交叉核对。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u +%FT%TZ\nid\nhostname\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config > m01.slurm\ngrep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$' m01.slurm\ncommand -v lab-monitor\nip -br addr\n)"
      },
      {
        "title": "沿数据流检查本机监听端口",
        "why": "ss -lnt 只列出正在监听的 TCP 套接字。19100 负责暴露采集数据，19090 是 Prometheus，19093 是 Alertmanager，13000 是 Grafana。",
        "expect": "逐行核对四个端口。它们位于 Linux 实验网络，直接访问 Windows 上的同号端口可能没有服务响应。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nss -lnt | tee m01.listen\nfor p in 19100 19090 19093 13000; do\n  grep -E \":$p[[:space:]]\" m01.listen\ndone\n)"
      },
      {
        "title": "检查应用是否已就绪",
        "why": "监听端口只能证明进程占用了端口。继续询问就绪接口，并保留统一自检结果，后面以此为基线。",
        "expect": "三条 HTTP 检查均返回 200，且 lab-monitor status 报告服务通过。PASS m01 后再查采样内容和通知。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nlab-monitor status | tee m01.status\ngrep -F 'PASS monitor-services' m01.status\npython3 - <<'PY'\nfrom urllib.request import urlopen\nfor path in ['19090/-/ready','19093/-/ready','13000/grafana/api/health']:\n    with urlopen('http://127.0.0.1:'+path,timeout=5) as r:\n        print(path,r.status,r.read(180).decode().strip())\n        assert r.status==200\nPY\necho PASS m01\n)"
      }
    ],
    "faults": [
      {
        "symptom": "命令找不到，或控制器不响应",
        "fix": "核对是否使用本版 Shell.cmd。先解决控制器或环境版本问题，无需修改防火墙。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nid -un\nhostname\ncommand -v lab-monitor || echo 'Missing lab-monitor'\nscontrol ping\n)"
      },
      {
        "symptom": "监听存在但服务尚未就绪",
        "fix": "首次启动可能要等待规则加载和首轮采样。稍候重试。若仍异常，请把时间、端口、失败服务和 lab-monitor inspect 对应输出交给管理员，不要为排障将端口改为对外监听。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\nss -lnt\nlab-monitor status\n)"
      }
    ]
  },
  {
    "id": "m02",
    "title": "做一次可追溯的交班巡检",
    "goal": "用控制器、计算节点、作业、记账、文件系统与监控六类证据判断是否可以正常接班。",
    "explain": "值班时先记 UTC 时间，按“控制器 → 节点 → 作业 → 存储 → 记账 → 告警”的顺序排查。节点忙碌时需要解释资源分配，节点不可调度时需要追查原因与影响范围。遇到异常先留存现场。",
    "boundary": "本课不重启服务、不变更节点。WSL 实验室的两个逻辑节点共享内核，df 与 /proc 描述同一 Linux 环境。",
    "deliverable": "填写一条带 UTC 时间的交班记录，区分“健康”“资源已分配”“不可调度”和“暂无法判断”。保存 m02.* 作为证据。",
    "steps": [
      {
        "title": "识别调度状态与受影响作业",
        "why": "%C 在 sinfo 表示分配、空闲、其他、总量四个数字，在 squeue 表示请求或分配的 CPU 数。%R 会给出节点列表或等待原因。",
        "expect": "控制器 UP，c01 与 c02 各有一行。空闲时常见 0/2/0/2。队列只有表头也合理。若出现 drained 或 down，记录 %E 的原因。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u +%FT%TZ | tee m02.time\nscontrol ping | tee m02.control\nsinfo -N -h -o '%N|%T|%C|%E' | tee m02.nodes\nsqueue -a -o '%.10i %.10a %.10u %.12T %.5C %R' | tee m02.queue\ngrep -qw UP m02.control\ngrep -q '^c01|' m02.nodes\ngrep -q '^c02|' m02.nodes\n)"
      },
      {
        "title": "区分空间、inode 和内存余量",
        "why": "大量小文件可能先耗尽 inode。内存看 MemAvailable，避免把可回收缓存简单当成耗尽。",
        "expect": "df 输出 Use% 与 IUse%。若两个路径同属一个挂载点，仅统计一次容量。确认记账通路可读，记录 recorded_jobs 与数据库状态。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\n{\n  date -u +%FT%TZ\n  df -hP \"$HOME\" /srv/projects\n  df -iP \"$HOME\" /srv/projects\n  grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo\n  cat /proc/loadavg\n} | tee m02.host\nlab-admin status | tee m02.accounting\ngrep -F 'PASS accounting-services' m02.accounting\n)"
      },
      {
        "title": "执行整套巡检并检查活跃告警",
        "why": "把快捷命令输出与原始命令交叉核对。若本轮发现 WARN，先看是哪项异常，再决定能否交班。 启动后首次抓取、自动备份和告警恢复可能尚未结束。每次巡检限时 10 秒，未通过时等 4 秒，最多检查 8 次。",
        "expect": "健康基线应看到 PASS inspection 和 PASS m02。出现 WARN 时保留 m02.inspect，解决异常后再复查。 若持续未通过，查看 m02.inspect 和 lab-monitor alerts，核对采集目标与最近备份。已启用 AI 时再查 lab-gpu status。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nfor attempt in {1..8}; do\n  if timeout -k 2s 10s lab-monitor inspect > m02.inspect 2>&1 && grep -Fxq 'PASS inspection' m02.inspect; then\n    break\n  fi\n  cat m02.inspect >&2\n  if (( attempt == 8 )); then\n    echo '复检仍有异常，请核查采集目标、最近自动备份和活跃告警。' >&2\n    lab-monitor alerts >&2 || true\n    exit 1\n  fi\n  printf '巡检第 %s 次未通过，4 秒后复查。\\n' \"$attempt\" >&2\n  sleep 4\ndone\ncat m02.inspect\nlab-monitor alerts | tee m02.alerts\necho PASS m02\n)"
      }
    ],
    "faults": [
      {
        "symptom": "节点显示 DRAIN 或 DOWN",
        "fix": "先核对计划维护和节点原因。只对自己在第 7 课发起的演练执行 lab-monitor restore。其他原因交主管或工程师核查。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nsinfo -R\nscontrol show node c02\nsqueue -a -o '%.10i %.12T %.12a %R'\nlab-monitor alerts\n)"
      },
      {
        "symptom": "磁盘空间有余量，任务仍写入失败",
        "fix": "依次确认用户实际写入的挂载点、inode、目录权限、配额和只读状态。保留作业号及原始报错，不清空他人目录。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndf -hP \"$HOME\" /srv/projects\ndf -iP \"$HOME\" /srv/projects\nid\nls -ld \"$HOME\" /srv/projects\n)"
      }
    ]
  },
  {
    "id": "m03",
    "title": "从采集原文到 PromQL 查询",
    "goal": "自己验证采集器、抓取目标和指标新鲜度，算出整个教学分区的 CPU 分配比例。",
    "explain": "类似路由邻接与业务可达性，连接到采集地址不代表每项采集都成功。up 检查抓取，hpc_collector_up 检查具体数据源。百分比必须先确定分母。Prometheus 里的 job 标签是抓取任务名，Slurm 作业号在 job_id 标签中。",
    "boundary": "节点总容量为 4 个申报 CPU。分配比率使用全部配置容量，排空一个节点会降低可调度容量，但配置容量可以保持不变。",
    "deliverable": "保存 m03.snapshot 与 m03.promql，在巡检表中分别填写分配率、主机 CPU 百分比、可用节点数及最近采集时间。",
    "steps": [
      {
        "title": "查看一次采集快照",
        "why": "将采集器当前值保存为 JSON。检查时间、错误、两个节点、各类队列计数以及共享主机数据。",
        "expect": "采样时间距现在应小于 30 秒，四个采集器状态均为 1。today 是 UTC 当日结束的作业分类，counts 是当前队列截面。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY'\nimport json,time\nfrom pathlib import Path\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19100/snapshot',timeout=5) as r:\n    s=json.load(r)\nPath('m03.snapshot').write_text(json.dumps(s,ensure_ascii=False,indent=2))\nfor k in ['collected_utc','collectors','errors','nodes','counts','today','host']:\n    print(k,s[k])\nprint('age_s',round(time.time()-s['timestamp'],1))\nassert abs(time.time()-s['timestamp'])<30\nassert {n['node'] for n in s['nodes']}=={'c01','c02'}\nassert all(s['collectors'][k]==1 for k in ['sinfo','squeue','sacct','host'])\nPY\n)"
      },
      {
        "title": "核对 Prometheus 的实际抓取目标",
        "why": "目标状态包括最近抓取时间、耗时和最近错误。抓取任务 hpc-lab 必须健康。",
        "expect": "目标地址应指向采集器 19100，health 为 up，lastError 通常为空。如刚启动尚未抓取，请稍等后再查。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY'\nimport json\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19090/api/v1/targets',timeout=5) as r:\n    all_targets=json.load(r)['data']['activeTargets']\nrows=[t for t in all_targets if t['labels'].get('job')=='hpc-lab']\nfor t in rows:\n    print(t['scrapeUrl'],t['health'],t['lastScrape'],t['lastScrapeDuration'],t['lastError'])\nassert rows and all(t['health']=='up' for t in rows)\nPY\n)"
      },
      {
        "title": "查询分配率、可用节点数和共享资源",
        "why": "将 PromQL 通过 urlencode 编码。先求总分配和总容量，再做除法，这样节点规格不同时仍与真实容量匹配。",
        "expect": "健康时可用节点通常为 2。单个作业占 1 核且没有其他任务时，分配率为 25%。一个只 sleep 的作业也能占用分配份额，主机 CPU 忙时可能很低。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY' | tee m03.promql\nimport json, urllib.parse, urllib.request\ndef query(expr):\n    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})\n    with urllib.request.urlopen(u,timeout=5) as f:\n        doc=json.load(f)\n    assert doc['status']=='success', doc\n    return doc['data']['result']\nfor expr in ['up{job=\"hpc-lab\"}','hpc_collector_up','hpc_node_state',\n             'sum(hpc_node_available)','hpc_host_cpu_percent',\n             'hpc_host_memory_percent','hpc_host_disk_percent',\n             '100 * sum(hpc_node_cpus_allocated) / sum(hpc_node_cpus_total)']:\n    rows=query(expr)\n    print(expr,[(r['metric'],r['value'][1]) for r in rows])\n    assert rows, expr\n    if expr.startswith('100 *'):\n        assert 0<=float(rows[0]['value'][1])<=100\nassert float(query('sum(hpc_node_cpus_total)')[0]['value'][1])==4\nPY\necho PASS m03\n)"
      }
    ],
    "faults": [
      {
        "symptom": "目标 UP，队列或记账区域仍缺数据",
        "fix": "找到值为 0 的 collector，再对照对应原始命令。只有 sacct 异常时优先核对记账链路。没有序列与数值为零的含义不同。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY'\nimport json, urllib.parse, urllib.request\ndef query(expr):\n    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})\n    with urllib.request.urlopen(u,timeout=5) as f:\n        doc=json.load(f)\n    assert doc['status']=='success', doc\n    return doc['data']['result']\nprint(query('hpc_collector_up'))\nPY\nsinfo -N\nsqueue\nsacct -X -n -o JobIDRaw,State | tail -5\n)"
      },
      {
        "symptom": "网页数据与终端相差几秒",
        "fix": "看采样年龄和刷新周期。sinfo、squeue 约每 2 秒更新，sacct 汇总约每 10 秒更新，网页另有刷新间隔。持续不更新时核查主机时钟和采集器。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\npython3 - <<'PY'\nimport json, urllib.parse, urllib.request\ndef query(expr):\n    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})\n    with urllib.request.urlopen(u,timeout=5) as f:\n        doc=json.load(f)\n    assert doc['status']=='success', doc\n    return doc['data']['result']\nprint(query('time() - timestamp(hpc_node_available)'))\nPY\n)"
      }
    ]
  },
  {
    "id": "m04",
    "title": "从 Grafana API 复核看板与指标",
    "goal": "在 WSL 实验网络中读取 Grafana 健康状态和预置看板，核对 Prometheus 返回的三组读数。",
    "explain": "先查 Grafana 健康状态，再读预置面板的 PromQL，最后向 Prometheus 查询实时样本。可同时运行 Grafana.cmd，把命令结果与只读面板交叉核对。",
    "boundary": "预置面板供查看。所有节点共享一台 WSL 主机，主机 CPU、内存、根分区不能按节点相加。",
    "deliverable": "保存 UTC 时间、看板标题、三项指标与对应的 PromQL。将 m04.panels 与 m04.compare 对照，解释缺测和零值的差异。",
    "steps": [
      {
        "title": "读 Grafana 健康状态",
        "why": "Grafana 的健康接口能反映自身应用与内部数据库状态。Slurm 记账数据库需要另查 lab-admin status。",
        "expect": "可看到 Grafana 版本和 database 为 ok。使用 Linux 内部地址时需要保留 /grafana/ 子路径。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY'\nimport json\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:13000/grafana/api/health',timeout=5) as r:\n    info=json.load(r)\nprint(info)\nassert info['database']=='ok'\nPY\n)"
      },
      {
        "title": "读取实际预置看板",
        "why": "按 UID 读取预置面板配置。留意标题、数据源及查询表达式的对应关系。",
        "expect": "看到 hpc-lab-ops 和对应指标。从命令输出中找出可用节点、运行作业、共享内存三个面板。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY' | tee m04.panels\nimport json\nfrom urllib.request import urlopen\nurl='http://127.0.0.1:13000/grafana/api/dashboards/uid/hpc-lab-ops'\nwith urlopen(url,timeout=5) as r:\n    dashboard=json.load(r)['dashboard']\nprint(dashboard['title'],dashboard['uid'])\ndef panels(items):\n    for p in items:\n        yield p\n        yield from panels(p.get('panels',[]))\nfound=[]\nfor panel in panels(dashboard['panels']):\n    for t in panel.get('targets',[]):\n        if t.get('expr'):\n            print(panel['title'],'->',t['expr'])\n            found.append(t['expr'])\nassert dashboard['uid']=='hpc-lab-ops'\nassert any('hpc_node_available' in expr for expr in found)\nassert any('hpc_jobs' in expr for expr in found)\nPY\n)"
      },
      {
        "title": "在同一时间窗口做对照",
        "why": "通过同一控制节点的 Prometheus 接口直接查询三个指标。",
        "expect": "空闲时运行作业数应为 0，内存值可能随刷新变化。PASS m04 表示接口与查询检查成功。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u +%FT%TZ\npython3 - <<'PY' | tee m04.compare\nimport json, urllib.parse, urllib.request\ndef query(expr):\n    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})\n    with urllib.request.urlopen(u,timeout=5) as f:\n        doc=json.load(f)\n    assert doc['status']=='success', doc\n    return doc['data']['result']\nfor expr in ['sum(hpc_node_available)','hpc_jobs{state=\"RUNNING\"}','hpc_host_memory_percent']:\n    rows=query(expr)\n    assert rows,expr\n    t,v=rows[0]['value']\n    print(expr,'sample_time',t,'value',v)\nPY\nsqueue -a -h -o '%i %T %C %N'\ntest -s m04.panels\necho PASS m04\n)"
      }
    ],
    "faults": [
      {
        "symptom": "无法从终端读取 Grafana 数据",
        "fix": "双击 Shell.cmd，确认主机名为 control。先查内部健康接口，再核对 /grafana/ 子路径。Windows 端没有开放此端口。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nlab-monitor status\nss -lnt | grep ':13000 '\n)"
      },
      {
        "symptom": "看板查询缺少历史样本",
        "fix": "核对 UTC 时间窗、启动时刻和样本数。监控只能显示已采集的数据。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\npython3 - <<'PY'\nimport json, urllib.parse, urllib.request\ndef query(expr):\n    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})\n    with urllib.request.urlopen(u,timeout=5) as f:\n        doc=json.load(f)\n    assert doc['status']=='success', doc\n    return doc['data']['result']\nprint(query('count_over_time(hpc_node_available[5m])'))\nPY\n)"
      }
    ]
  },
  {
    "id": "m05",
    "title": "提交一笔作业，追踪运行和结束",
    "goal": "给 training 账户提交一笔约 20 秒的单核作业。用作业号串起 squeue、Prometheus 和 sacct，分清“分配”“运行”“记账”。",
    "explain": "短作业可能在两次刷新之间结束。先用 Grafana.cmd 打开集群运行面板，再把第二步作为整段执行。命令会在等待期间反复采样，避免因手动切换窗口错过运行态。",
    "boundary": "本课会真实提交作业并新增用量。每次运行第二步都会再投递一笔。队列里的作业只可在授权范围内查询。",
    "deliverable": "记录作业号、节点、首次观测时间、最终状态和分配核秒。解释为什么 sleep 任务可以占用调度资源却几乎不增加主机 CPU 使用率。",
    "steps": [
      {
        "title": "记录投递前的基线",
        "why": "只使用专用教学账户。先确认空闲资源，避免与别人的练习或排空演练混在一起。",
        "expect": "至少有一个空闲节点且 trainee 关联 training。若全忙，先等待资源释放。不要为演练取消其他人的任务。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nsinfo -N -h -o '%N %T %C' | tee m05.before\nsqueue -a -o '%.12i %.10u %.10a %.12T %.4C %R'\nsacctmgr -nP show assoc where user=trainee format=Account,User | grep -Fx 'training|trainee'\ngrep -Eq '^c0[12] idle ' m05.before\n)"
      },
      {
        "title": "提交并捕获运行态",
        "why": "--parsable 返回作业号。-c1 申请一个 CPU，-t 1 允许运行一分钟。任务只输出执行节点、身份并等待 20 秒。代码同时核对实时指标中的作业号、账户、用户和 CPU。",
        "expect": "出现 OBSERVED、实际作业号和节点名。监控指标中运行数及分配 CPU 各增加 1，可能晚几秒更新。此时 squeue 的 %R 通常是 c01 或 c02。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nj=$(sbatch --parsable -A training -J watch-me -n1 -c1 -t 1 \\\n  -o \"$PWD/m05-%j.out\" --wrap='hostname; id -un; sleep 20')\nj=${j%%;*}\n[[ \"$j\" =~ ^[0-9]+$ ]]\necho \"$j\" | tee m05.id\npython3 - \"$j\" <<'PY' | tee m05.live\nimport sys,time,subprocess\nimport json, urllib.parse, urllib.request\ndef query(expr):\n    u='http://127.0.0.1:19090/api/v1/query?'+urllib.parse.urlencode({'query':expr})\n    with urllib.request.urlopen(u,timeout=5) as f:\n        doc=json.load(f)\n    assert doc['status']=='success', doc\n    return doc['data']['result']\nj=sys.argv[1]\nfor i in range(35):\n    q=subprocess.run(['squeue','-h','-j',j,'-o','%i|%u|%a|%T|%C|%R'],capture_output=True,text=True)\n    print(q.stdout.strip() or q.stderr.strip(),flush=True)\n    rows=query('hpc_job_cpus{job_id=\"'+j+'\",state=\"RUNNING\"}')\n    if rows:\n        print(rows)\n        labels=rows[0]['metric']\n        assert labels['user']=='trainee' and labels['account']=='training'\n        assert int(float(rows[0]['value'][1]))==1\n        print('OBSERVED',j,labels['nodelist'])\n        break\n    time.sleep(1)\nelse:\n    raise SystemExit('No live sample. Check the queue and target first.')\nPY\n)"
      },
      {
        "title": "用 sacct 确认终态并核对执行输出",
        "why": "等待终态入账。队列记录消失后仍可以从历史记账库按 ID 核验。只使用顶层分配，防止把 .batch 等步骤重复统计。",
        "expect": "作业状态 COMPLETED，退出码 0:0。分配核秒等于本次实际经过秒数乘 1，常见为 20 秒左右。training 按零费率记账。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nj=$(cat m05.id)\n[[ \"$j\" =~ ^[0-9]+$ ]]\ngrep -F \"OBSERVED $j \" m05.live\nfor i in {1..55}; do\n  sacct -X -nP -j \"$j\" -o JobIDRaw,User,Account,State,AllocCPUS,ElapsedRaw,ExitCode > m05.final\n  grep -Fq \"$j|trainee|training|COMPLETED|1|\" m05.final && break\n  sleep 1\ndone\ncat m05.final\nawk -F'|' -v id=\"$j\" '$1==id && $4==\"COMPLETED\" && $5==1 && $6>0 && $7==\"0:0\" {print \"CPU seconds\",$5*$6; ok=1} END {exit !ok}' m05.final\ncat \"m05-$j.out\"\ngrep -Fx trainee \"m05-$j.out\"\necho PASS m05\n)"
      }
    ],
    "faults": [
      {
        "symptom": "任务一直等待，或没抓到实时样本",
        "fix": "先看等待原因和历史终态。作业确已结束时先保存历史证据，再核查采样周期和 collector 健康。确认没有尚在排队的同一任务后才能重做第二步。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nj=$(cat m05.id)\nsqueue -a -j \"$j\" -o '%.10i %.12T %R'\nsinfo -N -o '%N %T %C'\nsacct -nXP -j \"$j\" -o JobIDRaw,State,Start,End\n)"
      },
      {
        "symptom": "运行曲线已经结束，今日计数尚未变化",
        "fix": "SlurmDBD 写入、sacct 轮询和 Grafana 刷新各自存在延迟。先看作业终态，再等至少一个汇总周期。跨 UTC 日期时按作业号与起止时间复查 sacct。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\nlab-admin status\nsacct -nXP -j \"$(cat m05.id)\" -o JobIDRaw,State,End,ExitCode\n)"
      }
    ]
  },
  {
    "id": "m06",
    "title": "读懂告警规则和本地通知路由",
    "goal": "故障注入前，确认规则已经加载、Alertmanager 已被发现、当前告警和历史通知能分别查询。",
    "explain": "Prometheus 对表达式周期求值。条件首次成立进入 pending，持续满足 for 后进入 firing。Alertmanager 执行分组和通知。接收端确认到达后，本实验在本机保存 webhook 事件。恢复后还要核对 resolved 通知。",
    "boundary": "通知只发送给本机教学接收端，不会给老师或厂商发消息。严禁为了触发阈值而填满磁盘或耗尽内存。",
    "deliverable": "画出 pending、firing、通知到达和 resolved 四个时间点。写出哪一段由规则持续时间控制，哪一段由 Alertmanager 分组控制。",
    "steps": [
      {
        "title": "读实际加载的规则",
        "why": "直接读取运行中的规则，不凭磁盘文件推断。核对规则名、状态、持续时间和健康字段。",
        "expect": "节点不可调度持续 4 秒会触发 HpcNodeUnavailable。采集失败、采集器不可用或数据过期另有规则。共享内存、磁盘持续超过 90% 达 2 分钟才会告警。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY' | tee m06.rules\nimport json\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19090/api/v1/rules?type=alert',timeout=5) as r:\n    groups=json.load(r)['data']['groups']\nrules={a['name']:a for g in groups for a in g['rules'] if a.get('type')=='alerting'}\nfor name,a in rules.items():\n    print(name,a['health'],a['state'],a['duration'],a['query'])\nrequired={'HpcNodeUnavailable','HpcCollectorDown','HpcExporterDown','HpcMemoryHigh','HpcDiskHigh'}\nassert required.issubset(rules)\nassert all(rules[n]['health']=='ok' for n in required)\nassert float(rules['HpcNodeUnavailable']['duration'])==4\nPY\n)"
      },
      {
        "title": "确认 Prometheus 找到了 Alertmanager",
        "why": "访问 Prometheus 的告警管理器发现接口，再从 Alertmanager 查询当前接收到的告警。地址可达与告警是否已送达收件箱需要分别验证。",
        "expect": "至少有一个活跃目标包含 19093。Alertmanager rows 为 0 表示当前列表为空，是否已具备送达能力将在下一课验证。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY' | tee m06.route\nimport json\nfrom urllib.request import urlopen\ndef get(path):\n    with urlopen('http://127.0.0.1:'+path,timeout=5) as r:\n        return json.load(r)\nmanagers=get('19090/api/v1/alertmanagers')['data']['activeAlertmanagers']\nprint(managers)\nassert any(':19093' in a['url'] for a in managers)\nalerts=get('19093/api/v2/alerts')\nassert isinstance(alerts,list)\nprint('Alertmanager rows',len(alerts))\nfor a in alerts:\n    print(a['labels'].get('alertname'),a['labels'].get('node'),a['status']['state'])\nPY\n)"
      },
      {
        "title": "区分当前告警与历史记录",
        "why": "首次练习可能没有历史。再次演练要用时间与节点关联事件，不能拿上次的恢复记录判断本轮成功。",
        "expect": "接收端按本地时间线展示最近事件。group_wait 约 1 秒，已有分组的更新约每 2 秒处理，持续异常的重复提醒间隔为 10 分钟。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nlab-monitor alerts | tee m06.current\nlab-monitor history | tee m06.history\npython3 - <<'PY'\nimport json\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n    events=json.load(r)\nassert isinstance(events,list)\nprint('Recent events',len(events))\nfor e in events[-5:]:\n    print(e['received_utc'],e['status'],e['alertname'],e.get('node'))\nPY\necho PASS m06\n)"
      }
    ],
    "faults": [
      {
        "symptom": "节点刚变更但没有通知",
        "fix": "预留采集、抓取、规则评估和通知分组的时间。短暂变化可能只达到 pending。检查标签是否为 c02 和对应告警名，再查历史时间。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\nsinfo -N -o '%N %T %E'\nlab-monitor alerts\nlab-monitor history\n)"
      },
      {
        "symptom": "Prometheus 正在报警，本地接收端没有事件",
        "fix": "依次核查规则状态、Alertmanager 是否接收到、分组窗口与本地接收端。采集器和本地收件箱共用进程，若它离线，可先从 Alertmanager 确认告警。请保留故障时间，不打印凭据。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nss -lnt | grep -E ':(19100|19090|19093)[[:space:]]'\nlab-monitor status\nlab-monitor alerts\n)"
      }
    ]
  },
  {
    "id": "m07",
    "title": "排空 c02，捕获告警并恢复节点",
    "goal": "亲手将空闲的 c02 置入 Slurm 排空状态，看到告警送达，收集原因，恢复调度并核对同一轮恢复通知。",
    "explain": "这是一次真实的调度变更。排空期间 c02 不接收新分配，c01 保持可用。第 2 步整段执行，运行时可另开 Shell.cmd 执行 lab-monitor alerts 观察。对照调度状态、监控指标、规则与收件箱四层证据，分辨计划维护和设备故障。",
    "boundary": "限本机空闲专用实验集群，仅操作 c02。服务正常运行时约 120 秒自动回退。不要并行在多处重复触发。严禁在生产集群执行本课。",
    "deliverable": "留下排空原因、影响节点、另一节点状态、送达与恢复时间、指纹、复测计划。所有文件以 m07. 开头。",
    "steps": [
      {
        "title": "检查空闲窗口和影响范围",
        "why": "仅在本机独占练习时执行。确认控制器健康、两个节点都空闲、没有排队任务、没有上一轮未清除的故障。",
        "expect": "出现 READY_TO_DRAIN，并且人工确认没有其他人正在实验。任何已有排空原因都要先查明，不能接管他人的维护。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nsinfo -N -h -o '%N|%T|%C|%E' | tee m07.before\nsqueue -a -h -o '%i|%T|%R' | tee m07.queue\ntest ! -s m07.queue\ngrep -q '^c01|idle|' m07.before\ngrep -q '^c02|idle|' m07.before\nlab-monitor status\nlab-monitor alerts\necho READY_TO_DRAIN\n)"
      },
      {
        "title": "执行一次有回退保护的排空演练",
        "why": "此段要完整发送。先记录本轮开始时间和旧事件，排空后由 EXIT 钩子保护恢复。规则持续 4 秒后才会触发，保留节点原因和告警，再恢复并等待 resolved。",
        "expect": "看到 DRAIN、PASS firing、PASS resolved 和 c02 回到 idle。保留 m07.reason 的时间与原因。若终端中断，用 Shell.cmd 确认并优先恢复本轮状态。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\ntest -z \"$(squeue -a -h -o '%i')\"\ntest \"$(sinfo -N -h -n c02 -o '%T')\" = idle\ntest \"$(sinfo -N -h -n c01 -o '%T')\" = idle\npython3 - <<'PY'\nimport json\nfrom pathlib import Path\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n    Path('m07.prior').write_text(json.dumps(json.load(r)))\nPY\ndate -u +%s | tee m07.start\nlab-monitor drain\ntrap 'lab-monitor restore' EXIT\nsinfo -R | tee m07.reason\nscontrol show node c02 | tee m07.drain\ngrep -qi 'DRAIN' m07.drain\nlab-monitor wait firing | tee m07.firing\ngrep -F 'PASS firing' m07.firing\nlab-monitor alerts | tee m07.active\nsinfo -N -o '%N %T %C %E' | tee m07.impact\nlab-monitor restore\ntrap - EXIT\nlab-monitor wait resolved | tee m07.resolved\ngrep -F 'PASS resolved' m07.resolved\ndate -u +%s | tee m07.end\nsinfo -N -h -o '%N|%T|%C|%E' | tee m07.after\ngrep -q '^c02|idle|' m07.after\nlab-monitor history | tee m07.history\n)"
      },
      {
        "title": "核对本轮送达的两条通知",
        "why": "从接收端排除旧事件，按告警名、节点、启动时间和指纹配对。若重复演练，不能只搜索历史中是否曾有 resolved。",
        "expect": "同一轮出现 c02 的 firing 和 resolved，随后 PASS m07。告警已恢复与计算可用还需要分别验证，第 8 课会在 c02 上实际执行命令。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY'\nimport json\nfrom pathlib import Path\nfrom urllib.request import urlopen\nold=json.loads(Path('m07.prior').read_text())\nwith urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n    events=json.load(r)\nnow=[e for e in events if e not in old and e.get('node')=='c02' and e['alertname']=='HpcNodeUnavailable']\nfor e in now:\n    print(e['received_utc'],e['status'],e['node'],e['startsAt'],e['fingerprint'])\npairs=[(a,b) for i,a in enumerate(now) for b in now[i+1:]\n       if a['status']=='firing' and b['status']=='resolved'\n       and (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])]\nassert pairs, 'Missing matching notifications for this run'\nPath('m07.pair').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))\nPY\ngrep -q '^c02|idle|' m07.after\nlab-monitor alerts\necho PASS m07\n)"
      }
    ],
    "faults": [
      {
        "symptom": "演练被中断，或 c02 仍处于排空",
        "fix": "先核对这是本轮教学排空。若是，立即在专用终端执行 lab-monitor restore，再执行 lab-monitor wait resolved 并重复查看 sinfo。120 秒自动回退是兜底措施，仍须检查恢复结果。切勿对未知原因使用强制恢复。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\nsinfo -R\nscontrol show node c02\nlab-monitor alerts\nlab-monitor history\n)"
      },
      {
        "symptom": "节点已空闲但缺少匹配通知",
        "fix": "保留 m07.firing、m07.resolved 和 m07.active。先等组更新并检查通知时间，确认通知已送达后再执行第 3 步。若旧轮仍在处理中，避免短时间反复排空，交给管理员查路由与收件箱。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nlab-monitor status\nlab-monitor alerts\nlab-monitor history\nsinfo -N -o '%N %T %E'\n)"
      }
    ]
  },
  {
    "id": "m08",
    "title": "回放故障窗口，验证计算真正恢复",
    "goal": "对照第 7 课事件，用 Prometheus 时间范围查询回放 c02 的可用性，再指定它运行一次真实任务。",
    "explain": "恢复时要检查调度状态、指标恢复、通知送达和计算验证。只看到面板由红变绿时，还不能判断执行环境是否已经可用。第 7 课刚完成时效果最佳。",
    "boundary": "先完成第 7 课。最后一步将新增一笔 training 零费率作业。查询历史不需要再次触发故障。",
    "deliverable": "交接时附 m08.timeline、m08.range 和 m08.probe。分别说明影响时段、c01 是否可用及新任务是否在目标节点完成。",
    "steps": [
      {
        "title": "还原通知时间线",
        "why": "对照事件的 startsAt、endsAt 和接收时间。规则开始时间与收到第一条通知的时间之间包含判断和投递延迟。",
        "expect": "读到同一告警的触发和恢复时间。通知间隔只说明接收端看到异常的时间区间，不能直接当作故障持续时间或恢复考核值。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest -s m07.pair || { echo '请先完成第 7 课'; exit 1; }\npython3 - <<'PY' | tee m08.timeline\nfrom pathlib import Path\nfrom datetime import datetime\nimport json\na,b=json.loads(Path('m07.pair').read_text())\ndef utc(value):\n    return datetime.fromisoformat(value.replace('Z','+00:00'))\nassert (a['status'],b['status'])==('firing','resolved')\nassert a['startsAt']==b['startsAt'] and a['fingerprint']==b['fingerprint']\nprint('Node',a['node'],'Alert',a['alertname'])\nprint('Start',a['startsAt'],'End',b['endsAt'])\nprint('Firing delivered',a['received_utc'])\nprint('Resolved delivered',b['received_utc'])\nprint('Notification interval (s)',(utc(b['received_utc'])-utc(a['received_utc'])).total_seconds())\nPY\n)"
      },
      {
        "title": "查询两台节点的历史数据",
        "why": "选取第 7 课开始前 10 秒到恢复确认之间，每 2 秒求值一次。对照 c01 与 c02，区分局部不可用和整套采集异常。",
        "expect": "c02 出现 0，随后回到 1。c01 在该窗口持续为 1。可在 Grafana.cmd 的集群运行面板查看可用节点数下降及回升，超出近期窗口时以命令中的时段核对。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY' | tee m08.range\nimport json,urllib.parse,urllib.request,datetime\nfrom pathlib import Path\nstart=int(Path('m07.start').read_text())-10\nend=int(Path('m07.end').read_text())\nassert 0<end-start<240\nparams={'query':'hpc_node_available{job=\"hpc-lab\"}','start':start,'end':end,'step':'2s'}\nu='http://127.0.0.1:19090/api/v1/query_range?'+urllib.parse.urlencode(params)\nwith urllib.request.urlopen(u,timeout=5) as f:\n    data=json.load(f)['data']['result']\nnodes={}\nfor series in data:\n    n=series['metric']['node']\n    nodes[n]=[float(v) for t,v in series['values']]\n    print(n,[(datetime.datetime.fromtimestamp(t,datetime.timezone.utc).strftime('%H:%M:%S'),v) for t,v in series['values']])\nassert 0 in nodes['c02'] and nodes['c02'][-1]==1\nassert min(nodes['c01'])==1\nPY\n)"
      },
      {
        "title": "指名 c02 做计算复测",
        "why": "只在空闲状态下运行。--immediate=15 让请求无法及时获配时直接报错。返回主机名和当前用户，证明任务实际落到 c02。",
        "expect": "出现数字作业号、c02、trainee，最后为 PASS m08。若有新告警，请按独立事件处理，勿直接关闭工单。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\ntest \"$(sinfo -N -h -n c02 -o '%T')\" = idle\nsrun -A training -N1 -n1 -c1 -w c02 --immediate=15 -t 1 \\\n  bash -c 'echo \"$SLURM_JOB_ID $(hostname) $(id -un)\"' </dev/null | tee m08.probe\ngrep -Eq '^[0-9]+ c02 trainee$' m08.probe\ntest -s m08.range\nlab-monitor alerts\necho PASS m08\n)"
      }
    ],
    "faults": [
      {
        "symptom": "时间范围没有 0，或没有任何样本",
        "fix": "核对演练与 Prometheus 的数据保留窗口、采样间隔、时间戳单位和服务启动时间。若旧数据已过期，记录证据缺失。确认有新的空闲窗口后才可另做一轮。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndate -u\ncat m07.start m07.end m07.pair\nlab-monitor status\n)"
      },
      {
        "symptom": "c02 状态正常，但测试作业无法运行",
        "fix": "区分节点已被他人占用、账户受限、节点失联与作业启动错误。已有任务时先等其结束。若执行失败，附作业号与时间转交工程师，暂缓结案。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nsinfo -N -o '%N %T %C %E'\nscontrol show node c02\nsqueue -a -o '%.10i %.12a %.12T %R'\nlab-admin status\n)"
      }
    ]
  },
  {
    "id": "m09",
    "title": "交班前复检，制作可复核的巡检包",
    "goal": "把本次演练和恢复证据整理成一份带时间、对应作业号、异常处置、待办和校验清单的交接包。",
    "explain": "值班交接需要讲清楚观察到的事实、采取的操作、结论的证据和仍然未知的部分。以 UTC 排时间线。面向主管保留影响和结论，工程师需要的命令输出放附件。只归档本次训练生成的指定文件。",
    "boundary": "交接包留在学员家目录，本课不会发送消息或上传。生产时先按管理制度审批和脱敏，勿将令牌、完整配置或受试者数据附入工单。",
    "deliverable": "输出 ~/hpc-labs/monitor-labs/handover-时间-随机值.tar.gz。交接前补充工单号、责任人、未决事项、下次复查时间和接收确认。",
    "steps": [
      {
        "title": "恢复后重新巡检",
        "why": "第 7、8 课做完后先查当前状态。演练期间的故障历史要保留，当前活跃告警需要单独判读。 启动后首次抓取、自动备份和告警恢复可能尚未结束。每次巡检限时 10 秒，未通过时等 4 秒，最多检查 8 次。",
        "expect": "看到 PASS inspection，节点无异常排空，检查是否存在未处置的其他告警。任何异常都应列入待办，先排查再生成正常交接包。 若持续未通过，查看 m09.inspect 和 lab-monitor alerts，核对采集目标与最近备份。已启用 AI 时再查 lab-gpu status。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ntest -s m07.pair && test -s m08.probe || { echo '请完成第 7、8 课'; exit 1; }\nfor attempt in {1..8}; do\n  if timeout -k 2s 10s lab-monitor inspect > m09.inspect 2>&1 && grep -Fxq 'PASS inspection' m09.inspect; then\n    break\n  fi\n  cat m09.inspect >&2\n  if (( attempt == 8 )); then\n    echo '复检仍有异常，请核查采集目标、最近自动备份和活跃告警。' >&2\n    lab-monitor alerts >&2 || true\n    exit 1\n  fi\n  printf '巡检第 %s 次未通过，4 秒后复查。\\n' \"$attempt\" >&2\n  sleep 4\ndone\ncat m09.inspect\ndate -u +%FT%TZ | tee m09.time\nlab-monitor alerts | tee m09.alerts\nsinfo -N -h -o '%N|%T|%C|%E' | tee m09.nodes\nsqueue -a -o '%.12i %.10a %.12T %R' | tee m09.queue\n)"
      },
      {
        "title": "按本轮时间和指纹生成交接摘要",
        "why": "从实际收件箱证据提取时间，从恢复作业提取执行节点和编号，避免把旧一轮的成功结果当成本次结论。",
        "expect": "摘要列出当前事件、两次接收时间、复测作业号与人工确认项。若提示旧文件，重新执行第 8 课复测并做本课第 1 步。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\npython3 - <<'PY'\nimport json\nfrom pathlib import Path\na,b=json.loads(Path('m07.pair').read_text())\njob,node,user=Path('m08.probe').read_text().strip().split()\nassert (a['node'],a['status'],b['status'])==('c02','firing','resolved')\nassert a['fingerprint']==b['fingerprint'] and a['startsAt']==b['startsAt']\nassert node=='c02' and user=='trainee' and job.isdigit()\nfor name in ['m08.timeline','m08.range','m08.probe','m09.inspect']:\n    assert Path(name).stat().st_mtime>=Path('m07.pair').stat().st_mtime,name\nlines=[\n    'UTC 复检 '+Path('m09.time').read_text().strip(),\n    '集群 hpc-lab，专用实验环境，c02 计划排空演练',\n    '影响范围为 c02 暂停接受新分配，c01 的观测见 m08.range',\n    '事件 '+a['alertname']+'  指纹 '+a['fingerprint'],\n    '触发送达 '+a['received_utc']+'  恢复送达 '+b['received_utc'],\n    '已恢复调度，复测作业 '+job+' 在 '+node+' 以 '+user+' 执行',\n    '待人工复核 m09.alerts 与 m09.queue 及未决事项',\n    '交班人 ______ 接班人 ______ 工单号 ______ 下一次复查 ______'\n]\ntext='\\n'.join(lines)+'\\n'\nPath('m09.summary').write_text(text)\nprint(text)\nPY\n)"
      },
      {
        "title": "保存独立副本并逐项核验",
        "why": "只复制指定输出到新的时间目录。生成 SHA-256 清单，再从压缩包读取每一项比对，确保交付件与原始内容一致。",
        "expect": "出现 15 个 OK，最后显示压缩包路径和 PASS m09。每次运行生成新的副本，重新练习不会覆盖已归档的时间目录。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nd=$(mktemp -d \"$PWD/handover-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX\")\ncp m07.{before,reason,drain,impact,after,pair} m08.{timeline,range,probe} \\\n   m09.{time,inspect,alerts,nodes,queue,summary} \"$d/\"\n(cd \"$d\" && sha256sum m0* > SHA256SUMS && sha256sum -c SHA256SUMS)\ntar -czf \"$d.tar.gz\" -C \"$d\" .\npython3 - \"$d.tar.gz\" <<'PY'\nimport sys,tarfile,hashlib\nwith tarfile.open(sys.argv[1],'r:gz') as pack:\n    lines=pack.extractfile('./SHA256SUMS').read().decode().splitlines()\n    assert len(lines)==15\n    for line in lines:\n        digest,name=line.split()\n        assert hashlib.sha256(pack.extractfile('./'+name).read()).hexdigest()==digest\n    print('Verified',len(lines),'evidence files',sys.argv[1])\nPY\necho PASS m09\n)"
      }
    ],
    "faults": [
      {
        "symptom": "缺少文件或复测早于当前演练",
        "fix": "核对演练指纹、采样时间和验收作业。第 7 课重跑后，第 8 课及本课也需用新数据复核。不要拼接不同批次的证据。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\nls -lt m07.* m08.* m09.*\ncat m07.pair\ncat m08.probe\n)"
      },
      {
        "symptom": "归档失败或 SHA-256 不一致",
        "fix": "保留失败文件，检查容量、inode、读写权限和归档期间是否有人改动。确认原始证据可靠后，在独立目录重新制作。校验值只用于检查文件一致性。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/monitor-labs\"\ncd \"$HOME/hpc-labs/monitor-labs\"\ndf -hP \"$HOME\"\ndf -iP \"$HOME\"\nls -ld handover-*\n)"
      }
    ]
  },
  {
    "id": "s01",
    "title": "确认 NFS 挂载和访问身份",
    "goal": "双击 Shell.cmd 进入实训终端。按身份、协议、挂载点、应用读写的顺序验证共享存储，建立第一份存储巡检记录。",
    "explain": "从 HCIP 数通的角度看，能访问服务端地址只说明网络有通路。NFS 客户端还要挂到正确的导出目录，文件操作才会落到共享存储。门户里的 trainee 负责教学管理，后续用 lab-as 切换到课题组成员，每条命令结束后自动回到 trainee。",
    "boundary": "NFS 服务端和客户端位于同一台电脑的隔离网络内，两个逻辑节点继承挂载点。Linux 的 UID 和 GID 在本机统一，现场还需核对多机身份映射、网络访问控制和授权策略。",
    "deliverable": "保留 s01.mount、s01.sockets、s01.status，画出控制器与计算节点访问共享目录的路径。输出保存在 ~/hpc-labs/storage-labs/。",
    "steps": [
      {
        "title": "先定位控制器和集群",
        "why": "完成实验环境安装后，使用 Shell.cmd 进入专用挂载和网络命名空间。每段命令整体发送，看到提示符返回后继续。",
        "expect": "当前用户 trainee、主机 control、集群 hpc-lab，控制器 UP。请勿改在普通 WSL 或生产集群执行这些训练命令。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ndate -u +%FT%TZ | tee s01.time\nid\nhostname\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol ping\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\ncommand -v lab-storage lab-backup lab-as\n)"
      },
      {
        "title": "确认目录确实落在 NFS 上",
        "why": "findmnt -T 按路径反查实际文件系统。记录 SOURCE、TARGET、FSTYPE 与挂载参数。若挂载缺失，在同名本地目录继续写入会造成数据分叉。",
        "expect": "预期来源 127.0.0.1:/，类型 nfs4，挂载参数包含 vers=4.2、proto=tcp、port=2049 和 sec=sys，ss 可查服务端监听。服务端使用 root_squash，访问以成员身份实测。df 反映挂载视图，不能代替分组配额。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nfindmnt -T /shared -o TARGET,SOURCE,FSTYPE,OPTIONS | tee s01.mount\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\ndf -hP /shared\ndf -iP /shared\nss -lnt | tee s01.sockets\n)"
      },
      {
        "title": "核验两个课题组和三类目录",
        "why": "对照核验服务状态、身份、补充组、父目录与分类目录的实际属组。后续所有操作仅使用合成样本。",
        "expect": "项目根目录预期 2750，raw、derived、release 子目录预期 2770。raw 存原始输入，derived 存处理结果，release 存待交付副本。记录目录属主、属组及模式位。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-storage status | tee s01.status\ngrep -F 'PASS storage' s01.status\nfor g in brain signal; do\n  u=\"${g}01\"\n  lab-as \"$u\" id\n  lab-as \"$u\" stat -c '%n %a %U:%G' \"/shared/$g\" \"/shared/$g\"/{raw,derived,release}\ndone\ntest -s s01.mount\necho PASS s01\n)"
      }
    ],
    "faults": [
      {
        "symptom": "能看到 /shared，但文件系统类型与预期不符",
        "fix": "暂停写入，确认入口使用本版本的 Shell.cmd。若仍不对，记录挂载信息并用 lab-storage status 排查存储服务，不在同名目录手工补文件。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nhostname\nfindmnt -T /shared -o TARGET,SOURCE,FSTYPE,OPTIONS\nlab-storage status\n)"
      },
      {
        "symptom": "NFS 已挂载，成员仍然无法进入目录",
        "fix": "逐级核对数值 UID、GID、补充组和父目录进入权限。先定位身份映射和目录策略，不开放所有人读写。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 id\nlab-as brain01 ls -ldn /shared /shared/brain /shared/brain/raw\nlab-as signal01 id\n)"
      }
    ]
  },
  {
    "id": "s02",
    "title": "实测组内协作与跨组拒绝",
    "goal": "让 brain01 创建文件，brain02 读取并追加一次复核信息，signal01 反向验证读写均被拒绝。",
    "explain": "目录的 setgid 位使新文件继承目录所属组。进入目录需要执行位，创建及移除文件还受父目录写入权限约束。指定组内共享权限后，再由另外两个独立身份测试，避免只看 ls -l 就认定隔离有效。",
    "boundary": "目录权限独立于 Slurm 作业账户与 CPU 配额。本课只验证文件共享，不更改项目成员、计费账户或全局权限。",
    "deliverable": "生成成员、所属组、文件路径、实际读取、实际写入五列权限矩阵。用 s02.created、s02.shared 和 s02.denied 作为证据。",
    "steps": [
      {
        "title": "用个人身份创建唯一的练习文件",
        "why": "运行前再次检查集群与挂载。每轮生成独立名称，使用排他创建，防止同名覆盖。只在 derived 分类下生成几行非敏感文字。",
        "expect": "出现 660 brain01 lab-brain，说明文件只有属主和所属组可读写。s02.path 记录本轮相对路径。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=\"derived/team-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt\"\nlab-as brain01 bash -c '\nset -euo pipefail\nset -C\numask 007\np=\"/shared/brain/$1\"\nprintf \"%s\\n\" \"training brain01\" > \"$p\"\nchmod 660 \"$p\"\nstat -c \"%a %U %G %n\" \"$p\"\n' probe \"$f\" | tee s02.created\necho \"$f\" | tee s02.path\ngrep -F '660 brain01 lab-brain' s02.created\n)"
      },
      {
        "title": "由同组成员完成复核",
        "why": "检查 brain02 的补充组，先读后写。重复执行本步骤时跳过已存在的复核行。",
        "expect": "文件所有者仍是 brain01，另一位成员写入的 review brain02 可由原作者读回。此时组内正向测试通过。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s02.path)\n[[ \"$f\" =~ ^derived/team-[a-f0-9]{32}\\.txt$ ]]\nlab-as brain02 id\nlab-as brain02 bash -c '\nset -eu\np=\"/shared/brain/$1\"\ngrep -Fx \"training brain01\" \"$p\"\nif ! grep -Fxq \"review brain02\" \"$p\"; then\n  printf \"%s\\n\" \"review brain02\" >> \"$p\"\nfi\n' probe \"$f\"\nlab-as brain01 cat \"/shared/brain/$f\" | tee s02.shared\ngrep -Fx 'review brain02' s02.shared\n)"
      },
      {
        "title": "反向核验其他课题组的访问",
        "why": "只尝试以读、写方式打开文件，不会截断也不向文件写入。仅当操作系统明确返回权限拒绝时才算通过。",
        "expect": "看到 DENY read 和 DENY write。cmp 没有差异且最终显示 PASS s02，确认拒绝的是权限请求，原文件存在且内容未变。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s02.path)\n[[ \"$f\" =~ ^derived/team-[a-f0-9]{32}\\.txt$ ]]\nlab-as signal01 id\nlab-as signal01 python3 -c '\nimport os, sys\nfor mode,name in [(os.O_RDONLY,\"read\"),(os.O_WRONLY,\"write\")]:\n    try:\n        fd=os.open(sys.argv[1],mode)\n    except PermissionError:\n        print(\"DENY\",name)\n    else:\n        os.close(fd)\n        raise SystemExit(\"Unexpected cross-project access\")\n' \"/shared/brain/$f\" | tee s02.denied\ngrep -Fx 'DENY read' s02.denied\ngrep -Fx 'DENY write' s02.denied\nlab-as brain01 cat \"/shared/brain/$f\" | cmp - s02.shared\necho PASS s02\n)"
      }
    ],
    "faults": [
      {
        "symptom": "同组成员读得到却不能写",
        "fix": "看文件的所属组及组可写位。若服务端与客户端支持 ACL，再看 mask 的有效范围。确认当前策略后仅修正实验文件，避免递归修改项目树。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s02.path)\nlab-as brain02 id\nlab-as brain01 stat -c '%n %a %U:%G' /shared/brain/derived \"/shared/brain/$f\"\nlab-as brain01 getfacl \"/shared/brain/$f\"\n)"
      },
      {
        "symptom": "跨组测试显示文件不存在或意外允许",
        "fix": "文件不存在不算权限拒绝。先核对路径和挂载。意外放行时停止实验，记录涉及的用户、目录层级和有效组，交管理员核查后再继续。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ncat s02.path\nlab-as brain01 stat \"/shared/brain/$(cat s02.path)\"\nlab-as signal01 id\nlab-as brain01 ls -ld /shared/brain /shared/brain/derived\n)"
      }
    ]
  },
  {
    "id": "s03",
    "title": "跨节点提交作业并交叉读取文件",
    "goal": "以 brain01 身份在 c01 写入一份合成结果，再用 brain02 在 c02 读取它，核对执行节点、挂载来源、作业号和内容指纹。",
    "explain": "共享存储要在计算作业中验证。单看控制器的挂载结果可能漏掉执行环境的问题。指定计算节点后，先写入、关闭文件，再从第二个节点打开。对照两侧输出，从身份、目录与调度三个角度确认数据可见性。",
    "boundary": "会产生两笔真实教学作业和少量合成数据。两个节点在同一台主机内，共享挂载来源，不能据此推断两台物理服务器之间的传播时延。",
    "deliverable": "交班材料中保留两笔作业号、用户、节点、共享路径和一致的 SHA-256。若切换了身份，请分别记录两个 UID。",
    "steps": [
      {
        "title": "检查两个节点和项目资源",
        "why": "先确认两个成员都有关联，队列无阻塞。此实验顺序提交两笔短作业，每次申请 1 CPU。",
        "expect": "两个节点应都空闲，brain01、brain02 均关联 brain。若有计算任务或排空，先等有效资源窗口。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nsinfo -N -h -o '%N|%T|%C' | tee s03.nodes\nsacctmgr -nP show assoc where account=brain format=Account,User | tee s03.assoc\nfor u in brain01 brain02; do\n  grep -Fx \"brain|$u\" s03.assoc\ndone\ngrep -q '^c01|idle|' s03.nodes\ngrep -q '^c02|idle|' s03.nodes\n)"
      },
      {
        "title": "在 c01 生成结果和 SHA-256",
        "why": "使用排他创建，任务内部再验证一次 NFS。--immediate=15 在资源迟迟不能获配时结束等待。-t 1 为一分钟时限。",
        "expect": "看到 c01、brain01、数字作业号、挂载来源和 64 位十六进制 SHA-256。控制端只保存输出，本轮没有向 c02 复制文件。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=\"derived/node-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt\"\nlab-as brain01 srun -A brain -J nfs-put -w c01 -N1 -n1 -c1 -t 1 --immediate=15 bash -c '\nset -euo pipefail\nset -C\numask 007\np=\"/shared/brain/$1\"\nfindmnt -n -T /shared -o FSTYPE | grep -Ex \"nfs4?\"\nfindmnt -n -T /shared -o SOURCE\necho \"JOB $SLURM_JOB_ID $(hostname) $(id -un)\"\nprintf \"synthetic result from %s job %s\\n\" \"$(hostname)\" \"$SLURM_JOB_ID\" > \"$p\"\nchmod 660 \"$p\"\nsha256sum \"$p\"\n' transfer \"$f\" | tee s03.put\necho \"$f\" | tee s03.path\ngrep -E '^JOB [0-9]+ c01 brain01$' s03.put\n)"
      },
      {
        "title": "在 c02 读取并逐值比较",
        "why": "在不同的执行节点切换成员身份。验证调度结果、文件内容与指纹三项都正确。",
        "expect": "读取作业运行在 c02，文件中记录的是 c01 的写入任务。两边指纹完全一致，最后输出 SAME SHA256。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=$(cat s03.path)\n[[ \"$f\" =~ ^derived/node-[a-f0-9]{32}\\.txt$ ]]\nlab-as brain02 srun -A brain -J nfs-get -w c02 -N1 -n1 -c1 -t 1 --immediate=15 bash -c '\nset -euo pipefail\np=\"/shared/brain/$1\"\nfindmnt -n -T /shared -o FSTYPE | grep -Ex \"nfs4?\"\nfindmnt -n -T /shared -o SOURCE\necho \"JOB $SLURM_JOB_ID $(hostname) $(id -un)\"\ncat \"$p\"\nsha256sum \"$p\"\n' transfer \"$f\" | tee s03.get\ngrep -E '^JOB [0-9]+ c02 brain02$' s03.get\ngrep -F 'synthetic result from c01 job' s03.get\na=$(awk 'length($1)==64 {print $1}' s03.put)\nb=$(awk 'length($1)==64 {print $1}' s03.get)\n[[ \"$a\" =~ ^[a-f0-9]{64}$ ]]\ntest \"$a\" = \"$b\"\necho \"SAME SHA256 $a\"\necho PASS s03\n)"
      }
    ],
    "faults": [
      {
        "symptom": "控制器能读，计算节点却找不到路径",
        "fix": "对照任务内部的 findmnt 输出。先查节点实际挂载、导出来源和路径，再查成员权限。若作业命令显示路径缺失，不要在计算节点手工创建同名本地目录。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ncat s03.path\nfindmnt -T /shared\nscontrol show node c02\nlab-storage status\n)"
      },
      {
        "symptom": "srun 未分配到指定节点",
        "fix": "核对节点状态、组内总并发和个人提交上限。被调度器拒绝时首先处理账户或资源问题，只有分配完成后文件访问失败才转入存储排障。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nsinfo -N -o '%N %T %C %E'\nlab-as brain01 squeue -o '%.10i %.12a %.12T %R'\nsacctmgr -nP show assoc where account=brain format=Account,User,GrpTRES,MaxSubmitJobs\n)"
      }
    ]
  },
  {
    "id": "s04",
    "title": "把原始、衍生与交付文件分别编目",
    "goal": "创建三份固定的非敏感样本，给每一份登记项目内路径、分类、标题和来源说明，核对记录与文件对应关系。",
    "explain": "原始输入、处理过程中的结果、准备交付的副本应分别存放。目录规定用途，元数据说明来源和处理关系。这里以演示文件练习登记，真实研究还应由团队定义项目编号、数据字典、脱敏状态、许可范围与保留期。",
    "boundary": "使用内置合成文件。release 只是项目内部目录，放入该目录不会自动向他人开放访问，也不代表管理方已经批准公开。",
    "deliverable": "整理一份三行清单，包含相对路径、数据分类、标题、来源和文件指纹。说明不同版本之间的处理依赖。",
    "steps": [
      {
        "title": "生成专用合成样本",
        "why": "由 brain01 在项目内生成固定样本。工具只创建缺少的文件，遇到同名不同内容时应停下来核对，不能覆盖原件。",
        "expect": "应有三个普通文件。后面的编目路径从项目根目录开始，不能写成 Windows 盘符或包含其他项目的绝对路径。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nlab-as brain01 lab-catalog sample | tee s04.sample\nfor f in raw/demo.txt derived/demo-summary.txt release/demo-report.txt; do\n  lab-as brain01 stat -c '%n %s bytes %a %U:%G' \"/shared/brain/$f\"\ndone\n)"
      },
      {
        "title": "为三类数据分别登记来源",
        "why": "add 登记当前已有文件。相同内容重复登记时可沿用已有版本。变更标题和说明请用下一课的 update。",
        "expect": "每个条目均应返回成功。首次登记会生成版本记录，重复学习时版本号可能大于 1。说明里的来源关系由操作者填写，需要人工复核。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 lab-catalog add raw/demo.txt --title '合成原始输入' --note '本机教学样本，不含受试者信息' | tee s04.raw\nlab-as brain01 lab-catalog add derived/demo-summary.txt --title '练习汇总' --note '关联 raw/demo.txt，示范处理结果' | tee s04.derived\nlab-as brain01 lab-catalog add release/demo-report.txt --title '练习报告' --note '关联 derived/demo-summary.txt，仅供组内复核' | tee s04.release\nfor t in raw derived release; do\n  grep -F 'PASS catalog-add' \"s04.$t\"\ndone\n)"
      },
      {
        "title": "按组查询并逐项复核文件",
        "why": "切换到 brain02 查询目录，确认编目面向课题组。以原始样本为例看详细记录，并重新读取三份文件检查完整性。",
        "expect": "组员可以列出三条记录，三份文件均通过校验。检查分类、文件大小、用户和 SHA-256。列表里可能还有上次练习记录。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain02 lab-catalog list | tee s04.list\nlab-as brain02 lab-catalog show raw/demo.txt | tee s04.record\nfor f in raw/demo.txt derived/demo-summary.txt release/demo-report.txt; do\n  grep -F \"$f\" s04.list\n  lab-as brain01 lab-catalog verify \"$f\" | grep -F 'PASS catalog-verify'\ndone\necho PASS s04\n)"
      }
    ],
    "faults": [
      {
        "symptom": "sample 遇到同名不同内容",
        "fix": "暂停重复创建，先对照历史版本和现有文件路径。必要时将完整版本恢复到新文件，在授权后处理冲突。不要把未知内容重新登记为正确基线。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 stat /shared/brain/raw/demo.txt\nlab-as brain01 sha256sum /shared/brain/raw/demo.txt\nlab-as brain01 lab-catalog history raw/demo.txt\n)"
      },
      {
        "symptom": "目录里有文件，list 中没有记录",
        "fix": "核对项目身份和相对路径。存入文件不会自动补齐业务元数据。先确认来源、权限和内容，再按本课第二步单独登记。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 id\nlab-as brain01 ls -la /shared/brain/derived\nlab-as brain01 lab-catalog list\n)"
      }
    ]
  },
  {
    "id": "s05",
    "title": "修改元数据，保留版本和内容证据",
    "goal": "练习在不修改原文件的前提下修订元数据。让另一位组员查看版本历史，并确认相同登记不会意外重置说明。",
    "explain": "把文件本身与描述信息分开核验。改标题、来源或复核说明属于元数据变更。内容发生变化则需要先核查原因与来源，不能用更新说明掩盖异常。SHA-256 可帮助核对两个版本的字节内容是否相同。",
    "boundary": "本课只修改第 4 课生成的合成数据说明。演练记录不等同于正式科研审批，须按现场制度补充责任人与审批依据。",
    "deliverable": "将 s05.before、s05.after、s05.history 与前后文件指纹放到同一复核记录，写出操作者、时间、改动字段及内容是否改变。",
    "steps": [
      {
        "title": "捕获修订前的记录",
        "why": "先完成第 4 课。本轮只改教学数据说明。先保存内容指纹和元数据记录，确保文件已有可信基线。",
        "expect": "s05.before 和 s05.prehash 分别保存元数据与文件指纹。若 verify 报错，先查备份和历史，暂缓修订。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 lab-catalog verify raw/demo.txt | grep -F 'PASS catalog-verify'\nlab-as brain01 lab-catalog show raw/demo.txt | tee s05.before\nlab-as brain01 sha256sum /shared/brain/raw/demo.txt | tee s05.prehash\ndate -u +%FT%TZ | tee s05.utc\n)"
      },
      {
        "title": "修订标题与复核说明",
        "why": "将本次复核时间放入说明，便于回看不同轮次。此处单独执行 update，避免误以为重新 add 就会覆盖旧标题。",
        "expect": "当前记录的说明应包含本轮时间。若同一段命令在内容未变化时重复执行，允许工具复用已有记录。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nstamp=$(cat s05.utc)\nnote=\"内部练习复核 $stamp\"\nlab-as brain01 lab-catalog update raw/demo.txt --title '合成输入（已复核）' --note \"$note\" | tee s05.updated\ngrep -F 'PASS catalog-update' s05.updated\nlab-as brain02 lab-catalog show raw/demo.txt | tee s05.after\ngrep -F \"$stamp\" s05.after\n)"
      },
      {
        "title": "比对历史和文件指纹",
        "why": "用另一个组员的视角复查版本。对照元数据更新前后的内容指纹，最后重新验证目录项。",
        "expect": "可以看到历史记录与最新复核说明，cmp 无输出表明前后两个 SHA-256 一致，内容校验仍成功。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain02 lab-catalog history raw/demo.txt | tee s05.history\ngrep -F \"$(cat s05.utc)\" s05.history\nlab-as brain01 sha256sum /shared/brain/raw/demo.txt | tee s05.posthash\ncmp s05.prehash s05.posthash\nlab-as brain02 lab-catalog verify raw/demo.txt | grep -F 'PASS catalog-verify'\necho PASS s05\n)"
      }
    ],
    "faults": [
      {
        "symptom": "修改后另一位成员看不到记录",
        "fix": "检查二人是否在同一课题组以及相对路径是否一致。若一方查询出现权限错误，应先核实成员授权，避免直接导出完整目录给对方。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 id\nlab-as brain02 id\nlab-as brain01 lab-catalog show raw/demo.txt\nlab-as brain02 lab-catalog show raw/demo.txt\n)"
      },
      {
        "symptom": "verify 提示 CHANGED 或 MISSING",
        "fix": "CHANGED 表示内容发生变化，MISSING 表示记录对应的文件不存在。记录最早发现时间，暂停写入，按第 8、9 课的原则选择已验证版本并先隔离对比。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-as brain01 lab-catalog history raw/demo.txt\nlab-as brain01 stat /shared/brain/raw/demo.txt\nlab-backup list brain\n)"
      }
    ]
  },
  {
    "id": "s06",
    "title": "验证磁盘硬限额和告警恢复",
    "goal": "查清两个课题组的独立 XFS 项目配额，在专用测试项目中实际触碰硬限额，检查 Prometheus、Alertmanager 和本地通知记录。",
    "explain": "CPU 同时分配上限由 Slurm 管理。项目目录占用空间由服务端 XFS 项目配额管理，同一组不同用户生成的文件会共同消耗额度。实验环境为超额演练单设 brain-test，使用小额度验证写入受限，不侵占 brain 主项目的配额。",
    "boundary": "不要自行用 dd、fallocate 或循环写入填满 /shared、系统盘或个人目录。练习只使用 lab-storage exercise brain 的独立测试区。",
    "deliverable": "汇总主项目额度、测试额度、实际受限证据、告警名、收件时间、解除时间和回退结果。",
    "steps": [
      {
        "title": "读出主项目的限额与用量",
        "why": "核对完整共享卷概况，再分别查询两个项目。注意大小单位，1 MiB 等于 1,048,576 字节。",
        "expect": "初始硬限额 brain 为 128 MiB、signal 为 96 MiB。用量因前面实验而变化。目录使用量不能直接用共享卷已用容量替代。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\ndf -hP /shared\nlab-storage quota brain | tee s06.brain\nlab-storage quota signal | tee s06.signal\nlab-storage alerts | tee s06.before\n)"
      },
      {
        "title": "在独立限额下真实触发写入受限",
        "why": "使用专用工具操作 brain-test。先留存旧通知再执行，等待触发、超额测试、释放和恢复的整轮检查。运行期间可另开 Shell.cmd 执行 lab-storage alerts。",
        "expect": "本机使用 12 MiB 测试项目。NFS 可能返回 ENOSPC（28）或 EDQUOT（122）。结合 XFS 项目用量接近硬限额、整卷 volume_free_bytes 与 free_inodes 仍充足来判断。待告警解除且 AFTER 用量回落后应看到 PASS quota。等待命令自然结束，不要重复启动。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\npython3 - <<'PY'\nfrom pathlib import Path\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n    Path('s06.prior').write_bytes(r.read())\nPY\ndate -u +%FT%TZ\nlab-storage exercise brain | tee s06.exercise\ngrep -F 'PASS quota' s06.exercise\ndate -u +%FT%TZ\n)"
      },
      {
        "title": "核对本轮两条通知",
        "why": "核查触发和恢复都到达本地收件箱。按项目、告警名、启动时间和指纹关联本轮事件，避免拿旧通知当作新结果。",
        "expect": "同一轮 HpcStorageQuotaHigh 对应 brain-test 的 firing 和 resolved。主项目硬限额仍为原配置。留存 s06.events 作为变更和回退证据。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-storage alerts | tee s06.after\nlab-monitor history | tee s06.history\nlab-storage quota brain | tee s06.recheck\npython3 - <<'PY'\nimport json,time\nfrom pathlib import Path\nfrom urllib.request import urlopen\nold=json.loads(Path('s06.prior').read_text())\nfor i in range(15):\n    with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n        events=json.load(r)\n    now=[e for e in events if e not in old and e['alertname']=='HpcStorageQuotaHigh'\n         and (e.get('project')=='brain-test' or 'brain-test' in e['summary'])]\n    pairs=[(a,b) for i,a in enumerate(now) for b in now[i+1:]\n           if a['status']=='firing' and b['status']=='resolved'\n           and (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])]\n    if pairs:\n        break\n    time.sleep(1)\nassert pairs, 'No matching notifications this round'\nPath('s06.events').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))\nfor e in pairs[-1]:\n    print(e['received_utc'],e['alertname'],e['status'],e['summary'])\nPY\necho PASS s06\n)"
      }
    ],
    "faults": [
      {
        "symptom": "共享卷仍有空间，项目写入却失败",
        "fix": "先判读报错，区分项目额度耗尽、整个文件系统空间不足、inode 耗尽与权限拒绝。记录路径和项目，不以其他课题组的剩余额度为本组可用空间。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ndf -hP /shared\ndf -iP /shared\nlab-storage quota brain\nlab-storage quota signal\nlab-storage alerts\n)"
      },
      {
        "symptom": "演练结束后告警没有消失",
        "fix": "确认测试项目是否还在运行或有遗留占用，查看 HpcStorageQuotaHigh 的项目标签。等待采样和通知更新。若额度已释放而告警持续，交管理员查采集时间与规则，不反复执行写入。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-storage status\nlab-storage alerts\nlab-monitor status\nlab-monitor history\n)"
      }
    ]
  },
  {
    "id": "s07",
    "title": "查自动备份，制作可验证的恢复点",
    "goal": "了解自动备份与手动备份的分工。给本轮唯一的合成文件登记编目、保存指纹，再制作供后续演练使用的手动备份。",
    "explain": "自动任务用于按时间间隔保留版本。执行变更前另做手动备份并记下精确版本号，能缩小选错恢复点的风险。执行成功只说明本次备份完成，后续还要验证备份内容和实际可恢复性。",
    "boundary": "本机副本与共享盘共用物理主机，不能替代异地备份。教学策略每组最多保留 10 个手动版和 8 个自动版，并有合计 512 MiB 的容量约束。",
    "deliverable": "记录自动备份状态、上次成功时间、手动版本号、文件名、指纹及验证结果。估算事故时刻与最近可用备份之间可能丢失的修改量。",
    "steps": [
      {
        "title": "检查自动任务和已有版本",
        "why": "在 trainee 下查看备份运行状态。核对两个项目最近的成功时间、任务类别、版本数及异常提示。",
        "expect": "监督程序约每 30 秒检查到期任务，每组自动备份目标间隔为 5 分钟。刚启动时若尚无自动版本，在完成后续步骤后再次查询。停机期间无法保证定期执行。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ndate -u +%FT%TZ | tee s07.clock\nlab-backup status | tee s07.status\nlab-backup list brain | tee s07.old\nlab-backup list signal | tee s07.signal\ngrep -F 'PASS backup-status' s07.status\n)"
      },
      {
        "title": "生成本轮专用恢复对象",
        "why": "每轮生成唯一名称与固定格式内容，不触碰前面建立的 demo.txt。保存数值 UID、GID、权限及指纹，供误删恢复后核验。",
        "expect": "raw/recover-随机值.txt 已登记并且校验通过。s07.path 记录相对路径，s07.mode 记录数值身份及权限，s07.hash 记录原内容指纹。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=\"raw/recover-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt\"\nlab-as brain01 bash -c '\nset -euo pipefail\numask 007\nset -C\np=\"/shared/brain/$1\"\nprintf \"HPC-Lab restore exercise %s\\n\" \"$1\" > \"$p\"\nchmod 660 \"$p\"\nstat -c \"%u:%g:%a\" \"$p\"\n' create \"$f\" | tee s07.mode\necho \"$f\" | tee s07.path\nlab-as brain01 sha256sum \"/shared/brain/$f\" | tee s07.hash\nlab-as brain01 lab-catalog add \"$f\" --title '误删恢复演练样本' --note '仅限本机训练，可按本轮流程恢复'\nlab-as brain01 lab-catalog verify \"$f\" | tee s07.catalog\ngrep -F 'PASS catalog-verify' s07.catalog\n)"
      },
      {
        "title": "建立并验证一个精确版本",
        "why": "仅在文件写入完成后执行。保存程序返回的版本号，让恢复命令始终指向同一版本，避免自动任务插入新版本后选错。",
        "expect": "出现版本号和 PASS backup-verify。保留 s07.version 并尽快开始第 8 课。版本会轮换，不能把“最新”当作固定标识。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest -s s07.hash\ntest -s s07.mode\nlab-backup run brain | tee s07.run\nv=$(awk '$1==\"VERSION\" && $2==\"brain\" {print $3; exit}' s07.run)\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]+Z$ ]]\necho \"$v\" | tee s07.version\nlab-backup list brain | tee s07.list\ngrep -F \"$v\" s07.list\nlab-backup verify brain \"$v\" | tee s07.verify\ngrep -F 'PASS backup-verify' s07.verify\necho PASS s07\n)"
      }
    ],
    "faults": [
      {
        "symptom": "自动版本没有持续增加",
        "fix": "先确认专用环境实际在运行，再比较 UTC 时间与上次成功时间。排查任务未到期、文件变化、配额不足和任务失败，不能用手动版本冒充自动任务成功。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ndate -u\nlab-backup status\nlab-backup list brain\nlab-storage alerts\n)"
      },
      {
        "symptom": "备份校验失败或版本不存在",
        "fix": "先停止后续误删练习。核对版本是否属于 brain、是否已轮换及原文件是否完整。确认原件可信时重做手动备份并复验，否则保留现场，查更早的已验证版本。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ncat s07.version\nlab-backup status\nlab-backup list brain\nlab-as brain01 lab-catalog verify \"$(cat s07.path)\"\n)"
      }
    ]
  },
  {
    "id": "s08",
    "title": "误删演练，从指定版本找回一份文件",
    "goal": "只对第 7 课随机创建的合成对象做一次真实误删演练。先在同类目录试恢复一个新副本，验证它可读，再按原路径恢复丢失的文件。",
    "explain": "恢复前确认项目、版本、文件和授权。原文件仍在时可以先隔离恢复，不能覆盖现有文件。误删后先固定证据、验证选中的版本并恢复到空路径，最后检查指纹、权限和可读性。",
    "boundary": "执行范围仅为本轮由 brain01 创建的 raw/recover-随机值.txt。必须先完成第 7 课。请在独占练习时操作，避免他人同时改动这些文件。",
    "deliverable": "保留版本号、s08.staged、s08.missing、s08.restored、s08.mode、s08.hash 与 s08.verified。记录能读回该文件的成员和复核时间。",
    "steps": [
      {
        "title": "试恢复到新的隔离文件",
        "why": "先完成第 7 课。逐项比对当前文件、编目基线及选定版本，再从备份恢复到全新的同类路径。任何一步失败都应停止。",
        "expect": "隔离副本可由同组成员读取，cmp 静默通过，证明此备份确实含有本轮文件。副本保留作演练证据。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 sha256sum \"$p\" | cmp - s07.hash\nlab-as brain01 stat -c '%u:%g:%a' \"$p\" | cmp - s07.mode\nlab-as brain01 lab-catalog verify \"$f\" | grep -F 'PASS catalog-verify'\nlab-backup verify brain \"$v\" | grep -F 'PASS backup-verify'\ncopy=\"raw/check-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt\"\nlab-backup restore brain \"$v\" \"$f\" \"$copy\" | tee s08.staged\ngrep -F 'PASS backup-restore' s08.staged\nlab-as brain01 cmp \"$p\" \"/shared/brain/$copy\"\necho \"$copy\" | tee s08.copy\nlab-as brain02 sha256sum \"/shared/brain/$copy\"\n)"
      },
      {
        "title": "删除唯一的合成练习文件并立即找回",
        "why": "整段执行。先核对确认过的副本、内容、所有者与单链接普通文件条件。只删除本轮固定格式的合成文件。目录验证应返回 MISSING，随即执行恢复。EXIT 钩子用于普通命令中断后的兜底。",
        "expect": "先看到 REMOVED TRAINING SAMPLE 与 MISSING，再看到指定版本和 PASS backup-restore。短暂缺失未必达到告警持续时间，第 9 课专门验证告警送达。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 sha256sum \"$p\" | cmp - s07.hash\nlab-as brain01 stat -c '%u:%g:%a' \"$p\" | cmp - s07.mode\nlab-as brain01 lab-catalog verify \"$f\" | grep -F 'PASS catalog-verify'\nlab-backup verify brain \"$v\" | grep -F 'PASS backup-verify'\ncopy=$(cat s08.copy)\n[[ \"$copy\" =~ ^raw/check-[a-f0-9]{32}\\.txt$ ]]\nlab-as brain01 cmp \"$p\" \"/shared/brain/$copy\"\nlab-as brain01 python3 -c '\nimport os,stat,re,sys\nf=sys.argv[1]\nassert re.fullmatch(r\"raw/recover-[a-f0-9]{32}\\.txt\",f)\nd=os.open(\"/shared/brain/raw\",os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)\nname=f.split(\"/\")[1]\nfd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)\ns=os.fstat(fd)\nassert stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid()\nassert os.read(fd,1024)==(\"HPC-Lab restore exercise \"+f+\"\\n\").encode()\nassert os.path.samestat(s,os.stat(name,dir_fd=d,follow_symlinks=False))\nos.close(fd)\nos.unlink(name,dir_fd=d)\nprint(\"REMOVED TRAINING SAMPLE\",f)\n' \"$f\"\ntrap 'lab-backup restore brain \"$v\" \"$f\"' EXIT\nrc=0\nlab-as brain01 lab-catalog verify \"$f\" > s08.missing 2>&1 || rc=$?\ncat s08.missing\ntest \"$rc\" -ne 0\ngrep -F MISSING s08.missing\nlab-backup restore brain \"$v\" \"$f\" | tee s08.restored\ntrap - EXIT\ngrep -F 'PASS backup-restore' s08.restored\n)"
      },
      {
        "title": "复核内容、权限与业务恢复",
        "why": "核对原路径的数字属主、属组和权限，再以另一名成员实际读取。恢复命令返回成功后仍需验证原有编目记录。",
        "expect": "两个 cmp 均无差异，成员能读取原路径，编目回到 OK。把恢复点、恢复操作与验收结果分别记入工单。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 stat -c '%u:%g:%a' \"$p\" | tee s08.mode\ncmp s07.mode s08.mode\nlab-as brain02 sha256sum \"$p\" | tee s08.hash\ncmp s07.hash s08.hash\nlab-as brain02 lab-catalog verify \"$f\" | tee s08.verified\ngrep -F 'PASS catalog-verify' s08.verified\ngrep -F MISSING s08.missing\ngrep -F 'PASS backup-restore' s08.restored\necho PASS s08\n)"
      }
    ],
    "faults": [
      {
        "symptom": "第二步中断，文件仍然缺失",
        "fix": "仅在本轮文件确实为 MISSING 且备份验证通过时执行 lab-backup restore brain \"$(cat ~/hpc-labs/storage-labs/s07.version)\" \"$(cat ~/hpc-labs/storage-labs/s07.path)\"。随后独立核验指纹和权限。若日志未保存完整，再做一轮演练留证。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-backup verify brain \"$v\"\nlab-as brain01 lab-catalog verify \"$f\"\n)"
      },
      {
        "symptom": "恢复被拒绝，提示目标已存在",
        "fix": "不要删除现有文件为恢复腾位置。先核对是否是兜底钩子已找回原件。若有差异，按第一步思路恢复到新的同类路径，再由数据负责人判定采用哪个版本。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 stat \"$p\"\nlab-as brain01 sha256sum \"$p\"\ncat s07.hash\n)"
      }
    ]
  },
  {
    "id": "s09",
    "title": "识别内容损坏，验证告警与恢复通知",
    "goal": "保持文件名不变，给第 7 课专用训练样本追加一行可识别的错误数据。验证 CHANGED、监控告警、隔离损坏文件和恢复通知的完整过程。",
    "explain": "文件存在、大小看似正常和内容可信是三个问题。编目把文件指纹与路径对应起来。告警说明当前记录和文件出现差异，不能单凭告警判断是意外修改、合理更新还是存储故障。先保存现场，再从可信版本恢复。",
    "boundary": "只针对唯一合成文件，不注入磁盘硬件故障，不修改主项目配额。当前隔离副本位于同一受限目录，仅用于留证，并未实现独立的安全隔离。",
    "deliverable": "留下变更前后指纹、隔离副本路径、恢复版本、告警指纹、两次送达时间与最后校验结果。注明本次原因是人工注入。",
    "steps": [
      {
        "title": "检查没有旧异常，先准备恢复点",
        "why": "先完成第 7、8 课。保存本轮旧通知作为排除依据。确认原始文件、整组目录和备份验证均通过，否则暂不注入。",
        "expect": "若第 8 课的短暂缺失仍在告警列表中，等到旧通知恢复后重新执行本步骤。确保没有正在调查的 brain 组完整性事件。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 sha256sum \"$p\" | cmp - s07.hash\nlab-as brain01 stat -c '%u:%g:%a' \"$p\" | cmp - s07.mode\nlab-as brain01 lab-catalog verify \"$f\" | grep -F 'PASS catalog-verify'\nlab-backup verify brain \"$v\" | grep -F 'PASS backup-verify'\nlab-as brain01 lab-catalog verify | tee s09.baseline\ngrep -F 'PASS catalog-verify' s09.baseline\nlab-storage alerts\npython3 - <<'PY'\nfrom pathlib import Path\nfrom urllib.request import urlopen\nwith urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n    Path('s09.prior').write_bytes(r.read())\nPY\n)"
      },
      {
        "title": "追加演练标记，等待告警，隔离并恢复",
        "why": "整体发送，本步可能需要几十秒。只允许改动训练样本。发现 CHANGED 后等待本地通知。恢复函数先确认文件仍为本轮错误内容，再改名保留原件并恢复到空路径。出错时 EXIT 钩子也会尝试恢复。",
        "expect": "依次看到 CHANGED、PASS firing、恢复版本、PASS backup-restore、PASS resolved。错误文件改名保存在 s09.quarantine 指定的同类目录中，便于复核，不会成为新的编目基线。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\nfindmnt -n -T /shared -o FSTYPE | grep -Ex 'nfs4?'\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 sha256sum \"$p\" | cmp - s07.hash\nlab-as brain01 stat -c '%u:%g:%a' \"$p\" | cmp - s07.mode\nlab-as brain01 lab-catalog verify \"$f\" | grep -F 'PASS catalog-verify'\nlab-backup verify brain \"$v\" | grep -F 'PASS backup-verify'\ntest -s s09.prior\nq=\"raw/quarantine-$(python3 -c 'import uuid; print(uuid.uuid4().hex)').txt\"\necho \"$q\" > s09.quarantine\nsample_action() {\n  lab-as brain01 python3 -c '\nimport os,sys,stat,re\nop,f,q=sys.argv[1:]\nassert re.fullmatch(r\"raw/recover-[a-f0-9]{32}\\.txt\",f)\nassert re.fullmatch(r\"raw/quarantine-[a-f0-9]{32}\\.txt\",q)\nd=os.open(\"/shared/brain/raw\",os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)\nn=f.split(\"/\")[1]\nto=q.split(\"/\")[1]\nbase=(\"HPC-Lab restore exercise \"+f+\"\\n\").encode()\nbad=b\"training-only alteration\\n\"\nfd=os.open(n,os.O_RDWR|os.O_APPEND|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)\ns=os.fstat(fd)\nassert stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_uid==os.getuid()\nassert os.path.samestat(s,os.stat(n,dir_fd=d,follow_symlinks=False))\nif op==\"change\":\n    assert os.read(fd,1024)==base\n    assert os.write(fd,bad)==len(bad)\n    os.fsync(fd)\nelse:\n    assert op==\"isolate\" and os.read(fd,1024)==base+bad\n    assert to not in os.listdir(d)\n    os.close(fd)\n    os.rename(n,to,src_dir_fd=d,dst_dir_fd=d)\n' \"$1\" \"$f\" \"$q\"\n}\nrecover_sample() {\n  sample_action isolate && lab-backup restore brain \"$v\" \"$f\"\n}\nsample_action change\ntrap 'recover_sample' EXIT\nrc=0\nlab-as brain01 lab-catalog verify \"$f\" > s09.changed 2>&1 || rc=$?\ncat s09.changed\ntest \"$rc\" -ne 0\ngrep -F CHANGED s09.changed\nlab-storage wait brain firing | tee s09.firing\ngrep -F 'PASS firing' s09.firing\nlab-storage alerts | tee s09.alerts\nrecover_sample | tee s09.restored\ntrap - EXIT\ngrep -F 'PASS backup-restore' s09.restored\nlab-storage wait brain resolved | tee s09.resolved\ngrep -F 'PASS resolved' s09.resolved\n)"
      },
      {
        "title": "比对同一轮告警和最终指纹",
        "why": "从本地通知接收端匹配 HpcStorageIntegrity、项目和启动时间。再次检查原件指纹及所有已登记文件，防止其他异常被遗漏。",
        "expect": "同一轮 HpcStorageIntegrity 先 firing 后 resolved。原路径指纹回到备份前值，已登记文件通过验证。未登记的隔离副本仍由数据负责人复核。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 sha256sum \"$p\" | cmp - s07.hash\nlab-as brain01 lab-catalog verify | tee s09.verify\ngrep -F 'PASS catalog-verify' s09.verify\ngrep -F CHANGED s09.changed\nlab-monitor history | tee s09.history\npython3 - <<'PY'\nimport json,time\nfrom pathlib import Path\nfrom urllib.request import urlopen\nold=json.loads(Path('s09.prior').read_text())\nfor i in range(15):\n    with urlopen('http://127.0.0.1:19100/events',timeout=5) as r:\n        events=json.load(r)\n    now=[e for e in events if e not in old and e['alertname']=='HpcStorageIntegrity'\n         and (e.get('project')=='brain' or 'brain' in e['summary'])]\n    pairs=[(a,b) for i,a in enumerate(now) for b in now[i+1:]\n           if a['status']=='firing' and b['status']=='resolved'\n           and (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])]\n    if pairs:\n        break\n    time.sleep(1)\nassert pairs, 'No matching notifications this round'\nPath('s09.events').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))\nfor e in pairs[-1]:\n    print(e['received_utc'],e['alertname'],e['status'],e['summary'])\nPY\necho PASS s09\n)"
      }
    ],
    "faults": [
      {
        "symptom": "出现 CHANGED 却没有本轮告警",
        "fix": "先确认当前属于哪个项目，检查规则加载、采集时间与通知到达时间。短暂异常可能因未达到持续时间而没有触发。若命令超时，先查兜底恢复是否成功，再决定是否另做一轮。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nlab-storage status\nlab-storage alerts\nlab-monitor status\nlab-monitor history\ncat s09.changed\n)"
      },
      {
        "symptom": "中断后发现原路径仍异常",
        "fix": "若 MISSING 且隔离原件已保留，按第 8 课的恢复指令重新找回。若仍是 CHANGED，禁止覆盖，先恢复到新路径并保留差异，待管理员核对本轮演练对象。不要通过修改编目基线解除告警。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\ncat s09.quarantine\nlab-backup verify brain \"$v\"\nlab-as brain01 lab-catalog verify \"$f\"\n)"
      }
    ]
  },
  {
    "id": "s10",
    "title": "复查自动备份，封存交班证据",
    "goal": "把共享状态、组配额、自动备份、已验证恢复点、受影响文件和两类告警写入交班材料，核对实际归档内容。",
    "explain": "先检查当前状态，再整理已发生的事件。下一班需要知道最近成功备份、实际恢复到哪份内容、是否还存在告警和谁负责后续复查。归档只包含训练证据，不打包共享数据本身。",
    "boundary": "演练证据与业务数据备份用途不同。此处不会上传或发送文件，交接材料仅供当前练习，正式共享还需脱敏并核查访问范围。",
    "deliverable": "交付 ~/hpc-labs/storage-labs/storage-log-时间-随机值.tar.gz。将最新自动版本时间、待处理告警与隔离副本处置决定补入正式交接表。",
    "steps": [
      {
        "title": "复查服务与自动任务",
        "why": "先完成第 6 至 9 课。确认自动任务状态、目标项目和当前告警。对照第 7 课的记录观察是否新增自动版本。",
        "expect": "核对 LAST_AUTO_UTC 和最近版本。若刚启动，待超过一个自动备份周期再核查。自动任务出错或超时应单独列为待办。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ndate -u +%FT%TZ | tee s10.time\nlab-storage status | tee s10.status\ngrep -F 'PASS storage' s10.status\nlab-storage quota brain | tee s10.brain\nlab-storage quota signal | tee s10.signal\nlab-storage alerts | tee s10.alerts\nlab-backup status | tee s10.backup\nlab-backup list brain | tee s10.list\ncat s07.status\n)"
      },
      {
        "title": "将恢复点和两类事件关联起来",
        "why": "只读所需的已验证输出，不复制原始科研文件。用本轮路径与指纹检查是否混入旧轮次记录。",
        "expect": "摘要应列出一笔手动版本、原路径、受控隔离路径以及两对触发和恢复通知。任何记录不匹配时请回到对应课重做，不手工拼接旧证据。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nf=$(cat s07.path)\nv=$(cat s07.version)\n[[ \"$f\" =~ ^raw/recover-[a-f0-9]{32}\\.txt$ ]]\n[[ \"$v\" =~ ^[0-9]{8}T[0-9]{12}Z$ ]]\np=\"/shared/brain/$f\"\nlab-as brain01 sha256sum \"$p\" | cmp - s07.hash\nlab-as brain01 stat -c '%u:%g:%a' \"$p\" | cmp - s07.mode\nlab-as brain01 lab-catalog verify \"$f\" | grep -F 'PASS catalog-verify'\nlab-backup verify brain \"$v\" | grep -F 'PASS backup-verify'\ncmp s07.hash s08.hash\ncmp s07.mode s08.mode\ngrep -F \"$v\" s08.restored\ngrep -F \"$v\" s09.restored\ngrep -F \"$f\" s09.changed\npython3 - <<'PY' | tee s10.summary\nimport json\nfrom pathlib import Path\ndef read(n):\n    return Path(n).read_text().strip()\nprint(\"HPC-Lab 存储交接\",read(\"s10.time\"))\nprint(\"恢复项目 brain，路径\",read(\"s07.path\"))\nprint(\"备份版本\",read(\"s07.version\"))\nprint(\"文件指纹\",read(\"s07.hash\"))\nprint(\"隔离文件\",read(\"s09.quarantine\"))\nfor code,name in [('s06','HpcStorageQuotaHigh'),('s09','HpcStorageIntegrity')]:\n    a,b=json.loads(read(code+'.events'))\n    assert (a['status'],b['status'])==('firing','resolved')\n    assert a['alertname']==b['alertname']==name\n    assert (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])\n    print(name,a['fingerprint'],a['received_utc'],'->',b['received_utc'])\nprint(\"待核对自动任务、当前告警、隔离副本处置和实际权限\")\nprint(\"交班人 ______ 接收人 ______ 工单 ______ 下次复查 ______\")\nPY\n)"
      },
      {
        "title": "制作只含证据的交接包",
        "why": "显式选择训练日志，存入独立的时间目录。用清单核对文件，最后验证压缩包可读。",
        "expect": "21 个证据文件都通过校验，并打印 tar.gz 路径。每轮归档使用独立目录。交班前还要手工确认所有未决事项。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\nd=$(mktemp -d \"$PWD/storage-log-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX\")\ncp s06.events s07.{path,version,hash,mode} s08.{missing,restored,verified} \\\n   s09.{changed,events,restored,quarantine,verify} \\\n   s10.{time,status,brain,signal,alerts,backup,list,summary} \"$d/\"\n(cd \"$d\" && sha256sum s* > SHA256SUMS && sha256sum -c SHA256SUMS)\ntar -czf \"$d.tar.gz\" -C \"$d\" .\npython3 - \"$d.tar.gz\" <<'PY'\nimport hashlib,tarfile,sys\nwith tarfile.open(sys.argv[1],\"r:gz\") as t:\n    rows=t.extractfile(\"./SHA256SUMS\").read().decode().splitlines()\n    assert len(rows)==21\n    for row in rows:\n        digest,name=row.split()\n        assert hashlib.sha256(t.extractfile(\"./\"+name).read()).hexdigest()==digest\nprint(\"Verified 21 evidence files\",sys.argv[1])\nPY\necho PASS s10\n)"
      }
    ],
    "faults": [
      {
        "symptom": "备份版本已轮换或证据不属于同一轮",
        "fix": "先保留原始记录。若版本已淘汰，应明确指出无法再次复验该版本。需要新的完整证据时从第 7 课重新建立恢复点。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ncat s07.path s07.version\nlab-backup list brain\ncat s08.restored s09.restored\n)"
      },
      {
        "symptom": "归档失败或容量不足",
        "fix": "证据保存在学员家目录，先检查本地文件系统容量、inode、写入权限及日志是否缺失。保留异常，不要清理项目数据腾挪空间。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\nmkdir -p \"$HOME/hpc-labs/storage-labs\"\ncd \"$HOME/hpc-labs/storage-labs\"\ndf -hP \"$HOME\"\ndf -iP \"$HOME\"\nls -ld storage-log-*\n)"
      }
    ]
  },
  {
    "id": "g01",
    "title": "从本机硬件查到推理服务",
    "goal": "核实当前机器、WSL 实例和 Slurm 控制器。用 HCIP 的分层思路把硬件可见、服务可达、允许调用、实际生成分开验收。",
    "explain": "物理内存、设备显存与 Slurm 申请内存各有独立口径。先采集本机配置和可用容量，再评估模型大小。",
    "boundary": "先按仓库说明准备依赖、显卡驱动、模型与账号。双击 Shell.cmd，确认进入 HPC-Lab 实例后再执行。AI 实验需要已配置的本地推理服务和受支持的显卡。",
    "note": "先确认 trainee@control，在 Linux 实训窗口逐段发送。",
    "deliverable": "保存 g01.status、g01.gpu.json、g01.meter.json，并写出以后排查时分别向哪个组件索取证据。",
    "steps": [
      {
        "title": "确认身份、系统和资源边界",
        "why": "whoami 与 hostname 已在每段开始处校验。观察 CPU 型号、WSL 可用内存和根分区剩余空间。",
        "expect": "控制器 UP，集群名 hpc-lab。free 的 available 随负载波动。Linux 根分区容量不等于 Windows 模型目录所在卷的可用空间。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nid\nhostname\nuname -r\nnproc\ngrep -m1 'model name' /proc/cpuinfo || true\nfree -h\ndf -hP /\nscontrol ping | tee g01.ping\ngrep -Fq 'is UP' g01.ping\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\ncommand -v lab-gpu lab-ai lab-monitor lab-as srun\n)"
      },
      {
        "title": "读取网关和模型服务",
        "why": "Ollama 负责生成，Open WebUI 提供会话，计量网关检查身份和额度。观察服务探测结果，保留一份只读 JSON 供后续对照。",
        "expect": "三个服务的状态均为 1。服务在线只证明探测成功，实际推理还需要第 3 课的调用证据。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu status | tee g01.status\nlab-gpu json > g01.gpu.json\npython3 - <<'PY'\nimport json\nd=json.load(open('g01.gpu.json'))\nprint('model',d.get('model'),'services',d.get('services'))\nfor key in ('ollama','gateway','webui'):\n    assert d['services'].get(key)==1, key+' unavailable'\nassert d.get('model'), 'model name missing'\nPY\n)"
      },
      {
        "title": "比对两个项目和计费月份",
        "why": "用教学管理员的只读命令核对账户关联，建立首次实训的配额和已用量基线。",
        "expect": "每个课题组均有两个成员，账期采用 UTC 月份。已有历史用量属于先前实训，请保留账本。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai status\nlab-ai json > g01.meter.json\npython3 - <<'PY'\nimport json\nfrom datetime import datetime,timezone\nd=json.load(open('g01.meter.json'))\nassert d['month']==datetime.now(timezone.utc).strftime('%Y-%m')\nfor p in ('brain','signal'):\n    g=d['groups'][p]\n    print(p,d['month'],'quota',g['quota'],'used',g['tokens'])\n    assert 0<=g['tokens']<=g['quota']\n    for i in ('01','02'):\n        u=d['users'][p+i]\n        assert u['project']==p\n        print(p+i, 'enabled',u['enabled'])\nPY\necho PASS g01\n)"
      }
    ],
    "faults": [
      {
        "symptom": "命令找不到或 hostname 不符",
        "fix": "关闭普通 WSL 窗口，用学习站的 Shell.cmd 进入专用环境。若还缺工具，检查更新是否部署到 HPC-Lab。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nid\nhostname\ncommand -v lab-gpu lab-ai || true\n)"
      },
      {
        "symptom": "服务没有同时就绪",
        "fix": "按手册核对启动窗口。服务预热时等数十秒再查，区分模型文件缺失、WebUI 启动延迟和计量服务不可用。不要把开放防火墙作为首选修复。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ndate -u\nlab-gpu status || true\nlab-monitor status || true\nlab-monitor alerts\n)"
      }
    ]
  },
  {
    "id": "g02",
    "title": "核算显存，识别一张卡的调度边界",
    "goal": "从设备读数、模型驻留量和 Slurm 资源声明判断一台主机上的两台逻辑节点如何共享推理能力。",
    "explain": "本机使用一个名为 ollama 的全局 Slurm 许可证，限同时持有它的作业数。部署时设定的许可证数量不等于 CUDA 设备数，不能当作物理显存隔离。Slurm 还会在 c01 分配真实的一份 GPU 数量资源，c02 不重复登记。独立节点生产环境还需依照设备、驱动、GRES 和 cgroup 实测。",
    "boundary": "第 3 步会提交一次 nvidia-smi 短作业，留下 Slurm 记录，不调用模型。两台逻辑节点位于同一台物理机，只能计算一次显存。短请求可能在两次采样间结束。",
    "note": "读不到 GPU 数据时先排查采集服务和驱动。不要写入虚构的设备数量。",
    "deliverable": "记录设备名、显存总量与已用量、c01 和 c02 的 GRES 以及全局许可数。解释为什么 c02 能持有许可却不能运行本课的 GPU 作业。",
    "steps": [
      {
        "title": "读取显卡及其余量",
        "why": "读取宿主传入的设备测量值，按 MiB 计算剩余显存。设备名、总量和实际负载要分别记录。",
        "expect": "记录实际显卡型号与显存总量。温度或功率缺测时可能为 null，缺测不能按 0 记录。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu json > g02.json\npython3 - <<'PY'\nimport json\nd=json.load(open('g02.json'))\ng=d.get('gpu')\nassert g and g['total_mib']>0, 'GPU telemetry missing'\nprint('device',g.get('name'))\nprint('MiB total used free',g['total_mib'],g['used_mib'],g['total_mib']-g['used_mib'])\nassert 0<=g['used_mib']<=g['total_mib']\nprint('util_pct temp_c power_w',g.get('util_pct'),g.get('temp_c'),g.get('power_w'))\nPY\n)"
      },
      {
        "title": "对照模型驻留状态",
        "why": "服务在线时模型也可能因空闲而卸载。模型驻留后才能比较 Ollama 报告的 size 和 size_vram。第 3 课完成后再运行一次这段。",
        "expect": "size_vram 是本次模型驻留的显存估计。宿主已用显存还会包含桌面与其他进程，不能把全部显存费用分给该模型。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu json > g02.model.json\npython3 - <<'PY'\nimport json\nd=json.load(open('g02.model.json'))\nassert d['services']['ollama']==1\nprint('model',d['model'])\nm=d.get('loaded')\nif m is None:\n    print('No loaded model reported. Recheck immediately after g03.')\nelse:\n    print('size MiB',round(m['size']/2**20,2),'VRAM MiB',round(m['size_vram']/2**20,2))\nPY\n)"
      },
      {
        "title": "检查 GPU 设备映射、节点与全局许可证",
        "why": "sinfo 的 %G 显示节点登记的通用资源（GRES）。仅 c01 将 /dev/dxg 登记为一份 GPU。srun 验证申请和设备可见性，scontrol 另查全局许可。本机没有按作业隔离显存。",
        "expect": "在 c01 上分配 gpu:1 后，应读到本机的 GPU 型号和显存总量。c02 未重复登记物理卡。两节点共用一份 ollama 许可。仅查看显卡无需推理许可，模型作业同时申请 --gres=gpu:1 和 --licenses=ollama:1。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nsinfo -Nh -o '%N|%T|%G|%C'\nscontrol show node c01 -o | tr ' ' '\\n' | grep -F 'Gres=gpu:1'\nlab-as brain01 srun -A brain -N1 -n1 --gres=gpu:1 -t 1 --immediate=15 nvidia-smi --query-gpu=name,memory.total --format=csv\nscontrol show licenses | tee g02.licenses\ngrep -E 'LicenseName=ollama([[:space:]]|$)' g02.licenses\ngrep -E 'Total=1([[:space:]]|$)' g02.licenses\nsqueue -ah -o '%i|%u|%T|%R'\necho PASS g02\n)"
      }
    ],
    "faults": [
      {
        "symptom": "模型服务正常但 GPU 指标为空",
        "fix": "区分 Windows 的设备与 WSL 内的进程。先在 Windows PowerShell 独立运行 nvidia-smi，再查本机采集与驱动。若主机也没有数据，暂不宣称已启用 GPU。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu status || true\nlab-monitor alerts\nlab-monitor history | tail -10\n)"
      },
      {
        "symptom": "有空闲 CPU 却未获运行机会",
        "fix": "本课的 nvidia-smi 不需要许可。先用 scontrol show node c01 核对 Gres、AllocTRES 和 State，确认 GPU 是否已分配给其他作业。若是第 3 课推理作业，还要核对许可证和账户限额。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nscontrol show licenses\nsqueue -ah -o \"%i|%u|%T|%R\"\nsinfo -N\n)"
      }
    ]
  },
  {
    "id": "g03",
    "title": "从 Slurm 发起第一次真实推理",
    "goal": "以 brain01 的身份同时申请一份 GPU 和一个推理许可，调用本地模型并从输出、作业账本、显存三方面复核。",
    "explain": "lab-as 指定 Linux 成员，-A 指定计费账户，--gres=gpu:1 申请唯一的 GPU 名额，--licenses=ollama:1 申请全局许可。网关返回本次输入、输出和金额，用作业号关联 SlurmDBD。调度资源与模型 token 分别计量。",
    "boundary": "必须使用本机合成提示词。完整重跑会生成一条新的作业与用量。请确认额度充足、许可证空闲。不要在命令行输入患者资料或口令。",
    "note": "首次初始化 GPU 和加载模型可能较慢。超时或终端断开时，先查用量流水和 Slurm 作业状态，再决定是否重提。",
    "deliverable": "保存 g03.reply、g03.job、g03.sacct、g03.before 与 g03.after，能说明一次调用如何对应一个项目和作业号。",
    "steps": [
      {
        "title": "保存调用前的账户状态",
        "why": "本课只发送一条短消息。计量网关需要至少 512 个上下文 token，另预留 32 个输出 token。按实际用量计费。",
        "expect": "brain01 已启用，脑组 remaining 至少为 544，网关空闲。余额不足请运行 lab-ai quota brain，核实当月用量并按流程申请调整。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-as brain01 id\nscontrol show licenses\nlab-ai json > g03.before\npython3 - <<'PY'\nimport json\nd=json.load(open('g03.before'))\ng=d['groups']['brain']\nassert d['users']['brain01']['enabled']\nrequired=512+32  # 本课单条短消息使用网关的最小上下文，加上输出上限。\nprint('month',d['month'],'remaining',g['remaining'],'required',required)\nassert g['remaining']>=required, '脑组剩余额度不足 544，请用 lab-ai quota brain 核对，暂缓提交'\nassert not d['busy'], '推理槽位正忙，待释放后再提交'\nPY\n)"
      },
      {
        "title": "同时申请 GPU 和许可，发起推理",
        "why": "仅 c01 能同时提供一份 GPU 和一个推理许可。-t 5 给作业 5 分钟运行时间，--immediate=15 限制等待资源的时间为 15 秒。输出上限为 32 个 token。等待 srun 返回，期间不要重复提交。",
        "expect": "应看到生成文本、AI_USAGE 和 PASS ai-ask。回答措辞可能变化。马上保存 GPU 快照，后续判断有无显存驻留。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-as brain01 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 5 --immediate=15 lab-ai ask '只回答一个词，天空常见的颜色是什么？' --max-tokens 32 | tee g03.reply\ngrep -F 'PASS ai-ask' g03.reply\nfor step in {1..10};do\n  lab-gpu json > g03.postgpu\n  if python3 -c 'import json,sys; sys.exit(0 if json.load(open(\"g03.postgpu\")).get(\"loaded\") else 1)';then break;fi\n  sleep 1\ndone\nlab-ai json > g03.after\n)"
      },
      {
        "title": "按真实作业号核对用量",
        "why": "提取 AI_USAGE 的 JSON，核对输入输出合计和微元金额，查询 Slurm 作业记录。并发使用时项目增加值可大于单笔记录。",
        "expect": "同一主作业应属于 hpc-lab 的 brain01 和 brain 账户，在 c01 分配 gres/gpu=1，状态 COMPLETED，退出码 0:0。模型有非零 size_vram，输入和输出的 token 金额可复算。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\npython3 - <<'PY'\nimport json\nfrom pathlib import Path\ndef load(f):\n    return json.loads(Path(f).read_text())\na=next(json.loads(x.split(' ',1)[1]) for x in Path('g03.reply').read_text().splitlines() if x.startswith('AI_USAGE '))\nprint(a)\nassert a['project']=='brain' and a['user']=='brain01' and str(a['job_id']).isdigit()\nassert a['tokens']==a['input_tokens']+a['output_tokens'] and 0<a['output_tokens']<=32\nassert a['amount_micros']==2*a['input_tokens']+6*a['output_tokens']\nb,d=load('g03.before'),load('g03.after')\nassert d['month']==b['month'], 'UTC month changed; reconcile per month'\ndelta=d['groups']['brain']['tokens']-b['groups']['brain']['tokens']\nprint('project delta',delta,'single call',a['tokens'])\nassert delta>=a['tokens']\nprint('model residency',load('g03.postgpu').get('loaded'))\nPath('g03.job').write_text(str(a['job_id'])+'\\n')\nPY\nj=$(cat g03.job)\n[[ \"$j\" =~ ^[1-9][0-9]*$ ]]\nfor i in {1..15};do\n  sacct -X -nP -j \"$j\" -o JobIDRaw,User,Account,State,NodeList,ElapsedRaw,AllocTRES,ExitCode,Cluster > g03.sacct\n  if grep -Eq \"^${j}[|]brain01[|]brain[|](COMPLETED|TIMEOUT|FAILED|CANCELLED)[|]\" g03.sacct;then break;fi\n  sleep 1\ndone\ncat g03.sacct\nawk -F'|' -v j=\"$j\" '\n  $1==j {\n    count++\n    if ($2==\"brain01\" && $3==\"brain\" && $4==\"COMPLETED\" && $5==\"c01\" &&\n        $7 ~ /(^|,)gres\\/gpu=1(,|$)/ && $8==\"0:0\" && $9==\"hpc-lab\") ok++\n  }\n  END {exit !(count==1 && ok==1)}\n' g03.sacct || { echo '作业未正常完成或分配不符，请先核对 lab-ai detail 和 sacct，勿直接重提。' >&2; exit 1; }\npython3 -c 'import json; m=json.load(open(\"g03.postgpu\")).get(\"loaded\"); assert m and m.get(\"size_vram\",0)>0, \"No GPU residency. Check lab-gpu status before retrying.\"'\necho PASS g03\n)"
      }
    ],
    "faults": [
      {
        "symptom": "提示 SLURM_REQUIRED 或 FORBIDDEN",
        "fix": "检查是否在 lab-as brain01 srun 创建的作业内执行 lab-ai ask。运行期间用 scontrol show job 作业号 核对 brain01、brain、NodeList=c01、AllocTRES 中的 gres/gpu=1 及 Licenses=ollama:1。作业结束后用 sacct 查分配记录。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-as brain01 id\nscontrol show licenses\nsacctmgr -nP show assoc where account=brain format=Account,User\n)"
      },
      {
        "symptom": "首次加载慢、TIMEOUT，或出现 QUOTA、BUSY、UPSTREAM",
        "fix": "先按 UTC 时间、用户名和 job_id 对照 lab-ai detail 与 sacct。running 时等待，ok 表示已记账，即使 Slurm 超时也请保留两份记录并单独复核。跨月时另查调用所属月份。QUOTA 查额度，BUSY 等槽位，UPSTREAM 查模型服务。确认没有在途请求和已成功的调用后再决定是否重提。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai quota brain\nlab-gpu status || true\nsqueue -ah -o \"%i|%u|%T|%R\"\nlab-ai detail \"$(date -u +%Y-%m)\" brain | tail -10\nsacct -nPX -u brain01 -o JobIDRaw,Cluster,User,Account,State,ExitCode,NodeList,AllocTRES | tail -10\n)"
      }
    ]
  },
  {
    "id": "g04",
    "title": "用 Open WebUI 交叉验证模型入口",
    "goal": "核实 WebUI 与计量网关的探测状态，再用教学成员完成一轮浏览器对话，对比命令行看到的计费记录。",
    "explain": "WebUI 将成员身份交给网关。网关以同名 Linux 成员和所属课题组提交名为 webui 的 srun 作业，同时申请 --gres=gpu:1 和 --licenses=ollama:1。成功后按 job_id 关联 Slurm 记录，按 id 逐笔核对 token。若资源繁忙返回 BUSY，等资源释放再操作。",
    "boundary": "lab-verify g04 连续执行三步，报告 PASS g04 只表示命令行检查通过。完成浏览器实操请逐段执行，并在第 2 步和第 3 步之间发送消息。凭据只在本机 AI-Accounts.cmd 窗口查看，严禁复制到终端、对话、截图或交班材料中。",
    "note": "重新执行第 2 步或 lab-verify g04 会覆盖发送前的基线。等待回复时请保留终端。关闭浏览器后服务仍可能完成请求并计量，重试前先核对明细。",
    "deliverable": "保留 g04.services、g04.month、g04.previous.csv、g04.current.csv。记录是否出现 PASS g04-webui、对应作业号、用量及手动复核结果。没有新增对话时标明待验收。不要提交提示词、回答或凭据。",
    "steps": [
      {
        "title": "确认服务和当前用量",
        "why": "在发送消息之前记录信号组当月用量。先确认项目是否允许使用。",
        "expect": "三个服务探测项均为 1。确认 signal01 已启用且槽位空闲。短问题采用默认输出上限 128 时，至少要留 640 个 token。更长的对话可能需要更多额度。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu json > g04.services\nlab-ai json > g04.before\npython3 - <<'PY'\nimport json\nd=json.load(open('g04.services'))\nfor k in ('webui','gateway','ollama'):\n    print(k,d['services'].get(k))\n    assert d['services'].get(k)==1\nm=json.load(open('g04.before'))\nprint(m['month'],m['groups']['signal'])\nif not m['users']['signal01']['enabled'] or m['busy'] or m['groups']['signal']['remaining']<512+128:\n    print('手动对话前请检查 signal01 授权、槽位和余额。默认输出上限 128 时短问句至少需 640 个 token。')\nPY\n)"
      },
      {
        "title": "先记录基线，再到浏览器发送合成问题",
        "why": "先执行本段命令保留基线。随后在学习站目录双击 AI-Accounts.cmd，查看 signal01 的教学登录信息。在本机打开 Open WebUI，选择本地模型，在新会话发送「只用两个汉字回答，海水常见的颜色是什么？」等回复结束再继续。",
        "expect": "保留 g04.previous.csv 和 g04.month。浏览器应返回新文本。若当前登录的是其他成员，请先退出，换用 signal01 后再发送。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nm=$(date -u +%Y-%m)\nlab-ai detail \"$m\" signal > g04.previous.csv\nprintf '%s\\n' \"$m\" > g04.month\ndate -u +%FT%TZ\nlab-ai usage \"$m\" signal\necho '已记录基线。请在 Open WebUI 用 signal01 完成一轮合成对话，再单独运行第 3 步。'\n)"
      },
      {
        "title": "区分服务就绪和本轮真实推理",
        "why": "对照同一 UTC 账期的明细。只计入新出现的信号组 signal01 成功对话，核对来源、Slurm 作业号、输入输出 token 和金额。若跨月，先留存原始明细，再从第 1 步开始。",
        "expect": "PASS g04-services 表示服务在线。PENDING g04-webui 表示对话尚未验收，回复结束后只重跑第 3 步。看到 PASS g04-webui 后，用 lab-as signal01 sacct -X -j 作业号 -o JobID,JobName,Account,State,NodeList,AllocTRES 复核 webui、signal、COMPLETED、c01 和 gres/gpu=1。把作业号替换为本次数字，最后退出教学账号。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nm=$(date -u +%Y-%m)\ntest -s g04.previous.csv && test -s g04.month || { echo '请先运行第 2 步保存基线'; exit 1; }\ntest \"$(cat g04.month)\" = \"$m\" || { echo '已跨 UTC 月份。请保留旧明细，并在新账期重新记录基线'; exit 1; }\nlab-ai detail \"$m\" signal > g04.current.csv\nlab-gpu json > g04.recheck\npython3 - <<'PY'\nimport csv,json\ndef rows(n):\n    with open(n,encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))\nprior={r['id'] for r in rows('g04.previous.csv')}\ncurrent=rows('g04.current.csv')\nassert prior.issubset({r['id'] for r in current}), '当前明细缺少基线记录，请核对账期和项目'\nnew=[r for r in current if r['id'] not in prior and r['project']=='signal' and r['user']=='signal01']\nfor r in new:\n    print(*(r[k] for k in ('created_utc','source','status','user','job_id','tokens','amount_cny')))\ns=json.load(open('g04.recheck'))['services']\nassert s['webui']==s['gateway']==s['ollama']==1\nprint('PASS g04-services')\nweb=[r for r in new if r['source']=='webui' and r['status']=='ok']\nfor r in web:\n    assert r['job_id'].isdigit() and int(r['job_id'])>0, '缺少有效的 Slurm 作业号'\n    inp,out=int(r['input_tokens']),int(r['output_tokens'])\n    assert inp>=0 and out>0 and int(r['tokens'])==inp+out, '请复核输入和输出用量'\n    assert int(r['amount_micros'])==2*inp+6*out, '请复核本次费用'\nif web:\n    print('PASS g04-webui')\nelse:\n    print('PENDING g04-webui 仅通过服务检查。未观察到 signal01 新增的成功对话，请保留基线，完成对话后只重跑第 3 步。')\nPY\necho PASS g04\n)"
      }
    ],
    "faults": [
      {
        "symptom": "浏览器显示无法连接或登录失败",
        "fix": "核实本机 URL、启动窗口、服务预热和账号。回环地址仅限当前电脑，勿将端口转发到校园网。新电脑需使用自己生成的教学凭据。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu status || true\nlab-monitor alerts\n)"
      },
      {
        "symptom": "对话已回复，找不到本次计量记录",
        "fix": "检查登录用户、UTC 账期、基线生成时间和新增流水。lab-verify g04 的详细记录在 ~/hpc-labs/reports/g04.log。若对话尚在运行，请等待并重做第 3 步。若出现 UPSTREAM，先核实模型和服务状态，避免重复请求。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ndate -u\nlab-ai detail \"$(date -u +%Y-%m)\" signal | tail -8\nlab-ai status\n)"
      }
    ]
  },
  {
    "id": "g05",
    "title": "隔离两组用量，实测停用与复权",
    "goal": "从 brain02 发起一次跨组查询，确认拒绝后再临时暂停该成员的模型访问，验证计量与授权是否同步。",
    "explain": "统一身份要核实三个层次。Linux 组决定项目成员身份，Slurm 关联决定作业账户，AI 策略决定能否发起推理。停用模型访问不会撤销 NFS 文件权限。",
    "boundary": "只在教学集群空闲、无人对话、原成员已启用时操作。暂停和恢复整段执行，勿关闭窗口。故意拒绝的 Slurm 作业会留下非零退出记录，仍可能计入独立的 CPU 账。",
    "note": "在空闲窗口执行整段停用测试。若中断先复核 g05.before 及 lab-ai history。",
    "deliverable": "保留 g05.other、g05.before、g05.denied、g05.after、g05.history 和 g05.ok，并注明非零 Slurm 退出码的实验原因。",
    "steps": [
      {
        "title": "确认成员视图和跨组拒绝",
        "why": "检查该成员自己的用量。再以相同身份申请查看信号组账单，预期收到 FORBIDDEN。",
        "expect": "只可查询本人用量，跨组请求明确返回 FORBIDDEN。命令不存在或网络断开均不能算权限测试通过。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-as brain02 lab-ai usage\nrc=0\nlab-as brain02 lab-ai bill \"$(date -u +%Y-%m)\" signal > g05.other 2>&1 || rc=$?\ntest \"$rc\" -ne 0\ngrep -F 'FORBIDDEN' g05.other\n)"
      },
      {
        "title": "暂停脑组第二名用户，提交一份短作业",
        "why": "暂停前核实脑组至少还剩 528 个 token，供恢复后的短问句使用，含 512 个上下文 token 和 16 个输出 token。余额不足时先停止。保存原状态并设置退出回退，再练习拒绝与恢复。",
        "expect": "应依次看到暂停成功、DISABLED、恢复成功。若看到宿主服务异常，按下方排障卡查清原因，不把任意报错当作拒权。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ntest -z \"$(squeue -ah)\"\nlab-ai json > g05.before\npython3 - <<'PY'\nimport json\nd=json.load(open('g05.before'))\nassert not d['busy'], 'inference busy'\nassert d['users']['brain02']['enabled'], 'member already disabled; stop'\ng=d['groups']['brain']\nrequired=512+16  # 先给恢复后的短问句留足上下文和输出额度。\nprint('quota',g['quota'],'remaining',g['remaining'],'required',required)\nassert g['remaining']>=required, '脑组剩余额度不足 528，暂不暂停成员。请用 lab-ai quota brain 核对'\nPY\ntrap 'lab-ai resume brain02' EXIT\nlab-ai pause brain02\nlab-ai status\nrc=0\nlab-as brain02 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 2 --immediate=15 lab-ai ask '只回答数字，二加三等于几？' --max-tokens 16 > g05.denied 2>&1 || rc=$?\ncat g05.denied\ntest \"$rc\" -ne 0\ngrep -Fq 'DISABLED' g05.denied\nlab-ai resume brain02\ntrap - EXIT\n)"
      },
      {
        "title": "复核拒权未计费，再验证可用",
        "why": "复核拒绝期间未产生费用，再由已恢复的成员发起一笔新请求。拒绝演示申请 2 分钟，恢复后真实推理申请 5 分钟。首次初始化可能较慢，成功调用会产生教学用量。",
        "expect": "拒绝次数增加，拒绝期间本组 token 与金额不变。确认账号恢复、槽位空闲、余额仍足够，再验证 PASS ai-ask。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai json > g05.after\nlab-ai history | tee g05.history\npython3 - <<'PY'\nimport json\na,b=[json.load(open('g05.'+s)) for s in ('before','after')]\nassert a['month']==b['month']\nx,y=a['groups']['brain'],b['groups']['brain']\nassert y['quota']==x['quota'] and y['tokens']==x['tokens'] and y['amount_micros']==x['amount_micros']\nassert y['denied']>x['denied']\nassert b['users']['brain02']['enabled']\nassert y['remaining']>=512+16 and not b['busy'], '成员已恢复，请检查脑组余额和推理槽位后再复测'\nprint('denials',x['denied'],'->',y['denied'],'CNY',y['amount_cny'])\nPY\nlab-as brain02 srun -A brain --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 5 --immediate=15 lab-ai ask '只输出一个整数，二加三等于几？' --max-tokens 16 | tee g05.ok\ngrep -Fq 'PASS ai-ask' g05.ok\necho PASS g05\n)"
      }
    ],
    "faults": [
      {
        "symptom": "中断后用户仍不可用，或复权后推理超时",
        "fix": "确认是本轮临时暂停且原状态为启用。待网关空闲后用 lab-ai resume brain02，再检查 lab-ai status。其他管理员停用的成员不能擅自复权。 若复测超时，先按作业号核对流水和 sacct。running 时继续等，ok 表示已记账。核实请求已结束且未成功后再决定是否重提。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\npython3 -c 'import json; print(json.load(open(\"g05.before\"))[\"users\"][\"brain02\"])'\nlab-ai status\nlab-ai history | head -8\nsqueue -ah -o '%i|%u|%T|%R'\nlab-ai detail \"$(date -u +%Y-%m)\" brain | tail -10\nsacct -nPX -u brain02 -o JobIDRaw,Cluster,User,Account,State,ExitCode,NodeList,AllocTRES | tail -10\n)"
      },
      {
        "symptom": "停用测试没有返回 DISABLED",
        "fix": "核查用户原组、c01 的 GPU 分配和 Slurm 许可。先确认恢复已完成，再排查是否因排队、网络或成员关系提前失败。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ncat g05.denied\nlab-as brain02 id\nscontrol show licenses\nlab-ai status\n)"
      }
    ]
  },
  {
    "id": "g06",
    "title": "调低信号组额度并验证拒绝扣费",
    "goal": "只在无人使用的窗口把信号组月额度临时调到已用值，核对拒绝结果、恢复原值，再验证新请求可以通过。",
    "explain": "同组成员共享 UTC 账期内的输入和输出 token 配额。网关会先检查上下文与输出上限的预留空间，按成功调用实际用量结算。即使余额为正，余额过小仍可导致 QUOTA。",
    "boundary": "本课会暂时阻止信号组新的模型调用。禁止与其他对话或管理员变更并行。记录本轮原值并确认恢复，别把示例默认值当作回退目标。",
    "note": "配额测试整段执行，回退值取自实时账本。拒绝的作业可在 Slurm 记录中显示为失败。",
    "deliverable": "保存变更前后快照、拒绝记录、成功记录和权限审计，分别写出原上限、实验上限、实际扣费及复原后余额。",
    "steps": [
      {
        "title": "区分月额度、CPU 限额和许可证",
        "why": "观察各类资源单位。-A signal 对应 Slurm 关联，ollama 是并发许可，lab-ai quota signal 显示当月实际用量。",
        "expect": "确认 signal01 属于信号组。CPU 核、并发许可数与 token 余额按各自单位独立读取。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai quota signal\nlab-as signal01 lab-ai quota signal\nsacctmgr -nP show assoc where account=signal format=Account,User,GrpTRES\nscontrol show licenses\n)"
      },
      {
        "title": "临时耗尽可用额度，实测 QUOTA",
        "why": "先记录原上限和已用量。信号组至少还要剩 528 个 token，供恢复后的短问句使用。余额不足时不调额。检查通过后临时把上限降到已用量，验证拒绝，再恢复原值。",
        "expect": "临时余额为 0，作业内调用返回 QUOTA。恢复值为本轮记录的 original。告警需连续达到阈值，本课的瞬时拒绝未必产生通知。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ntest -z \"$(squeue -ah)\"\nlab-ai json > g06.before\npython3 - <<'PY'\nimport json\nd=json.load(open('g06.before'))\nassert not d['busy'], 'inference busy'\nassert d['users']['signal01']['enabled'], 'member already disabled; stop'\ng=d['groups']['signal']\nrequired=512+16  # 先给恢复后的短问句留足上下文和输出额度。\nprint('quota',g['quota'],'remaining',g['remaining'],'required',required)\nassert g['remaining']>=required, '信号组剩余额度不足 528，暂不调额。请用 lab-ai quota signal 核对'\nPY\nread -r used old < <(python3 -c 'import json; g=json.load(open(\"g06.before\"))[\"groups\"][\"signal\"]; print(g[\"tokens\"],g[\"quota\"])')\n[[ \"$used\" =~ ^[0-9]+$ && \"$old\" =~ ^[0-9]+$ ]]\necho \"used=$used original=$old\"\ntrap 'lab-ai set-quota signal \"$old\"' EXIT\nlab-ai set-quota signal \"$used\"\nlab-ai quota signal\nrc=0\nlab-as signal01 srun -A signal --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 2 --immediate=15 lab-ai ask '只回答数字，二加三等于几？' --max-tokens 16 > g06.denied 2>&1 || rc=$?\ncat g06.denied\ntest \"$rc\" -ne 0\ngrep -Fq 'QUOTA' g06.denied\nlab-ai set-quota signal \"$old\"\ntrap - EXIT\n)"
      },
      {
        "title": "对账并复测信号组",
        "why": "复核快照、变更记录和成员状态，确认拒绝期间未计费。拒绝演示申请 2 分钟，恢复后真实推理申请 5 分钟。首次加载模型可能较慢。",
        "expect": "上限恢复到原值，拒绝次数增加。核实剩余额度和槽位，再提交输出上限为 16 的短问题，确认成功用量已扣减。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai json > g06.after\nlab-ai history | tee g06.history\npython3 - <<'PY'\nimport json\na,b=[json.load(open('g06.'+s)) for s in ('before','after')]\nassert a['month']==b['month']\nx,y=a['groups']['signal'],b['groups']['signal']\nassert y['quota']==x['quota'] and y['tokens']==x['tokens'] and y['amount_micros']==x['amount_micros']\nassert y['denied']>x['denied']\nassert b['users']['signal01']['enabled']\nassert y['remaining']>=512+16 and not b['busy'], '额度已恢复，请检查信号组余额和推理槽位后再复测'\nprint('denials',x['denied'],'->',y['denied'],'CNY',y['amount_cny'])\nPY\nlab-as signal01 srun -A signal --gres=gpu:1 --licenses=ollama:1 -N1 -n1 -c1 -t 5 --immediate=15 lab-ai ask '只回答一个整数，三乘五等于几？' --max-tokens 16 | tee g06.ok\ngrep -Fq 'PASS ai-ask' g06.ok\nlab-ai quota signal\necho PASS g06\n)"
      }
    ],
    "faults": [
      {
        "symptom": "终端中断后如何回退，或恢复额度后推理超时",
        "fix": "核对当月、项目、原额度和最近两条变更。仅在确认本轮变更未回退时用 lab-ai set-quota signal 原值 恢复，把原值替换为核准的十进制数字。若期间有新策略请停止并交接。 若复测超时，先按作业号核对流水和 sacct。running 时继续等，ok 表示已记账。核实请求已结束且未成功后再决定是否重提。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\npython3 -c 'import json; print(json.load(open(\"g06.before\"))[\"groups\"][\"signal\"])'\nlab-ai quota signal\nlab-ai status\nlab-ai history | head -8\nsqueue -ah -o '%i|%u|%T|%R'\nlab-ai detail \"$(date -u +%Y-%m)\" signal | tail -10\nsacct -nPX -u signal01 -o JobIDRaw,Cluster,User,Account,State,ExitCode,NodeList,AllocTRES | tail -10\n)"
      },
      {
        "symptom": "仍有余额却收到 QUOTA",
        "fix": "检查输出上限、输入长度和会话历史。设 N 为本次输出上限，B 为 96 加上每条消息的 UTF-8 字节数及每条 24 的预留。B+N 超过 2048 会返回 CONTEXT。否则余额低于 N+max(512,B+N) 时返回 QUOTA。短问题取 N=16、32、128 时分别至少留 528、544、640 个 token。先缩短提示词或新建会话，再按批准额度申请调整。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai quota signal\nlab-ai detail \"$(date -u +%Y-%m)\" signal | tail -6\n)"
      }
    ]
  },
  {
    "id": "g07",
    "title": "让两个课题组争用一个推理许可",
    "goal": "用两份短批作业观察单个逻辑许可的排队行为。核对 CPU 核仍有空闲时，后提交的作业为何不能立即运行。",
    "explain": "许可按作业持有。把两个课题组的作业放在不同节点，可以将 CPU 或节点不足与全局许可不足区分开。两份作业只申请 --licenses=ollama:1，分别在 c01、c02 执行 sleep。请保留原命令。若额外申请 --gres=gpu:1，c02 无法满足条件，排队原因就变了。",
    "boundary": "队列必须空闲，两个节点均可用。只在本机教学环境执行。会产生两笔 Slurm 作业与 CPU 使用量，两份作业都不调用模型，不产生 token 费用。",
    "note": "实验持续约 20 秒，等待两笔批作业自然结束。出现异常先查队列。",
    "deliverable": "交付 g07.queue、g07.held、g07.sacct 和 g07.recheck。能向主管解释为什么后者虽有空闲 CPU 也要等待。",
    "steps": [
      {
        "title": "排除其他作业和不可用节点",
        "why": "记录两台节点、CPU 和许可证，先确认实验起点。",
        "expect": "两台节点均 idle，许可证 Free=1。若许可被占用，请先查看持有者。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ntest -z \"$(squeue -ah)\"\nsinfo -Nh -o '%N|%T|%C' | tee g07.nodes\ngrep -F 'c01|idle|' g07.nodes\ngrep -F 'c02|idle|' g07.nodes\nscontrol show licenses | tee g07.licenses\ngrep -E 'LicenseName=ollama([[:space:]]|$)' g07.licenses\ngrep -E 'Free=1([[:space:]]|$)' g07.licenses\n)"
      },
      {
        "title": "固定节点，观察后一笔作业排队",
        "why": "第一份绑定 c01，等它运行后把第二份送往 c02。用两次采样记录后者的等待原因和当时的许可证使用量。",
        "expect": "第一笔 RUNNING，第二笔 PENDING，许可证 Used=1。调度循环刚开始时原因可能暂显示 Priority，需按下方账本终态交叉核对。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nfirst=$(lab-as brain01 sbatch --parsable -A brain -J ai-hold -w c01 --licenses=ollama:1 -N1 -n1 -c1 -t 1 -o /dev/null --wrap='sleep 15')\na=${first%%;*}\n[[ \"$a\" =~ ^[0-9]+$ ]]\necho \"$a\" > g07.first\nfor i in {1..25};do\n  squeue -ah -o '%i|%T|%R' > g07.start\n  if grep -Fq \"$a|RUNNING|\" g07.start;then break;fi\n  sleep 1\ndone\ngrep -F \"$a|RUNNING|\" g07.start\nsecond=$(lab-as signal01 sbatch --parsable -A signal -J ai-next -w c02 --licenses=ollama:1 -N1 -n1 -c1 -t 1 -o /dev/null --wrap='sleep 2')\nb=${second%%;*}\n[[ \"$b\" =~ ^[0-9]+$ && \"$a\" != \"$b\" ]]\necho \"$b\" > g07.second\nsleep 2\nsqueue -ah -o '%i|%T|%R' | tee g07.queue\nscontrol show licenses | tee g07.held\ngrep -F \"$a|RUNNING|\" g07.queue\ngrep -F \"$b|PENDING|\" g07.queue\ngrep -E 'Used=1([[:space:]]|$)' g07.held\n)"
      },
      {
        "title": "从记账时间核实不存在重叠",
        "why": "两份作业都完成后，从数据库核对节点、用户和起止时间，再确认许可证释放。",
        "expect": "两份作业均为 COMPLETED，后一笔开始时间不早于前一笔结束，许可恢复空闲。此证据验证调度串行，不能当作物理 GPU 压力测试。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\na=$(cat g07.first)\nb=$(cat g07.second)\n[[ \"$a\" =~ ^[0-9]+$ && \"$b\" =~ ^[0-9]+$ ]]\nfor i in {1..55};do\n  sacct -nPX -j \"$a,$b\" -o JobIDRaw,User,Account,State,NodeList,Start,End > g07.sacct\n  if [[ $(grep -cF '|COMPLETED|' g07.sacct) == 2 ]];then break;fi\n  sleep 1\ndone\ncat g07.sacct\npython3 - \"$a\" \"$b\" <<'PY'\nimport sys,datetime\nrows={r[0]:r for r in (line.strip().split('|') for line in open('g07.sacct'))}\na,b=rows[sys.argv[1]],rows[sys.argv[2]]\nassert a[1:5]==['brain01','brain','COMPLETED','c01']\nassert b[1:5]==['signal01','signal','COMPLETED','c02']\nfmt=datetime.datetime.fromisoformat\nassert fmt(a[5])<fmt(a[6])<=fmt(b[5])<fmt(b[6])\nprint('License intervals did not overlap')\nPY\nscontrol show licenses | tee g07.recheck\ngrep -E 'Free=1([[:space:]]|$)' g07.recheck\necho PASS g07\n)"
      }
    ],
    "faults": [
      {
        "symptom": "没有观察到第二份作业排队",
        "fix": "先核对许可证名称、数量和提交参数。若采样时间晚于第一份结束，不能据此判定调度失效。等作业自然退出后，在独占窗口重跑第 2 步。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nscontrol show licenses\nsqueue -ah -o \"%i|%u|%T|%R\"\ncat g07.queue\n)"
      },
      {
        "symptom": "账本中暂时没有两笔 COMPLETED",
        "fix": "仍在队列时等作业结束，再排查 SlurmDBD 的写入延迟。若状态 FAILED，按 ID 查看 ExitCode、分配与策略，不取消无关作业。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nscontrol ping\nsqueue -ah -o \"%i|%u|%T|%R\"\nlab-admin status\ncat g07.sacct\n)"
      }
    ]
  },
  {
    "id": "g08",
    "title": "触发、定位并复核推理告警",
    "goal": "在保留模型服务的同时注入受控探测信号，沿 Prometheus、Alertmanager、本地接收端核对通知到达和恢复。",
    "explain": "探测信号与模型真实性能分开。规则进入 pending，条件持续后为 firing。Alertmanager 路由至本机收件箱。恢复应匹配同一告警名、指纹与首次触发时间，再另查服务状态。",
    "boundary": "仅使用教学专用的 lab-gpu drill。演练不会故意耗尽显存、破坏模型或停用驱动。不要关掉服务，在另一终端运行 lab-monitor alerts 观察变化。",
    "note": "等待一次完整的触发和恢复通知。不要同时运行第二轮。",
    "deliverable": "保留 g08.drill、g08.recovered、g08.pair，写明本次只验证探测和告警链路，并列出至少两个真实运行风险指标。",
    "steps": [
      {
        "title": "留存演练前通知",
        "why": "检查模型、监控和本地通知。保存当前事件，以免把历史报警当作本轮结果。",
        "expect": "监控接口可返回通知数组，当前没有同名演练在途。真实服务故障先独立处理。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-gpu status\nlab-monitor alerts\nlab-monitor json > g08.before\npython3 - <<'PY'\nimport json\nd=json.load(open('g08.before'))\nassert isinstance(d['events'],list)\nassert not [a for a in d['alerts'] if a['labels']['alertname']=='HpcAiProbeDrill']\nprint('prior notifications',len(d['events']))\nPY\n)"
      },
      {
        "title": "启动真实告警链路",
        "why": "可在另一个终端运行 lab-monitor alerts，观察 HpcAiProbeDrill。命令保留时间戳，等待控制端回退并复核恢复通知。",
        "expect": "出现演练成功和 resolved 核验标志。若未等到回执，请先查本地历史，勿靠重复演练覆盖首次失败证据。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nt=$(date -u +%s)\necho \"$t\" > g08.start\nlab-gpu drill | tee g08.drill\ngrep -Fq 'PASS ai-drill' g08.drill\nlab-monitor ai-wait drill resolved \"$t\" | tee g08.recovered\ngrep -Fq 'PASS ai-wait drill resolved' g08.recovered\n)"
      },
      {
        "title": "匹配同一事件并复查服务",
        "why": "从新通知中配对本轮故障和恢复。把完整事件对保存在学员目录，再检查 Ollama、计量服务和 WebUI。",
        "expect": "配对通知状态按 firing、resolved 顺序出现。该规则已解除，模型相关服务均在线。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-monitor json > g08.after\npython3 - <<'PY'\nimport json\nfrom pathlib import Path\na,b=[json.load(open('g08.'+x)) for x in ('before','after')]\nev=[e for e in b['events'] if e not in a['events'] and e['alertname']=='HpcAiProbeDrill']\npairs=[(x,y) for i,x in enumerate(ev) for y in ev[i+1:] if\n       x['status']=='firing' and y['status']=='resolved' and\n       (x['fingerprint'],x['startsAt'])==(y['fingerprint'],y['startsAt'])]\nassert pairs, 'no matching notification pair for this run'\nPath('g08.pair').write_text(json.dumps(pairs[-1],ensure_ascii=False,indent=2))\nfor x in pairs[-1]:\n    print(x['received_utc'],x['alertname'],x['status'],x['fingerprint'])\nassert not any(x['labels']['alertname']=='HpcAiProbeDrill' for x in b['alerts'])\nPY\nlab-gpu status\necho PASS g08\n)"
      }
    ],
    "faults": [
      {
        "symptom": "Prometheus 显示活动告警，收件箱未收到",
        "fix": "核查规则持续时间、Alertmanager 活动记录、路由和本机接收端，注意采集刷新间隔。告警仪表板和通知历史的时间字段不同。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-monitor status\nlab-monitor alerts\nlab-monitor history | tail -12\n)"
      },
      {
        "symptom": "活动告警消失却没有恢复通知",
        "fix": "核对本轮开始时间、指纹、事件名和接收时间。若窗口中途关闭，先看演练标志与当前服务状态，如实记录缺失的回执，勿把未收到通知写成已复核。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ncat g08.start\nlab-monitor history | tail -16\nlab-gpu json\n)"
      }
    ]
  },
  {
    "id": "g09",
    "title": "按月导出账单，逐笔复算 token 费用",
    "goal": "用一份脱敏调用明细和已开通用户的月汇总，分组核实成功次数、输入、输出与金额。",
    "explain": "教学费率每输入 token 2 微元，每输出 token 6 微元。人民币 1 元等于 1000000 微元。用整数累计，展示时再转为六位小数。此课核对 AI 明细，统一试算在管理平台的「用量账单」中另行核对。",
    "boundary": "先完成第 3、5、6 课确保两组都有本月成功记录。账期采用 UTC。在无新请求的窗口导出，避免两张 CSV 的截止时间不同。全站仅为本机教学试算，不收取真实费用。",
    "note": "保留 all.csv 和 detail.csv 供管理员核对。只向对应组交付 brain.csv 或 signal.csv。",
    "deliverable": "留存 g09.month、g09.meta、四张 CSV 和 g09.check。能按项目解释余额、单笔金额与实际费用的区别。",
    "steps": [
      {
        "title": "锁定账期和统计范围",
        "why": "记录月份与费率，查询两组总量。要复算历史月份时另建证据目录，避免覆盖本轮数据。",
        "expect": "两组都有成功记录，费率与本课匹配。如现场已改价，先核实历史生效时间，不拿新价覆盖旧账。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nm=$(date -u +%Y-%m)\necho \"$m\" | tee g09.month\nlab-ai usage \"$m\"\nlab-ai json > g09.meta\npython3 - <<'PY'\nimport json\nd=json.load(open('g09.meta'))\nprint(d['rates_micros'])\nassert d['rates_micros']=={'input':2,'output':6}\nassert not d['busy']\nfor g in ('brain','signal'):\n    assert d['groups'][g]['requests']>0, 'missing successful '+g+' request'\nPY\n)"
      },
      {
        "title": "导出管理员总账和单组分账",
        "why": "bill 每个用户一行，detail 每笔请求一行。为脑组与信号组分别导出。Windows 可双击学习站目录的 AI-Bill.cmd 导出 UTC 当月，或在该目录 PowerShell 运行 .\\AI-Bill.cmd 2026-12 指定月份。在脚本输出的目录核对本次快照。",
        "expect": "核对表头。汇总含 requests、tokens、amount_micros、amount_cny 等，明细含 source 和 job_id。当前版本中，命令行和网页成功调用都应有数字作业号。旧版 WebUI 明细可能为空，按原始时间单列复核。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nm=$(cat g09.month)\n[[ \"$m\" =~ ^[0-9]{4}-[0-9]{2}$ ]]\nlab-ai bill \"$m\" > g09.bill.csv\nlab-ai detail \"$m\" > g09.detail.csv\nfor p in brain signal; do\n  lab-ai bill \"$m\" \"$p\" > \"g09.$p.csv\"\ndone\ncat g09.bill.csv\nhead -1 g09.detail.csv\n)"
      },
      {
        "title": "独立复算，逐人核销",
        "why": "按用户重算每笔成功费用。检查未成功的记录不产生 token 或金额，账单来自同一 UTC 账期，两张分组表不包含其他组。",
        "expect": "应有两组各自的六位金额和 PASS ai-reconcile。若有新请求插入，请在空闲时重新导出同一批数据。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\npython3 - <<'PY' | tee g09.check\nimport csv\nfrom decimal import Decimal\nfrom pathlib import Path\ndef read(s):\n    with open('g09.'+s+'.csv',encoding='utf-8-sig',newline='') as f:return list(csv.DictReader(f))\nm=Path('g09.month').read_text().strip()\nbill,detail=read('bill'),read('detail')\nimport json\nassert len(bill)==len({r['user'] for r in bill}) and {r['user'] for r in bill}==set(json.load(open('g09.meta'))['users'])\nassert len({r['id'] for r in detail})==len(detail)\nagg={r['user']:[0,0,0,0] for r in bill}\nfor r in detail:\n    assert r['created_utc'][:7]==m and r['user'][:-2]==r['project']\n    assert r['status']!='running', 'wait until the request ends'\n    i,o,c=map(int,[r['input_tokens'],r['output_tokens'],r['amount_micros']])\n    assert i+o==int(r['tokens']) and c==2*i+6*o\n    assert Decimal(r['amount_cny'])*1000000==c\n    if r['status']!='ok':\n        assert i==o==c==0\n        continue\n    agg[r['user']]=[a+b for a,b in zip(agg[r['user']],[1,i,o,c])]\nfor r in bill:\n    n,i,o,c=agg[r['user']]\n    assert r['month']==m and r['user'][:-2]==r['project']\n    assert [n,i,o,i+o,c]==[int(r[k]) for k in ['requests','input_tokens','output_tokens','tokens','amount_micros']]\n    assert Decimal(r['amount_cny'])*1000000==c\nfor p in ['brain','signal']:\n    part=read(p)\n    assert len(part)>=2 and part==[r for r in bill if r['project']==p]\n    total=sum(int(r['amount_micros']) for r in part)\n    print(m,p,'CNY',format(Decimal(total)/1000000,'.6f'))\nprint('PASS ai-reconcile')\nPY\necho PASS g09\n)"
      }
    ],
    "faults": [
      {
        "symptom": "计费与 Slurm 统计不一致",
        "fix": "分别核对 CPU 分配和模型调用。WebUI 对话有自己的 webui 作业号。仅占用许可的作业可能从未调用模型。按 source、job_id 和 UTC 时间核对。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nlab-ai usage\nsacct -X -nP -S \"$(date -u +%Y-%m-01)\" -o JobIDRaw,User,Account,State,ElapsedRaw | tail -12\n)"
      },
      {
        "symptom": "汇总与明细差一笔",
        "fix": "检查 running 状态、重复事件编号、账期边界及并发。不要手动删除拒绝或失败行，保留两份原始导出并重新采样进行对照。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ndate -u\nwc -l g09.*.csv\nlab-ai status\ntail -3 g09.detail.csv\n)"
      }
    ]
  },
  {
    "id": "g10",
    "title": "交接本地模型服务与验收材料",
    "goal": "从运行状态、许可、告警、权限变更和账本复算形成一份可核验的本机交班包。",
    "explain": "监控反映采样时刻，审计记录管理操作，SlurmDBD 和模型账本各记录自己的事件。交班材料应有统一 UTC 时间与完整性清单，另列未解决的问题。",
    "boundary": "按顺序完成前 9 课。打包内容包括两个教学组的账单与告警记录，限本机管理员核对。不要向外发送。浏览器对话和密码均不放入交班文件。",
    "note": "本轮验收只核对 g03.job 选定的主作业。历史 TIMEOUT 事件另按作业号和用量流水复核并注明处置情况。交班包仅供本机使用。",
    "deliverable": "提交当班摘要、已核验的本地交班包及浏览器对话人工验证说明。独立写出迁移物理集群前仍要测试的物理 GPU 隔离、权限与计价项目。",
    "steps": [
      {
        "title": "复查当前状态与演练回退",
        "why": "在空闲时执行最后一轮巡检，核对两组的额度、已启用用户数、当前告警和许可证回收。 启动后首次抓取、自动备份和告警恢复可能尚未结束。每次巡检限时 10 秒，未通过时等 4 秒，最多检查 8 次。",
        "expect": "应看到主服务在线、没有未处理的告警、许可证空闲、队列为空。任何真实异常须先记录并排查。 若持续未通过，查看 g10.inspect 和 lab-monitor alerts，核对采集目标与最近备份。已启用 AI 时再查 lab-gpu status。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nfor attempt in {1..8}; do\n  if timeout -k 2s 10s lab-monitor inspect > g10.inspect 2>&1 && grep -Fxq 'PASS inspection' g10.inspect; then\n    break\n  fi\n  cat g10.inspect >&2\n  if (( attempt == 8 )); then\n    echo '复检仍有异常，请核查采集目标、最近自动备份和活跃告警。' >&2\n    lab-monitor alerts >&2 || true\n    exit 1\n  fi\n  printf '巡检第 %s 次未通过，4 秒后复查。\\n' \"$attempt\" >&2\n  sleep 4\ndone\ncat g10.inspect\ndate -u +%FT%TZ | tee g10.utc\nlab-gpu status | tee g10.gpu\nlab-ai status | tee g10.meter\nlab-ai json > g10.state\nlab-monitor alerts | tee g10.alerts\nscontrol show licenses | tee g10.license\ngrep -Eq 'Free=1([[:space:]]|$)' g10.license\ntest -z \"$(squeue -ah)\"\n)"
      },
      {
        "title": "关联推理作业、限额回退和告警证据",
        "why": "重新查询当前集群的 sacct，与 G03 快照和 G09 当月成功流水逐项核对。再确认配额已恢复，告警和恢复记录具有相同指纹及开始时间。",
        "expect": "G03 主作业应在 hpc-lab 的 c01 上分配 gres/gpu=1，用户 brain01、账户 brain，状态 COMPLETED 且退出码 0:0。明细中同一作业号须有 slurm 入口的 ok 记录和正用量。跨月时保留旧证据，按新账期重新练习。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\ngrep -Fx 'PASS ai-reconcile' g09.check\nscontrol show config | grep -E '^ClusterName[[:space:]]*=[[:space:]]*hpc-lab[[:space:]]*$'\npython3 - <<'PY' | tee g10.summary\nimport json,csv,re,subprocess\nfrom pathlib import Path\ndef text(f):return Path(f).read_text().strip()\ndef data(f):return json.loads(text(f))\nj=text('g03.job')\nassert re.fullmatch(r'[1-9][0-9]*',j), '请核对 G03 作业号'\nfields='JobIDRaw,User,Account,State,NodeList,ElapsedRaw,AllocTRES,ExitCode,Cluster'\nlive=subprocess.check_output(['sacct','-nPX','-j',j,'-o',fields],text=True,timeout=15)\nfor source,raw in [('g03.sacct',text('g03.sacct')),('SlurmDBD',live)]:\n    rows=[line.split('|') for line in raw.splitlines() if line.startswith(j+'|')]\n    assert len(rows)==1, (source,j,'缺失或重复的主作业记录')\n    row=rows[0]\n    assert row[:5]==[j,'brain01','brain','COMPLETED','c01'], (source,row)\n    assert len(row)>=7 and 'gres/gpu=1' in row[6].split(','), (source,row)\n    # 旧版 G03 快照只有前七列，退出码与集群始终从当前 SlurmDBD 复核。\n    if source=='SlurmDBD' or len(row)!=7:\n        assert row[7:]==['0:0','hpc-lab'], (source,row)\n    print(source,'|'.join(row))\nd=data('g10.state')\nassert d['month']==text('g09.month')\nassert d['users']['brain02']['enabled'] and not d['busy']\nassert d['groups']['signal']['quota']==data('g06.before')['groups']['signal']['quota']\na,b=data('g08.pair')\nassert (a['status'],b['status'])==('firing','resolved')\nassert (a['fingerprint'],a['startsAt'])==(b['fingerprint'],b['startsAt'])\nwith open('g09.detail.csv',encoding='utf-8-sig',newline='') as f:\n    assert any(r['job_id']==j and r['status']=='ok' and r['user']=='brain01'\n               and r['project']=='brain' and r['source']=='slurm' and int(r['tokens'])>0\n               and r['created_utc'][:7]==d['month'] for r in csv.DictReader(f)), '未找到 G03 对应的成功推理流水'\nprint('HPC-Lab AI 交接',text('g10.utc'),d['model'],'推理作业',j)\nprint('告警',a['alertname'],a['fingerprint'],a['received_utc'],'->',b['received_utc'])\nprint(text('g09.check'))\nprint('另核对 WebUI 对话、待跟进事项、交班人、接收人和下次复查时间')\nPY\n)"
      },
      {
        "title": "生成、回读并核验交班包",
        "why": "只收集明确列出的证据，逐个计算 SHA-256，创建新压缩包再回读逐项比对。没有打包生成文本和完整会话。",
        "expect": "应看到 Verified evidence files 20 和新压缩包路径。校验和便于发现意外修改，证据包不等于推理数据或服务备份。",
        "code": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\npython3 - <<'PY'\nfrom pathlib import Path\nimport tempfile,hashlib,tarfile,shutil\nnames=('g03.job g03.sacct g05.history g06.history g07.queue g07.sacct g08.pair '\n       'g09.month g09.bill.csv g09.detail.csv g09.brain.csv g09.signal.csv g09.check '\n       'g10.utc g10.gpu g10.meter g10.alerts g10.inspect g10.license g10.summary').split()\nfolder=Path(tempfile.mkdtemp(dir='.',prefix='ai-handover-'))\nrows=[]\nfor name in names:\n    src=Path(name)\n    assert src.is_file() and not src.is_symlink() and src.stat().st_size>0,name\n    dest=folder/name\n    shutil.copyfile(src,dest)\n    rows.append(hashlib.sha256(dest.read_bytes()).hexdigest()+'  '+name)\n(folder/'SHA256SUMS').write_text('\\n'.join(rows)+'\\n')\nout=folder.with_name(folder.name+'.tar.gz')\nwith tarfile.open(out,'x:gz') as t:\n    for name in names+['SHA256SUMS']:t.add(folder/name,arcname=name)\nwith tarfile.open(out,'r:gz') as t:\n    assert t.extractfile('SHA256SUMS').read().decode().splitlines()==rows\n    for row in rows:\n        sha,name=row.split()\n        assert hashlib.sha256(t.extractfile(name).read()).hexdigest()==sha\nprint('Verified evidence files',len(names),out.resolve())\nPY\necho PASS g10\n)"
      }
    ],
    "faults": [
      {
        "symptom": "交接证据缺失，或 Slurm 状态和计费流水不一致",
        "fix": "按 g03.job 的准确作业号核对主作业与推理流水。其他作业的 TIMEOUT 要单独记录，不能替换或删掉原始明细。若选中的作业超时但已有 ok 流水，先核对扣量并交接，勿直接重提。仅在确认缺少证据时回到对应课程复查。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nls -lt g0* g10.* | sed -n '1,35p'\ndate -u\nj=$(cat g03.job)\n[[ \"$j\" =~ ^[1-9][0-9]*$ ]]\nsacct -nPX -j \"$j\" -o JobIDRaw,User,Account,State,NodeList,AllocTRES,ExitCode,Cluster\ncat g03.sacct\nm=$(cat g09.month)\nlab-ai detail \"$m\" brain | awk -F, -v j=\"$j\" 'NR==1 || $6==j'\n)"
      },
      {
        "symptom": "复查发现资源仍忙或监控告警未解除",
        "fix": "先核对运行任务和服务负载。确认是否有真实使用者、临时变更或告警恢复延迟。未解决时把影响、证据和责任人写成交接事项。",
        "check": "(\nset -euo pipefail\numask 077\nexport TZ=UTC LC_ALL=C.UTF-8\ntest \"$(id -un)\" = trainee\ntest \"$(hostname)\" = control\nmkdir -p \"$HOME/hpc-labs/ai-labs\"\ncd \"$HOME/hpc-labs/ai-labs\"\nscontrol show licenses\nsqueue -ah -o \"%i|%u|%T|%R\"\nlab-monitor alerts\nlab-ai history | head -5\n)"
      }
    ]
  }
]
