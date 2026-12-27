#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const {artifacts, prepareSync} = require('../../tools/prepare-deps.cjs')
const {assertInstance, checkedWSL} = require('../../tools/instance.cjs')
const distro = 'HPC-Lab'
const folder = path.resolve(__dirname, '../../HPC-Lab')
const dest = path.join(folder, 'instance')
const root = ['-d', distro, '-u', 'root', '--cd', '/', '--exec']
const system = name => path.join(process.env.SystemRoot, 'System32', name)

function run(bin, args, opts = {}) {
  const r = cp.spawnSync(bin, args, {windowsHide: true, stdio: ['ignore','inherit','inherit'], ...opts})
  if (r.status !== 0) throw Error((r.error?.message || bin) + ' exit ' + r.status)
  return r
}
function send(script) {
  run(checkedWSL(), [...root, '/bin/bash', '-eu', '-s'], {
    stdio: ['pipe','inherit','inherit'],
    input: Buffer.from('test "$WSL_DISTRO_NAME" = HPC-Lab\n' + script.replaceAll('\r','') + '\n')
  })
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
  if (args.length > 1 || (args.length && !['--provision','--resume','--check','--dry-run'].includes(mode))) {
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
    console.log('HPC-Lab 已存在，保留现有数据。使用 Check.cmd 检查，首次安装中断时查看 docs/dependencies.md。')
    return
  }
  if (mode === '--provision') {
    send('test -x /usr/local/sbin/hpc-lab && test -f /etc/slurm/slurm.conf || exit 1')
    setup()
    send('bash /root/hpc-setup/provision.sh')
    return
  }
  const marker = '/root/.hpc-campus-lab-installing'
  if (mode === '--resume') {
    send('test -f ' + marker + ' || { echo "缺少首次安装标记，拒绝接管已有系统。"; exit 1; }')
    prepareSync({only:'monitor'})
  } else {
    const state = fs.lstatSync(dest, {throwIfNoEntry:false})
    if (state && (!state.isDirectory() || state.isSymbolicLink() || fs.readdirSync(dest).length)) {
      throw Error('实例目录已占用，停止安装')
    }
    // Complete all large downloads before registering a WSL instance.
    prepareSync()
    // A second copy may have registered the name while dependencies downloaded.
    assertInstance({missing: true})
    run(system('wsl.exe'), ['--import', distro, dest, artifacts('base')[0].file, '--version', '2'])
    send('umask 077; touch ' + marker)
  }
  setup()
  send('bash /root/hpc-setup/packages.sh')
  require('./monitor-install.cjs')(false, true)
  send('bash /root/hpc-setup/provision.sh\nunlink ' + marker)
  run(checkedWSL(), ['--terminate', distro])
  run(checkedWSL(), [...root, '/usr/local/sbin/hpc-lab','check'])
}
if (require.main === module) {
  try { main(process.argv.slice(2)) }
  catch (e) { console.error(e.message); process.exitCode=1 }
}
