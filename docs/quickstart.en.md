# HPC Campus Lab

[中文首页](../README.md) · [Component sources](dependencies.md) · [Security boundaries](../SECURITY.md)

This project lets one operator rehearse the work of a research-computing team on a Windows workstation. Two Slurm workers share one WSL 2 instance. The scheduler, accounts, backing database, storage, inference and monitoring services run locally. The UI and the course are in Simplified Chinese.

## Read first

Download and extract the repository, then open [the course](../科研集群学习站/index.html) in a browser. All 70 lessons and the separate [ten-part portal guide](../科研集群学习站/实验环境/platform/guide.html) are readable offline. Copy a step to the training shell only after checking what it does. The static page never runs commands.

## Windows installer

1. On x64 Windows, [prepare WSL 2](https://learn.microsoft.com/en-us/windows/wsl/install). Download the [v0.1.0 ZIP for Windows](https://github.com/zombie-turtle-young/hpc-campus-lab/releases/download/v0.1.0/HPC-Campus-Lab-v0.1.0-windows-x64.zip) and [SHA256SUMS.txt](https://github.com/zombie-turtle-young/hpc-campus-lab/releases/download/v0.1.0/SHA256SUMS.txt). Compare `Get-FileHash .\HPC-Campus-Lab-v0.1.0-windows-x64.zip` with the published SHA-256 before extracting to a permanent folder on a local NTFS drive.
2. Double-click `Install.cmd`. The ZIP includes a portable Node.js runtime and its license in `runtime/`. First installation downloads Ubuntu Base, Ubuntu packages and monitoring tools. The optional AI stack also downloads Ollama, the Qwen model and Python packages. To retry after a network interruption, run the installer from the same directory.
3. Run `科研集群学习站\Shell.cmd` and type `lab-verify d01`. Look for `PASS d01`. Open `科研集群学习站\管理平台账号.cmd` to view local credentials after installing the AI stack.

Use `.\Install.cmd --base` for CPU-only training. Automatic AI installation requires WSL access to NVIDIA GPU 0 with at least 6 GiB VRAM and 24 GiB of remaining disk space after base setup. For an independent second installation in a **fresh folder**, run `.\Install.cmd --isolated`. Use `HPC-Lab\课程\index.html` for the second course and `127.0.0.1:28746` (portal), `localhost:28744` (Open WebUI) and `127.0.0.1:28747` (Grafana). Keep the distinct hostnames or use separate browser profiles to avoid overwriting the other WebUI login. The dedicated `HPC-Lab-ReleaseTest` distribution has its own storage, identities and services. It still shares host hardware and the WSL kernel.

## Run a job from source

Use an x64 Windows machine with WSL 2, an x64 Node.js runtime (18 or later, a supported LTS is recommended), system curl and tar. The WSL kernel must support namespaces, loop devices, XFS and NFS server functionality. The first install needs network access. No npm install is needed.

From the repository root in PowerShell, inspect the plan.

```powershell
wsl.exe --status
wsl.exe --list --verbose
node tools/prepare-deps.cjs --dry-run
```

The following steps assume the default profile. If `HPC-Lab` already belongs to another folder, select the isolated profile above. Keep the folder of each registered installation in place. Never unregister an existing distribution to resolve a name conflict.

Run each command after the previous step has succeeded.

```powershell
.\科研集群学习站\Install-Lab.cmd
.\科研集群学习站\Check.cmd
.\科研集群学习站\Shell.cmd
```

In the Linux shell, check your identity and submit the first exercise.

```bash
id -un
hostname
scontrol ping
sinfo -N -o "%N %T %c %G"
lab-verify d01
```

Expect `trainee` on `control`, workers `c01` and `c02` and a final `PASS d01`. Inspect `~/hpc-labs/reports/d01.log` if it fails. The first 60 lessons cover Linux, scheduling, accounting, monitoring and storage.

## Add GPU inference and the portal

Use a WSL-compatible NVIDIA GPU. The reference machine has a 6 GiB RTX 3060 Laptop GPU. Check `nvidia-smi` and look for `gpu:1` on c01. Wait for `squeue` to clear and close each lab shell with `exit`. The installer checks the queue and restarts the training cluster. Run the following Windows launchers separately.

| File under `科研集群学习站` | Purpose |
| --- | --- |
| `Install-AI.cmd` | Install Ollama, Qwen2.5 3B, the metering service and Open WebUI. Wait for `AI_READY`. |
| `集群管理平台.cmd` | Start the [local portal](http://127.0.0.1:18746/). |
| `管理平台账号.cmd` | Inspect the initial random portal passwords locally. Change your password after signing in. |
| `AI-Accounts.cmd` | Retrieve credentials for the separate [Open WebUI](http://127.0.0.1:18744/). |
| `关闭管理平台.cmd` | Stop the management portal. |

Use `brain02` as a member, `brain01` as a group lead, and `admin` as the administrator. New members go through group and administrator approvals. Accelerator access is a separate request. Run `lab-verify g03` once to check a real inference request with Slurm accounting. This consumes training tokens.

## Limits

Use synthetic data only. Both workers share one host. GPU scheduling does not isolate devices between hostile tenants. Lab administrators control the entire local instance. The portal provides one session for all four resource types. External applications have separate credentials. Monthly amounts are teaching estimates in CNY, with UTC periods and group-level daily storage samples. No payments are processed. The MIT license covers original project code and documentation. External packages and model weights retain their own terms.
