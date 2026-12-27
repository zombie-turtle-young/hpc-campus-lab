#!/usr/bin/env node
'use strict'
// The installers own the actual deployment. This entry only selects, preflights
// and starts them. Never enter an instance until its checkout has been verified.
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const net = require('node:net')
const {createHash} = require('node:crypto')
const deps = require('./prepare-deps.cjs')
const root = path.resolve(__dirname, '..')
const site = path.join(root, '科研集群学习站')
const lab = path.join(site, '实验环境')
const GiB = 1024 ** 3
const usage = 'Install.cmd [--auto | --base | --gpu] [--resume] [--isolated] [--no-open] [--dry-run | --check]'
const required = '请按 docs/one-click.md 核对 WSL 2。尚未安装时，可自行在管理员 PowerShell 运行 wsl.exe --install --no-distribution，再重启 Windows。'
const gpuMin = 6144
const coursePath = instance => instance.isolated ? path.join(root,'HPC-Lab','课程','index.html') : path.join(site,'index.html')

function parse(argv) {
  const flags = new Set(argv)
  const choices = ['--auto','--base','--gpu'].filter(x => flags.has(x))
  const supported = [...choices,'--help','--resume','--isolated','--no-open','--dry-run','--check']
  if (argv.some(x => !supported.includes(x)) || choices.length > 1 ||
      (flags.has('--dry-run') && flags.has('--check'))) throw Error(usage)
  return {
    mode:(choices[0]||'--auto').slice(2), resume:flags.has('--resume'), isolated:flags.has('--isolated'),
    open:!flags.has('--no-open'), plan:flags.has('--dry-run'), check:flags.has('--check'), help:flags.has('--help')
  }
}

function decode(value) {
  const bytes = Buffer.from(value || '')
  return bytes.toString(bytes.includes(0) ? 'utf16le' : 'utf8').replace(/^\uFEFF/,'').replace(/\r/g,'').trim()
}

function wslInfo(list, name) {
  // Only the name and final version column are stable across display languages.
  const rows = list.split('\n').map(line => line.replace(/^\s*\*?\s*/,'').trim())
  const matches = rows.filter(line => line.split(/\s+/)[0].toLowerCase() === name.toLowerCase())
  if (matches.length > 1 || matches.some(line => !/\s2$/.test(line))) {
    throw Error(name+' 不是可确认的 WSL 2 实例。请运行 wsl.exe --list --verbose 核对，不要覆盖它。')
  }
  if (matches.some(line => /\s(?:Installing|Uninstalling|Converting|Exporting|Compacting)\s/i.test(line))) {
    throw Error(name+' 正在变更。请等待当前操作结束再试。')
  }
  return {exists:matches.length===1, hasWSL2:rows.some(line => /\s2$/.test(line))}
}

function windows() {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !process.env.SystemRoot ||
      Number(process.versions.node.split('.')[0]) < 18) throw Error('需要 x64 Windows 和 x64 Node.js 18 或更高版本。')
}
const system = name => path.join(process.env.SystemRoot,'System32',name)
const ps = () => system('WindowsPowerShell\\v1.0\\powershell.exe')
function capture(bin,args,options={}) {
  const r = cp.spawnSync(bin,args,{windowsHide:true,shell:false,timeout:25000,
    stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024,...options})
  return r.status === 0 && !r.error ? decode(r.stdout) : null
}
function child(file,args,message) {
  const r = cp.spawnSync(process.execPath,[file,...args],{cwd:root,windowsHide:true,shell:false,
    stdio:['ignore','inherit','inherit']})
  if (r.status !== 0 || r.error) throw Error(message)
}

function diskInfo({hasWSL2=true}={}) {
  // DriveInfo supports Node 18 builds which predate fs.statfsSync.
  const query = String.raw`
$ErrorActionPreference='Stop'
$drive=[IO.DriveInfo]::new([IO.Path]::GetPathRoot($env:HPC_CHECKOUT))
$virtual=$null
$compute=$null
try { $virtual=(Get-CimInstance Win32_ComputerSystem -ErrorAction Stop).HypervisorPresent } catch {}
try {
  $service=Get-Service -Name vmcompute -ErrorAction Stop
  $compute=$service.StartType -ne 'Disabled'
} catch {
  if ($_.FullyQualifiedErrorId -like 'NoServiceFoundForGivenName*') { $compute=$false }
}
@{ available=$drive.AvailableFreeSpace; format=$drive.DriveFormat; hypervisor=$virtual; compute=$compute } | ConvertTo-Json -Compress
`
  const result = capture(ps(),['-NoLogo','-NoProfile','-NonInteractive','-Command',query],
    {env:{...process.env,HPC_CHECKOUT:root}})
  let info
  try { info=JSON.parse(result) } catch {}
  if (!Number.isFinite(info?.available) && fs.statfsSync) {
    try {
      const disk = fs.statfsSync(root)
      info = {...info,available:disk.bavail*disk.bsize}
    } catch {}
  }
  if (!Number.isFinite(info?.available) || info.available < 0) throw Error('无法读取安装盘剩余空间。请解压到本地 NTFS 目录。')
  if (/^FAT/i.test(info.format)) throw Error('安装盘无法保存大型虚拟磁盘。请将项目解压至本地 NTFS 目录。')
  // An unavailable CIM query or a stopped, demand-started service is not a
  // negative result. Prefer WSL's own version table for hosts already using v2.
  if (!hasWSL2 && info.compute === false) throw Error('虚拟机平台服务 vmcompute 缺失或已禁用。'+required)
  if (!hasWSL2 && info.hypervisor === false) throw Error('未检测到运行中的虚拟机监控程序。请核对固件虚拟化与 Windows 虚拟机平台。'+required)
  return info.available
}

function hostGPU() {
  const candidates = [system('nvidia-smi.exe')]
  if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles,'NVIDIA Corporation','NVSMI','nvidia-smi.exe'))
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue
    const mib = capture(file,['-i','0','--query-gpu=memory.total','--format=csv,noheader,nounits'])
    if (/^\d+$/.test(mib)) return Number(mib)
  }
  return 0
}

function host(instance) {
  for (const f of ['curl.exe','tar.exe','wsl.exe']) {
    if (!fs.existsSync(system(f))) throw Error('缺少系统工具 '+f+'。'+(f==='wsl.exe'?required:'请检查 Windows 系统工具是否齐全。'))
  }
  for (const f of ['install.cjs','ai-install.cjs','platform/launch.cjs','setup/packages.sh','../index.html']) {
    if (!fs.existsSync(path.join(lab,f))) throw Error('发布包不完整，请完整解压。缺少 '+f)
  }
  if (!fs.existsSync(coursePath(instance))) throw Error('独立课程副本不完整。请重新执行 Install.cmd --isolated。')
  const status = capture(system('wsl.exe'),['--status'])
  // --verbose reports WSL_E_DEFAULT_DISTRO_NOT_FOUND on a fresh WSL install.
  // A successful, empty --quiet list is valid and needs no distro to be booted.
  const names = capture(system('wsl.exe'),['--list','--quiet'])
  if (names===null) throw Error('无法读取 WSL 发行版列表。'+required)
  const exists = names.split('\n').some(n=>n.trim().toLowerCase()===instance.distro.toLowerCase())
  try { instance.assertInstance({missing:!exists}) }
  catch (e) {
    if (/同名|--isolated/.test(e.message)) e.distroConflict=true
    throw e
  }
  const listing = names ? capture(system('wsl.exe'),['--list','--verbose']) : ''
  if (listing===null) throw Error('无法核对已注册发行版的 WSL 版本。请运行 wsl.exe --list --verbose 检查。')
  const info = wslInfo(listing,instance.distro)
  if (info.exists!==exists) throw Error('WSL 注册列表正在变化。请等待其他安装或转换结束后重试。')
  const {hasWSL2} = info
  if (!hasWSL2) {
    const version = capture(system('wsl.exe'),['--version'])
    if (!status && !version) throw Error('未能读取 WSL 状态或版本。'+required)
    if (!/(?:^|[\s:：])[4-9]\.\d+\.\d+/m.test((status||'')+'\n'+(version||''))) {
      console.log('  未读到明确的内核版本。可用 wsl.exe --version 核对，后续导入仍限定 WSL 2。')
    }
  }
  const dest = instance.instanceDir
  for (const folder of [path.dirname(dest),dest]) {
    const info = fs.lstatSync(folder,{throwIfNoEntry:false})
    if (info && (info.isSymbolicLink() || !info.isDirectory())) throw Error('实例目录含链接或被文件占用，已停止。')
  }
  if (!exists && fs.existsSync(dest) && fs.readdirSync(dest).length) throw Error('目标实例目录已含数据，请保留原目录并核对注册状态。')
  return {exists,free:diskInfo({hasWSL2}),gpu:hostGPU()}
}

// Do not start services to discover their state. Report flags only, never credentials.
const inspectScript = String.raw`
test "$WSL_DISTRO_NAME" = "$1" || exit 2
marker=0; ready=0; enabled=0; partial=0; busy=0; gpu=0
progress=/root/.hpc-campus-lab-installing
if test -e "$progress" || test -L "$progress"; then
  test -f "$progress" && test ! -L "$progress" && test "$(stat -c %u:%h "$progress")" = 0:1 ||
    { echo HPC_PROGRESS_INVALID; exit 0; }
  marker=1
  if test -s "$progress"; then
    printf 'check-pending\n' | cmp -s - "$progress" || { echo HPC_PROGRESS_INVALID; exit 0; }
    marker=2
  fi
fi
if test -x /usr/local/sbin/hpc-lab && test -s /etc/slurm/slurm.conf; then ready=1; fi
if test -f /etc/hpc-ai/enabled; then enabled=1; elif test -s /etc/hpc-ai/accounts.ready; then partial=1; fi
if test -c /dev/dxg && grep -q '^NodeName=c01 .*Gres=gpu:1' /etc/slurm/slurm.conf 2>/dev/null; then
  gpu=$(/usr/lib/wsl/lib/nvidia-smi -i 0 --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | tr -d '[:space:]')
  [[ "$gpu" =~ ^[0-9]+$ ]] || gpu=0
fi
pid=$(cat /run/hpc-lab/keeper 2>/dev/null || true)
if [[ "$pid" =~ ^[1-9][0-9]*$ && -e /proc/$pid/ns/net ]]; then
  if test "$marker" = 1; then busy=1; fi
  if grep -azFxq '_inside' /proc/$pid/cmdline && grep -azFxq '/usr/local/sbin/hpc-lab' /proc/$pid/cmdline; then
    jobs=$(nsenter -t "$pid" -n -m -u -- squeue -ah) || busy=1
    if test -n "$jobs"; then busy=1; fi
  else busy=1; fi
fi
if command -v pgrep >/dev/null && id trainee >/dev/null 2>&1; then
  if pgrep -x -u trainee bash >/dev/null; then busy=1; else test "$?" = 1 || busy=1; fi
fi
if test "$marker" = 1; then
  for cmd in /proc/[0-9]*/cmdline; do
    if grep -azEq '^/root/hpc-setup/(packages|provision)\.sh$' "$cmd" 2>/dev/null; then busy=1; break; fi
  done
fi
printf 'HPC_STATE %s %s %s %s %s %s\n' "$marker" "$ready" "$enabled" "$partial" "$busy" "$gpu"
`

function inspect(instance) {
  const text = capture(instance.checkedWSL(),['-d',instance.distro,'-u','root','--cd','/','--exec',
    '/bin/bash','-ec',inspectScript,'one-click',instance.distro],{timeout:90000})
  if (text==='HPC_PROGRESS_INVALID') throw Error('安装进度标记异常，已停止。请保留现场，不要编辑标记。')
  const line = text?.match(/^HPC_STATE ([012]) ([01]) ([01]) ([01]) ([01]) (\d+)$/m)
  if (!line) throw Error('无法确认本实例的安装状态，已停止。请核对 wsl.exe --list --verbose 和 docs/one-click.md。')
  const [marker,ready,enabled,partial,busy,gpu] = line.slice(1).map(Number)
  return {marker,ready,enabled,partial,busy,gpu}
}

// "enabled" only requests that the supervisor start. It does not guarantee
// WebUI enrolment or a fresh sensor sample. Never submit a job for this probe.
const readyScript = String.raw`
set -eu
test "$WSL_DISTRO_NAME" = "$1"
test -f /etc/hpc-ai/enabled
timeout 90 /usr/local/sbin/hpc-lab start >/dev/null
deadline=$((SECONDS+240))
reason=accounts
while (( SECONDS < deadline )); do
  reason=accounts
  if test -f /etc/hpc-ai/accounts.ready && test "$(cat /etc/hpc-ai/accounts.ready)" = OK; then
    reason=services
    if status=$(printf '%s\n' 'lab-gpu status' | timeout 8 /usr/local/sbin/hpc-lab run 2>/dev/null) &&
       printf '%s\n' "$status" | grep -Fxq 'PASS gpu-status'; then
      printf 'HPC_AI_READY\n'
      exit 0
    fi
  fi
  sleep 3
done
printf 'HPC_AI_PENDING %s\n' "$reason"
`
const aiHelp = '请查看 Logs.cmd 和实验内的 /var/log/hpc-ai/service.log、/var/log/hpc-ai/webui.log。保留现有账号和标记。可运行 Install.cmd --base 进入基础课程。'
function waitForAI(instance) {
  const result = capture(instance.checkedWSL(),['-d',instance.distro,'-u','root','--cd','/','--exec',
    '/bin/bash','-ec',readyScript,'one-click',instance.distro],{timeout:360000})
  if (result==='HPC_AI_READY') return
  const reason = result==='HPC_AI_PENDING accounts' ? 'Open WebUI 账号初始化尚未完成。' :
    result==='HPC_AI_PENDING services' ? 'GPU 读数或 AI 服务未通过就绪检查。' : '无法确认 AI 服务启动状态。'
  throw Error(reason+aiHelp)
}

function downloads(groups) {
  const items = groups.flatMap(deps.artifacts).filter(item=>!fs.existsSync(item.file))
  const bytes = items.reduce((n,item)=>n+(item.size||64000000),0)
  const urls = new Map()
  for (const item of items) urls.set(new URL(item.url).hostname,item.url)
  if (groups.includes('monitor')) {
    urls.set('archive.ubuntu.com','https://archive.ubuntu.com/ubuntu/dists/noble/InRelease')
    urls.set('security.ubuntu.com','https://security.ubuntu.com/ubuntu/dists/noble-security/InRelease')
  }
  if (groups.includes('ai')) {
    urls.set('pypi.org','https://pypi.org/pypi/open-webui/0.14.3/json')
    // The PyPI CDN root rejects probes. Ask for the pinned wheel used by web-install.sh.
    urls.set('files.pythonhosted.org','https://files.pythonhosted.org/packages/82/2e/71128f4d8235d7d82560f0c9ab305f26880a2122e4402f464dff7aae14f1/uv-0.14.0-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl')
    urls.set('download.pytorch.org','https://download.pytorch.org/whl/cpu/')
  }
  return {bytes,urls}
}

// The Windows cache and the expanded Linux files coexist on disk. Do not
// charge the expansion floor again when resuming or reusing an existing VHDX.
function checkSpace(groups,free,bytes,fresh,log=console.log) {
  if (free <= bytes) throw Error('安装盘连下载缓存都放不下。请先清理其他文件，再运行安装器。')
  const base = groups.includes('monitor'), ai = groups.includes('ai')
  const reserve = (base?2:0) + (ai?4:0)
  const recommended = (base?8:0) + (ai?24:0)
  if (free < recommended*GiB) {
    log('  安装盘余量偏低。此路线建议预留约 '+recommended+' GiB，已缓存归档仍需在虚拟磁盘中解包。')
  }
  if (fresh && free-bytes < reserve*GiB) {
    throw Error('首次安装在下载后预计不足 '+reserve+' GiB，放不下展开的组件。请释放空间再试。'+
      (ai?'可以先用 Install.cmd --base 安装基础课程。':''))
  }
}

async function network(groups,free,fresh=false) {
  const {bytes,urls} = downloads(groups)
  console.log('  预计未缓存归档约 '+(bytes/GiB).toFixed(2)+' GiB，另需系统包或 Python 依赖。')
  checkSpace(groups,free,bytes,fresh)
  const results = await Promise.all([...urls].map(([host,url])=>new Promise(resolve=>{
    cp.execFile(system('curl.exe'),['-q','--silent','--head','--location','--max-redirs','8','--proto','=https',
      '--proto-redir','=https','--connect-timeout','5','--max-time','12','--output','NUL','--write-out','%{http_code}','--url',url],
      {timeout:15000,windowsHide:true,shell:false},(err,status)=>{
        const state = err ? '失败' : /^[23]\d\d$/.test(status) ? '可达' : '需复核'
        console.log('  '+host+'  '+state)
        resolve(state)
      })
  })))
  if (results.length && results.every(x=>x==='失败')) throw Error('未能连接下载源。请核对网络或代理后重试。')
  if (results.some(x=>x!=='可达')) console.log('  部分站点未确认，可能不支持 HEAD。实际安装仍须下载并校验内容。')
}

function openPage(target) {
  const status = capture(ps(),['-NoLogo','-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:HPC_LANDING"],
    {env:{...process.env,HPC_LANDING:target}})
  if (status===null) console.log('浏览器未自动打开，请手动访问 '+target)
}

function nativeSteps(instance) {
  // The outer installer already owns the checkout lock. Load each module
  // after profile selection, without entering its separate command-line lock.
  async function stage(name,args,message) {
    try { await require(path.join(lab,name)).run(args) }
    catch (e) { throw Error(e.message+'\n'+message) }
  }
  return {
    host:()=>host(instance), inspect:()=>inspect(instance), disk:diskInfo, network,
    base:resume=>stage('install.cjs',resume?['--resume']:[],
      '基础阶段未完成。请保留本目录，解决上方报错后重新运行 Install.cmd。'),
    verify:()=>stage('install.cjs',['--verify-pending'],
      '基础环境验收未通过。请检查 Logs.cmd，待实验空闲后重新运行 Install.cmd --resume --base。'),
    gpu:()=>stage('ai-install.cjs',[],
      'AI 阶段未完成。请核对上方报错和 docs/one-click.md。'+aiHelp),
    waitAI:()=>waitForAI(instance),
    portal:()=>child(path.join(lab,'platform','launch.cjs'),['--start'],
      '管理入口未就绪。请检查本机端口和「科研集群学习站」下的 Logs.cmd。'),
    open:target=>{
      // Recheck after long downloads and before handing the URL to the browser.
      instance.assertInstance()
      openPage(target)
    },
    log:line=>console.log(line)
  }
}

const occupied = '仍有作业、实验终端或服务正在运行，或未能确认它们已退出。请待作业结束，退出 Shell.cmd 后再试。'
const baseGroups = resume => resume ? ['monitor'] : ['base','monitor']
function gpuCandidate(mode,memory,free) {
  return mode==='gpu' || (mode==='auto' && memory>=gpuMin && free>=24*GiB)
}

async function workflow(options,instance,step) {
  const log = step.log
  log('[1/4] 检查安装条件与实例归属')
  const machine = step.host()
  const name = instance.distro
  log('  '+name+'  '+(machine.exists?'已确认属于本目录':'准备新建')+'  ·  安装盘可用 '+(machine.free/GiB).toFixed(1)+' GiB')
  log('  GPU 0  '+(machine.gpu?machine.gpu+' MiB':'未检测到 Windows NVIDIA 读数'))
  if (options.resume && !machine.exists) throw Error('当前目录没有可续装的实例，请去掉 --resume 执行首次安装。')
  if (options.check) {
    const groups = baseGroups(options.resume)
    if (gpuCandidate(options.mode,machine.gpu,machine.free)) groups.push('ai')
    log('[预检] 按预期安装路线检查下载源，未进入发行版。')
    if (options.mode==='gpu' && !machine.gpu) log('  Windows 未报告 NVIDIA GPU 0。请检查驱动，或先选择 --base。')
    await step.network(groups,machine.free,!machine.exists)
    log('主机预检完成。实际安装时还会核对实例内的组件和 GPU。')
    return
  }
  log('[2/4] 识别基础环境与安装进度')
  let state = machine.exists ? step.inspect() : null
  const resume = state?.marker===1
  const pending = state?.marker===2
  if (options.resume && !resume && !pending) throw Error('未找到首次安装中断标记，已停止续装。已装好的环境请直接运行 Install.cmd。')
  if (pending && !state.ready) throw Error('存在待验收标记，但基础组件不完整。请保留现场并查看 Logs.cmd，不要重新导入。')
  if (state && !state.ready && !resume) throw Error('实例缺少基础组件和中断标记，未接管。请保留现场并查看 docs/one-click.md。')
  if ((resume || pending) && (state.busy || state.enabled || state.partial)) throw Error(occupied)
  const fresh = !state || resume
  if (pending) {
    if (options.mode==='gpu') throw Error('基础环境仍待验收。请先运行 Install.cmd --resume --base，通过后再运行 Install.cmd --gpu。')
    log('  基础组件已经安装。本次仅重试服务验收和双节点短作业，不重装或停止实例。')
    await step.verify()
    state=step.inspect()
    if (!state.ready || state.marker || state.enabled || state.partial) throw Error('基础验收后的状态未能确认。请保留现场并查看 Logs.cmd。')
  } else if (fresh) {
    log(resume ? '  将继续本目录中断的基础安装。' : '  将在本目录新建专用 WSL 2 实例。')
    await step.network(baseGroups(resume),machine.free,!resume)
    if (resume) {
      const again = step.inspect()
      if (again.marker!==1 || again.busy || again.enabled || again.partial) throw Error('续装条件已经变化，已停止。请重新运行 Install.cmd。')
    }
    await step.base(resume)
    state = step.inspect()
    if (!state.ready || state.marker) throw Error('基础安装状态尚未确认，请检查上方安装记录。')
  } else log('  已有基础环境，跳过重装。')
  log('[3/4] 核对 GPU 与本地推理组件')
  const unavailable = 'WSL 未同时确认 NVIDIA GPU 0 和 c01 的 GPU 登记。请按 docs/one-click.md 检查驱动，或用 Install.cmd --base 进入基础版。'
  if (state.enabled && !state.gpu && options.mode==='gpu') throw Error(unavailable)
  if (state.enabled && !state.gpu && options.mode==='auto') log('  已保留现有 AI 组件，本次只打开基础课程。'+unavailable)
  if (!state.enabled && options.mode!=='base') {
    const free = fresh ? step.disk() : machine.free
    const requested = options.mode==='gpu'
    const automatic = fresh && gpuCandidate(options.mode,state.gpu,free)
    if (state.partial) {
      if (requested) throw Error('已有 AI 账号初始化记录，拒绝覆盖。请按 docs/one-click.md 核对。')
      log('  AI 组件有未完成的初始化记录，保留现状。')
    } else if (automatic && state.busy) {
      log('  检测到活动作业或终端，暂不升级。待实验空闲后可运行 Install.cmd --gpu。')
    } else if (requested || automatic) {
      if (!state.gpu) throw Error(unavailable)
      if (state.busy) throw Error(occupied)
      log('  WSL GPU 0 显存 '+state.gpu+' MiB，准备安装 AI 组件。安装期间请勿提交作业。')
      // Automatic setup can still deliver the working base when the optional
      // sources are unreachable. Never hide an error after AI installation starts.
      let proceed = true
      try { await step.network(['ai'],free,!machine.exists) }
      catch (e) {
        if (requested) throw e
        proceed = false
        log('  AI 下载预检未通过。'+e.message+' 本次进入基础版，排除故障后可运行 Install.cmd --gpu。')
      }
      if (proceed) {
        await step.gpu()
        state = step.inspect()
        if (!state.enabled || !state.gpu) throw Error('未能确认 AI 启用标记和 GPU 状态。'+aiHelp)
      }
    } else if (!fresh) log('  已装基础版。如需升级，请退出实验终端后运行 Install.cmd --gpu。')
    else log('  自动保留基础版。WSL GPU 0 读数 '+state.gpu+' MiB，可用空间 '+(free/GiB).toFixed(1)+
      ' GiB。自动选用 AI 需显存至少 6144 MiB，且此时可用空间至少 24 GiB。')
  }
  const full = state.enabled && state.gpu && options.mode!=='base'
  log('[4/4] 准备学习入口')
  const course = coursePath(instance)
  let page = course
  if (full) {
    log('  正在启动实验服务，随后最多等待约 4 分钟核对 WebUI 账号、GPU 读数与 AI 服务。')
    step.waitAI()
    step.portal()
    page = 'http://127.0.0.1:'+instance.portalPort+'/'
    log('完整环境就绪  '+page+'  ·  Open WebUI 端口 '+instance.webUIPort)
    log('  在「科研集群学习站」双击「管理平台账号.cmd」查看本机平台账号与随机初始口令。首次登录请改密。')
    log('  Open WebUI 使用独立的账号。双击 AI-Accounts.cmd 查看，切勿分享口令。')
  } else log('基础环境已就绪。双击「科研集群学习站」中的 Shell.cmd 进入实验终端。')
  log('  学习站  '+path.relative(root,course)+'  ·  监控  Grafana.cmd（端口 '+instance.grafanaPort+'）')
  if (options.open) step.open(page)
}

// Lock the checkout, not a profile that --isolated may be about to change.
// The OS releases this Windows pipe when the process exits. No lock file or TCP.
function installationPipe() {
  let resolved
  try { resolved = fs.realpathSync.native(root) }
  catch { throw Error('无法确认安装目录的真实路径。请先完整解压到本地可写目录。') }
  const canonical = path.win32.normalize(resolved.replaceAll('/','\\')
    .replace(/^\\\\\?\\UNC\\/i,'\\\\').replace(/^(?:\\\\\?\\|\\\?\?\\)/,''))
    .replace(/\\+$/,'').toLowerCase()
  const id = createHash('sha256').update(canonical,'utf8').digest('hex')
  return '\\\\.\\pipe\\hpc-campus-install-'+id
}

async function exclusive(task) {
  const pipe = installationPipe()
  const lock = net.createServer({pauseOnConnect:true},socket=>socket.destroy())
  try {
    await new Promise((resolve,reject)=>{
      lock.once('error',reject)
      lock.listen({path:pipe,exclusive:true},resolve)
    })
  } catch (e) {
    if (e.code==='EADDRINUSE') {
      throw Error('本目录已有一个安装流程正在运行。请保留先打开的窗口，等它完成后再试。')
    }
    throw Error('无法取得本目录的安装锁。请检查其他安装窗口及系统的本地命名管道权限。')
  }
  try { return await task() }
  finally { await new Promise(resolve=>lock.close(resolve)) }
}

async function main(argv,session={}) {
  const opts=parse(argv)
  if (opts.help) {
    console.log(usage+'\n--auto 自动选择　--base 基础实训　--gpu 完整平台　--resume 中断续装\n--isolated 独立实例　--no-open 不打开浏览器　--dry-run 离线下载计划　--check 主机预检')
    return
  }
  if (opts.plan) {
    console.log('离线归档计划，不注册发行版、不切换配置、不下载。自动模式列出两种路线所需的归档。')
    deps.prepareSync({dryRun:true,withAI:opts.mode!=='base'})
    return
  }
  windows()
  if (opts.isolated && opts.check) throw Error('--check 只读，不能同时切换 --isolated。请去掉其一。')
  const run = () => {
    if (opts.isolated) {
      child(path.join(__dirname,'instance.cjs'),['--select-isolated'],'无法切换到独立实例。请查看上方提示，保留已有数据。')
    }
    // This must be the first import of the profile in this process.
    const instance = require('./instance.cjs')
    if (opts.isolated && !instance.isolated) throw Error('尚未确认独立实例配置，已停止。')
    session.isolated=instance.isolated
    return workflow(opts,instance,nativeSteps(instance))
  }
  if (opts.check) return run()
  return exclusive(run)
}

module.exports = {parse,decode,wslInfo,downloads,checkSpace,inspectScript,readyScript,gpuCandidate,workflow,exclusive,main}
if (require.main===module) {
  const args=process.argv.slice(2)
  const session={}
  main(args,session).catch(e=>{
    console.error('\n安装已停止。'+e.message)
    if (args.includes('--isolated') || session.isolated) {
      console.error('请先确认独立配置和课程副本已就绪，再从本目录的 HPC-Lab/课程/index.html 进入。请勿使用原实例入口。')
    } else if (session.isolated===false && !e.distroConflict) {
      console.error('如需离线阅读，请双击「科研集群学习站」中的 index.html。安装完成前请勿打开服务入口。')
    }
    console.error('排查说明见 docs/one-click.md。')
    process.exitCode=1
  })
}
