'use strict'
// WSL distribution names are per Windows user. Bind every launcher to this checkout.
const path = require('node:path')
const cp = require('node:child_process')
const instanceDir = path.resolve(__dirname, '../HPC-Lab/instance')
const failure = '无法核对当前 Windows 用户的 WSL 注册信息，已停止。请检查 Windows PowerShell 和 WSL 2。'
const conflict = '拒绝操作同名 HPC-Lab。请返回创建该实例的原仓库，或换一个 Windows 用户安装本副本。请勿注销已有发行版。'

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
        if ($name -ieq 'HPC-Lab') {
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

function verifyInstance(rows, expected, {missing = false} = {}) {
  if (!Array.isArray(rows) || rows.some(r => typeof r?.DistributionName !== 'string')) throw Error(failure)
  const found = rows.filter(r => r.DistributionName.toLowerCase() === 'hpc-lab')
  if (!found.length) {
    if (missing) return
    throw Error('未找到本仓库的 HPC-Lab 注册信息，已停止。请先运行 Install-Lab.cmd。')
  }
  if (missing || found.length !== 1 || normalized(found[0].BasePath) !== normalized(expected)) throw Error(conflict)
}

function assertInstance(options) {
  verifyInstance(readInstances(), instanceDir, options)
}

function checkedWSL() {
  assertInstance()
  return system('wsl.exe')
}

module.exports = {assertInstance, checkedWSL, verifyInstance}
if (require.main === module) {
  try { assertInstance() }
  catch (e) { console.error(e.message); process.exitCode = 1 }
}
