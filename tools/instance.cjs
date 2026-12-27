'use strict'
// WSL distribution names are per Windows user. Bind every launcher to this checkout.
const path = require('node:path')
const cp = require('node:child_process')
const fs = require('node:fs')
const instanceDir = path.resolve(__dirname, '../HPC-Lab/instance')
const state = path.dirname(instanceDir)
const marker = path.join(state, 'profile.json')
const isolatedName = 'HPC-Lab-ReleaseTest'
function checkLocal(file, folder) {
  const st = fs.lstatSync(file, {throwIfNoEntry: false})
  if (st && (st.isSymbolicLink() || !(folder ? st.isDirectory() : st.isFile()))) {
    throw Error('实验目录不能使用链接或重解析点。')
  }
  return Boolean(st)
}
function getProfile() {
  if (!checkLocal(state, true) || !checkLocal(marker, false)) return 'HPC-Lab'
  const profile = JSON.parse(fs.readFileSync(marker, 'utf8'))
  if (profile?.distro !== isolatedName || profile.version !== 1) throw Error('未知实例配置，已停止。')
  return isolatedName
}
const distro = getProfile()
const isolated = distro === isolatedName
const portalPort = isolated ? 28746 : 18746
const webUIPort = isolated ? 28744 : 18744
// Host-only cookies are shared across ports. Give each WebUI a distinct browser host.
const defaultWebUI = '127.0.0.1:18744'
const isolatedWebUI = 'localhost:28744'
const grafanaPort = isolated ? 28747 : 18747
const failure = '无法核对当前 Windows 用户的 WSL 注册信息，已停止。请检查 Windows PowerShell 和 WSL 2。'
const conflict = '拒绝操作同名 HPC-Lab 实例。请返回创建它的原目录。若只有默认实例，可在全新副本运行 Install.cmd --isolated。两个名称都已使用时，请换一个 Windows 用户。请勿注销已有发行版。'

// Read only the two relevant values. Explicit UTF-8 avoids losing characters in
// Chinese paths when the console and the local Windows code page differ.
const query = String.raw`
$ErrorActionPreference = 'Stop'
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Lxss', $false)
$rows = @()
if ($null -ne $key) {
  try {
    foreach ($id in $key.GetSubKeyNames()) {
      $entry = $key.OpenSubKey($id, $false)
      if ($null -eq $entry) { throw 'Registry changed' }
      try {
        $name = $entry.GetValue('DistributionName')
        if ($name -ieq 'HPC-Lab' -or $name -ieq 'HPC-Lab-ReleaseTest') {
          $rows += @{ DistributionName = $name; BasePath = $entry.GetValue('BasePath') }
        }
      } finally { $entry.Dispose() }
    }
  } finally { $key.Dispose() }
}
$bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $rows -Compress))
[Console]::OpenStandardOutput().Write($bytes, 0, $bytes.Length)
`

function system(name) {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !process.env.SystemRoot) {
    throw Error('需要 x64 Windows、WSL 2 和 x64 Node.js。')
  }
  return path.win32.join(process.env.SystemRoot, 'System32', name)
}

function readInstances() {
  const result = cp.spawnSync(system('WindowsPowerShell\\v1.0\\powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', query], {
      windowsHide: true, shell: false, encoding: 'utf8', timeout: 15000, maxBuffer: 256 * 1024
    })
  if (result.error || result.status !== 0 || !result.stdout) throw Error(failure)
  try { return JSON.parse(result.stdout) } catch { throw Error(failure) }
}

function normalized(value) {
  if (typeof value !== 'string' || /[\u0000-\u001f\ufffd]/.test(value)) throw Error(failure)
  const local = value.replaceAll('/', '\\').replace(/^(?:\\\\\?\\|\\\?\?\\)/, '')
  // A local, absolute path is required. Never resolve relative paths against cwd.
  if (!/^[a-z]:\\/i.test(local) || local.slice(2).includes(':')) throw Error(failure)
  return path.win32.normalize(local).replace(/\\+$/, '').toLowerCase()
}

function verifyInstance(rows, expected, {missing = false} = {}, target=distro) {
  if (!Array.isArray(rows) || rows.some(r => typeof r?.DistributionName !== 'string')) throw Error(failure)
  const other = rows.filter(r => ['hpc-lab',isolatedName.toLowerCase()].includes(r.DistributionName.toLowerCase()) && r.DistributionName.toLowerCase() !== target.toLowerCase())
  if (other.some(r => normalized(r.BasePath) === normalized(expected))) throw Error(conflict)
  const found = rows.filter(r => r.DistributionName.toLowerCase() === target.toLowerCase())
  if (!found.length) {
    if (missing) return
    throw Error('未找到本仓库的 HPC-Lab 注册信息，已停止。请先运行 Install-Lab.cmd。')
  }
  if (missing || found.length !== 1 || normalized(found[0].BasePath) !== normalized(expected)) throw Error(conflict)
}

function assertInstance(options) {
  if (getProfile() !== distro) throw Error('实例配置已变化，请重新打开入口。')
  checkLocal(instanceDir, true)
  verifyInstance(readInstances(), instanceDir, options)
}

function checkedWSL() {
  assertInstance()
  return system('wsl.exe')
}

function selectIsolated() {
  const rows = readInstances()
  const copy = path.join(state, '课程')
  if (isolated && rows.some(x => x.DistributionName.toLowerCase() !== isolatedName.toLowerCase() &&
      normalized(x.BasePath) === normalized(instanceDir))) throw Error(conflict)
  if (!isolated) {
    if (checkLocal(instanceDir, true) || rows.some(x => normalized(x.BasePath) === normalized(instanceDir))) {
      throw Error('本目录已绑定实例，不可原地切换。请在另一份新解压的目录运行。')
    }
    if (checkLocal(copy,true) && fs.readdirSync(copy).length) throw Error('独立课程目录已含文件，请使用新解压的副本。')
    verifyInstance(rows, instanceDir, {missing:true}, isolatedName)
    if (!checkLocal(state, true)) fs.mkdirSync(state)
    fs.writeFileSync(marker, JSON.stringify({version:1, distro:isolatedName})+'\n', {flag:'wx'})
  } else if (rows.some(x=>x.DistributionName.toLowerCase()===isolatedName.toLowerCase())) {
    verifyInstance(rows,instanceDir,{},isolatedName)
  }
  // A separate copy of the offline course avoids links to the primary lab.
  // Keep tracked source pages unchanged. No caches or installed data are copied.
  const site = path.resolve(__dirname, '../科研集群学习站')
  for (const dest of [copy,path.join(copy,'assets'),path.join(copy,'实验环境'),path.join(copy,'实验环境/platform')]) {
    if (!checkLocal(dest,true)) fs.mkdirSync(dest)
  }
  for (const name of ['index.html','reading.html','assets/app.js','assets/catalog.js','assets/reading.js',
                      'assets/site.css','assets/lessons.js','实验环境/platform/guide.html']) {
    const dest = path.join(copy,name)
    if (checkLocal(dest,false) && fs.lstatSync(dest).nlink !== 1) throw Error('拒绝覆盖链接文件。')
    const text = fs.readFileSync(path.join(site,name),'utf8')
    fs.writeFileSync(dest, text.replaceAll('18746','28746').replaceAll(defaultWebUI,isolatedWebUI)
      .replaceAll('18744','28744')
      .replaceAll('18747','28747').replace('<title>', '<title>隔离环境 · '))
  }
  console.log('独立实例 '+isolatedName+'。请使用 HPC-Lab/课程/index.html 和本目录启动器。')
}

function invoke(action) {
  const args = ['-d',distro,'-u','root','--cd','/','--exec']
  if (action==='ai-accounts') {
    console.log('http://'+(isolated ? isolatedWebUI : defaultWebUI))
    args.push('python3','-I','-c',"import json; d=json.load(open('/etc/hpc-ai/accounts.json'));print('\\n'.join(n+'@hpc.lab    '+s for n,s in d.items() if n!='admin'))")
  } else if (['check','shell','status'].includes(action)) {
    args.push('/usr/local/sbin/hpc-lab',action)
  } else throw Error('未知操作')
  const r=cp.spawnSync(checkedWSL(),args,{stdio:'inherit',shell:false})
  if(r.status !== 0) throw Error('实验操作失败，请检查安装状态。')
}
module.exports = {assertInstance, checkedWSL, verifyInstance, instanceDir, distro, isolated,
  portalPort, webUIPort, grafanaPort, selectIsolated}
if (require.main === module) {
  try {
    const action=process.argv[2]
    if(action==='--select-isolated') selectIsolated()
    else if(action) invoke(action)
    else assertInstance()
  }
  catch (e) { console.error(e.message); process.exitCode = 1 }
}
