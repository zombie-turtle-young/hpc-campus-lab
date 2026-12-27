# 参与开发

请在单独的工作副本中修改源码，保留原有实验实例。合并前说明操作系统、变更模块、验证命令与结果。未跑过的实机路径单独列出，例如没有 NVIDIA GPU 时请说明只验证了基础环境。

## 本地离线检查

用没有运行数据的干净检出目录，准备 Linux、Python 3.12、Bash 与 Node.js 20 或更高版本。以下检查不需要真实的 Slurm、GPU、网络或 npm 依赖。

```bash
python3 -B tools/verify.py
python3 -B -m unittest discover -s tests -v
node --test tests/*.test.cjs
node tools/prepare-deps.cjs --with-ai --dry-run
```

`tools/verify.py` 会扫描未跟踪和已忽略的文件，安装过实例的工作目录会被拒绝。另用一次干净检出做发布验证，切勿为了通过检查而清除实例。不要提交预生成的凭据、账号、虚拟磁盘、第三方归档、真实输出或课程书库。

## 构建 Windows 发布包

使用干净检出、Git、Windows PowerShell 和 Python 3.11 以上版本。先完成上面的源码检查并提交要发布的变更。打包器从指定 Git 提交读取文件，构建目录和运行时缓存放在仓库以外。

```powershell
.\tools\prepare-node.ps1 -NodeDir ..\release-build\node
python -B tools/build-release.py --version v0.1.0 --ref HEAD --node-dir ..\release-build\node --output-dir ..\release-build\v0.1.0
python -B tools/build-release.py --verify --version v0.1.0 --ref HEAD --output-dir ..\release-build\v0.1.0
```

首次准备便携 Node.js 时需要联网，已有原始归档时可用 `-Offline` 复核。使用未占用的输出目录。检查 ZIP 的 `RELEASE-MANIFEST.json`、`node-runtime.json` 和 `runtime/LICENSE`。从 ZIP 解压到新目录试运行 `.\Install.cmd --dry-run`，再按[操作清单](docs/operations.md)用空白测试实例验收。只发布 ZIP 和 `SHA256SUMS.txt`，并确认发布标签指向同一提交。

## 变更约定

- 课程步骤须与 `科研集群学习站/实验环境/setup/exercises/` 中对应脚本一致。调整一节课时同步检查 `assets/lessons.js`、验收标记和排错建议。新增故障实验必须提供恢复步骤。
- 涉及身份与账单时，至少测试普通成员、组负责人、管理员和跨组拒绝。金额使用明确的整数单位或十进制定点计算。保留 UTC 账期及边界用例。
- 涉及启动器时，同时测试全新安装、同名实例、下载中断、摘要不符和重复启动。不得自动注销或重置已有 WSL 发行版。
- 截图使用合成数据。测试不得打印初始口令、登录 URL 中的会话信息或真实研究内容。安全问题按 [SECURITY.md](SECURITY.md) 处理。
- Linux 脚本使用 LF，批处理脚本检出时使用 CRLF。中文文件名和包含空格的路径也应能运行。

完整实机验收参照[操作清单](docs/operations.md)。测试通过只能说明对应范围的行为，单机教学实验无法替代真实机房的容量、隔离和容灾测试。
