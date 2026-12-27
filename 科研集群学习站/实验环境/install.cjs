#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const {artifacts, prepareSync} = require('../../tools/prepare-deps.cjs')
const {distro, assertInstance, checkedWSL} = require('../../tools/instance.cjs')
const folder = path.resolve(__dirname, '../../HPC-Lab')
const dest = path.join(folder, 'instance')
const root = ['-d', distro, '-u', 'root', '--cd', '/', '--exec']
const system = name => path.join(process.env.SystemRoot, 'System32', name)
const marker = '/root/.hpc-campus-lab-installing'
// Earlier releases used touch, producing a zero-byte marker. The second phase
// must match byte for byte, including the newline. Never treat corruption as APT.
const readMarker = String.raw`
marker=${marker}
test -f ${marker} && test ! -L "$marker" && test "$(stat -c %u:%h "$marker")" = 0:1 ||
  { echo '缺少有效的首次安装标记，拒绝接管已有系统。' >&2; exit 1; }
if test -s "$marker"; then
  printf 'check-pending\n' | cmp -s - "$marker" ||
    { echo '安装进度标记异常，已停止。请保留现场，不要编辑标记。' >&2; exit 1; }
fi
`

function run(bin, args, opts = {}) {
  const r = cp.spawnSync(bin, args, {windowsHide: true, stdio: ['ignore','inherit','inherit'], ...opts})
  if (r.status !== 0) throw Error((r.error?.message || bin) + ' exit ' + r.status)
  return r
}
function send(script, capture = false) {
  return run(checkedWSL(), [...root, '/bin/bash', '-eu', '-s'], {
    stdio: ['pipe',capture ? 'pipe' : 'inherit','inherit'],
    input: Buffer.from('test "$WSL_DISTRO_NAME" = '+distro+'\n' + script.replaceAll('\r','') + '\n')
  })
}
// Disable Windows drives and interop in the new guest before installing packages.
// A retry may already have an interrupted system, but must never take over a live lab.
function prepareGuest() {
  send([
    readMarker,
    'test ! -s "$marker" && test ! -e /run/hpc-lab/keeper || exit 2',
    'for f in /proc/[0-9]*/comm; do',
    '  if read -r cmd 2>/dev/null <"$f"; then',
    '    case "$cmd" in apt|apt-get|dpkg) echo "正在安装软件包，请等待当前窗口完成。"; exit 3;; esac',
    '  fi',
    'done',
    'test ! -L /etc/wsl.conf',
    'umask 022',
    "cat > /etc/wsl.conf <<'WSL'",
    '[automount]', 'enabled=false', 'mountFsTab=false',
    '[interop]', 'enabled=false', 'appendWindowsPath=false', 'WSL'
  ].join('\n'))
  run(checkedWSL(), ['--terminate', distro])
  send(readMarker + 'test ! -s "$marker"\n' +
    'if grep -Eq "^[0-9]+ [0-9]+ [^ ]+ [^ ]+ /mnt/[a-z] " /proc/self/mountinfo; then ' +
    'echo "当前实例仍挂载 Windows 盘，已停止。请核对 /etc/wsl.conf。"; exit 4; fi')
}

// lab-check --run submits a short job across both nodes. Never stop services
// or re-provision on a retry. Hold the marker lock only in this shell.
function verifyPending() {
  const verify = String.raw`
set -euo pipefail
test "$WSL_DISTRO_NAME" = "$1"
shift
${readMarker}
test -s "$marker" && test -x "$1" && test -s /etc/slurm/slurm.conf ||
  { echo '缺少待验收标记或基础组件，停止自检。' >&2; exit 1; }
exec 8<"$marker"
flock -n 8 && test "$marker" -ef /proc/self/fd/8 ||
  { echo '已有验收进程或安装标记已变化。' >&2; exit 1; }
idle_shell() {
  if pgrep -x -u trainee bash >/dev/null; then
    echo '请先在所有 Shell.cmd 终端中输入 exit，再重试验收。' >&2; exit 1
  else
    test "$?" = 1 || { echo '无法核对实验终端状态。' >&2; exit 1; }
  fi
}
idle_shell
"$1" start 8>&-
pid=$(cat /run/hpc-lab/keeper)
[[ "$pid" =~ ^[1-9][0-9]*$ && -e /proc/$pid/ns/net ]] &&
  grep -azFxq '_inside' /proc/$pid/cmdline && grep -azFxq "$1" /proc/$pid/cmdline ||
  { echo '无法确认实验服务状态。' >&2; exit 1; }
jobs=$(timeout 12 nsenter -t "$pid" -n -m -u -- squeue -ah) ||
  { echo '无法读取队列，停止验收。' >&2; exit 1; }
test -z "$jobs" || { echo '请等现有作业结束后重试验收。' >&2; exit 1; }
idle_shell
echo '执行双节点短作业和基础服务自检。'
"$@" 8>&-
test "$marker" -ef /proc/self/fd/8
printf 'check-pending\n' | cmp -s - "$marker"
unlink "$marker"
`
  run(checkedWSL(), [...root, '/bin/bash','-ec',verify,'lab-health',distro,'/usr/local/sbin/hpc-lab','check'])
}
function setup() {
  send('install -d -m 700 /root/hpc-setup')
  const pack = run(system('tar.exe'), ['-cf','-','-C',path.join(__dirname,'setup'),'.'],
    {stdio: ['ignore','pipe','inherit'], maxBuffer: 16 * 1024 * 1024})
  run(checkedWSL(), [...root, '/bin/tar', '-xf','-','-C','/root/hpc-setup','--no-same-owner'],
    {stdio: ['pipe','inherit','inherit'], input: pack.stdout})
  send("cd /root/hpc-setup\nfind . -type f -exec sed -i 's/\\r$//' {} +")
}

function main(args) {
  const mode = args[0]
  if (args.length > 1 || (args.length && !['--provision','--resume','--verify-pending','--check','--dry-run'].includes(mode))) {
    throw Error('node install.cjs [--resume | --provision | --check | --dry-run]')
  }
  if (mode === '--check' || mode === '--dry-run') {
    return prepareSync({check: mode === '--check', dryRun: mode === '--dry-run'})
  }
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('需要 Windows x64、WSL 2 和 x64 Node.js')
  for (const file of ['packages.sh','provision.sh','monitor/install.sh','storage/install.sh','ai/install.sh']) {
    if (!fs.statSync(path.join(__dirname, 'setup', file), {throwIfNoEntry:false})?.isFile()) {
      throw Error('仓库文件不完整 setup/' + file)
    }
  }
  fs.accessSync(system('tar.exe'))
  const list = run(system('wsl.exe'), ['--list','--quiet'], {stdio:['ignore','pipe','inherit']}).stdout
  const names = list.toString(list.includes(0) ? 'utf16le' : 'utf8').replace(/^\uFEFF/,'')
    .split(/\r?\n/).map(s => s.trim().toLowerCase())
  const exists = names.includes(distro.toLowerCase())
  if (mode && !exists) throw Error('未找到 HPC-Lab，请先执行常规安装')
  assertInstance({missing: !exists})
  if (exists && !mode) {
    console.log(distro+' 已存在，保留现有数据。使用 Check.cmd 检查，首次安装中断时查看 docs/dependencies.md。')
    return
  }
  if (mode === '--provision') {
    send('test ! -e '+marker+' && test ! -L '+marker+' || { echo "首次安装尚未验收，请先运行 Install.cmd --resume --base。"; exit 1; }\n' +
      'test -x /usr/local/sbin/hpc-lab && test -f /etc/slurm/slurm.conf || exit 1')
    setup()
    send('bash /root/hpc-setup/provision.sh')
    return
  }
  if (mode === '--verify-pending') return verifyPending()
  if (mode === '--resume') {
    const state = send(readMarker + 'if test -s "$marker"; then echo HPC_CHECK_PENDING; fi', true)
    if (state.stdout.toString('utf8').trim()==='HPC_CHECK_PENDING') return verifyPending()
  } else {
    const state = fs.lstatSync(dest, {throwIfNoEntry:false})
    if (state && (!state.isDirectory() || state.isSymbolicLink() || fs.readdirSync(dest).length)) {
      throw Error('实例目录已占用，停止安装')
    }
    // Verify the root filesystem before importing. APT failures can now be
    // diagnosed before spending bandwidth on large monitoring packages.
    prepareSync({only:'base'})
    // A second copy may have registered the name while dependencies downloaded.
    assertInstance({missing: true})
    run(system('wsl.exe'), ['--import', distro, dest, artifacts('base')[0].file, '--version', '2'])
    send('umask 077; test ! -e ' + marker + ' && test ! -L ' + marker + ' || exit 1; touch ' + marker)
  }
  prepareGuest()
  setup()
  send('bash /root/hpc-setup/packages.sh')
  prepareSync({only:'monitor'})
  require('./monitor-install.cjs')(false, true)
  send(readMarker + String.raw`
test ! -s "$marker"
bash /root/hpc-setup/provision.sh
tmp=$(mktemp "$marker.XXXXXXXX")
printf 'check-pending\n' > "$tmp"
mv -T "$tmp" "$marker"
`)
  run(checkedWSL(), ['--terminate', distro])
  verifyPending()
}
module.exports = {stageSetup:setup, run:main}
if (require.main === module) {
  const args = process.argv.slice(2)
  const fail = e => { console.error(e.message); process.exitCode=1 }
  try {
    if (args.length===1 && ['--check','--dry-run'].includes(args[0])) main(args)
    else require('../../tools/install-lock.cjs')(()=>main(args)).catch(fail)
  } catch (e) { fail(e) }
}
