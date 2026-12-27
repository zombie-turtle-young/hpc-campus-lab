#!/usr/bin/env node
'use strict'
// Only source-pinned upstream artifacts are accepted. The Windows cache is disposable.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const cp = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const LAB = '科研集群学习站/实验环境'
const MON = LAB + '/monitor-packages'
const AI = 'HPC-Lab/ai-cache'
const REGISTRY = 'https://registry.ollama.ai/v2/library/qwen2.5'
const layers = [
  ['161ddde4c9cd07c9f1ccb4e0167c434bce72caeb3fc1844262fa66bc877b0426', 487],
  ['5ee4f07cdb9beadbbb293e85803c569b01bd37ed059d2715faa7bb405f31caa6', 1929903008],
  ['66b9ea09bd5b7099cbb4fc820f31b575c0366fa439b08245566692c6784e281e', 68],
  ['eb4402837c7829a690fa845de4d7f3fd842c2adee476d5341da8a46ea9255175', 1482],
  ['b5c0e5cf74cf51af1ecbc4af597cfcd13fd9925611838884a681070838a14a50', 7387]
]
const pinned = {
  base: [
    ['HPC-Lab/ubuntu-base.tar.gz',
      'https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.4-base-amd64.tar.gz',
      'c1e67ef7b17a6300e136118bd1dc04725009cb376c1aad10abcf8cd453628d58']
  ],
  monitor: [
    [MON + '/prometheus.tar.gz',
      'https://github.com/prometheus/prometheus/releases/download/v3.13.7/prometheus-3.13.7.linux-amd64.tar.gz',
      '69b8fa6c5edd912da5f5ad1d8a89520c325cd859a0838b30bf98621e593dac89', 104290723],
    [MON + '/alertmanager.tar.gz',
      'https://github.com/prometheus/alertmanager/releases/download/v0.35.1/alertmanager-0.35.1.linux-amd64.tar.gz',
      '626bb9ae4486e14044705a6d6a0394f2ad8e3bf40df918f18f15b3d3775aa069', 42637642],
    [MON + '/grafana-13.4.1.tar.gz',
      'https://dl.grafana.com/grafana/release/13.4.1/grafana_13.4.1_50820429376_linux_amd64.tar.gz',
      'b5b19a018c5cd20bb94b6fdbe248a1572a04a51b060e9cf4ee16275ccc8f32ba', 495839722]
  ],
  ai: [
    [AI + '/ollama-linux-amd64.tar.zst',
      'https://github.com/ollama/ollama/releases/download/v0.40.26/ollama-linux-amd64.tar.zst',
      'af4d3fd9162092b20626fcf1c28903d45fffe4b32a58a10343121467122a802d', 1757318934],
    [AI + '/qwen.json', REGISTRY + '/manifests/3b',
      '357c53fb659c5076de1d65ccb0b397446227b71a42be9d1603d46168015c9e4b', 857],
    ...layers.map(([digest, size]) => [AI + '/sha256-' + digest, REGISTRY + '/blobs/sha256:' + digest, digest, size])
  ]
}

function artifacts(group) {
  if (!Object.hasOwn(pinned, group)) throw Error('未知组件 ' + group)
  return pinned[group].map(([name, url, sha256, size]) => ({
    name, url, sha256, size, file: path.join(ROOT, name)
  }))
}

function sha256(file) {
  const digest = crypto.createHash('sha256')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    if (!fs.fstatSync(fd).isFile()) throw Error('只能校验普通文件')
    const buffer = Buffer.allocUnsafe(1024 * 1024)
    for (;;) {
      const n = fs.readSync(fd, buffer, 0, buffer.length, null)
      if (!n) break
      digest.update(buffer.subarray(0, n))
    }
    return digest.digest('hex')
  } finally { fs.closeSync(fd) }
}

// Refuse symlinks/junctions, including a pre-existing link in an ancestor of a cache file.
function localState(item, createDirs) {
  let cursor = ROOT
  for (const part of path.relative(ROOT, path.dirname(item.file)).split(path.sep)) {
    if (!part || part === '..') throw Error('缓存路径越界')
    cursor = path.join(cursor, part)
    const st = fs.lstatSync(cursor, {throwIfNoEntry: false})
    if (st && (!st.isDirectory() || st.isSymbolicLink())) throw Error('拒绝链接或非法缓存目录 ' + cursor)
    if (!st && !createDirs) return 'missing'
    if (!st) fs.mkdirSync(cursor)
  }
  const st = fs.lstatSync(item.file, {throwIfNoEntry: false})
  if (!st) return 'missing'
  if (!st.isFile() || st.isSymbolicLink()) throw Error('拒绝链接或非常规文件 ' + item.name)
  if (item.size && st.size !== item.size) return 'invalid'
  return sha256(item.file) === item.sha256 ? 'ok' : 'invalid'
}

function acquire(item) {
  const dir = fs.mkdtempSync(path.join(path.dirname(item.file), '.hpc-download-'))
  const partial = path.join(dir, 'payload')
  try {
    if (item.content !== undefined) {
      fs.writeFileSync(partial, item.content, {flag: 'wx'})
    } else {
      const curl = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'curl.exe') : 'curl'
      const args = ['-q', '--fail', '--location', '--max-redirs', '8', '--proto', '=https', '--proto-redir', '=https',
        '--show-error', '--retry', '3', '--connect-timeout', '30', '--max-time', '3600',
        '--speed-limit', '2048', '--speed-time', '100', '--max-filesize', String(item.size || 64000000),
        '--output', partial, '--url', item.url]
      const r = cp.spawnSync(curl, args, {stdio: 'inherit', windowsHide: true, shell: false})
      if (r.status !== 0) throw Error('下载失败 ' + item.name + ' ' + (r.error?.message || 'curl ' + r.status))
    }
    if ((item.size && fs.statSync(partial).size !== item.size) || sha256(partial) !== item.sha256) {
      throw Error('上游内容与固定版本不符，已停止 ' + item.name)
    }
    // Prefer an atomic hard link. Restricted filesystems can still use an exclusive copy.
    try { fs.linkSync(partial, item.file) }
    catch (err) {
      if (['EPERM','ENOTSUP','ENOSYS','EXDEV','EACCES'].includes(err.code)) {
        try { fs.copyFileSync(partial, item.file, fs.constants.COPYFILE_EXCL) }
        catch (copyErr) { if (copyErr.code !== 'EEXIST') throw copyErr }
      } else if (err.code !== 'EEXIST') throw err
      if (localState(item, false) !== 'ok') throw Error('写入缓存后校验失败 ' + item.name)
    }
  } finally {
    if (fs.existsSync(partial)) fs.unlinkSync(partial)
    fs.rmdirSync(dir)
  }
}

function prepareSync({only, withAI = false, check = false, dryRun = false} = {}) {
  if ((only && withAI) || (check && dryRun)) throw Error('参数互斥，请查看 --help')
  const groups = only ? [only] : (withAI ? ['base', 'monitor', 'ai'] : ['base', 'monitor'])
  const selections = groups.flatMap(artifacts)
  if (groups.includes('monitor')) {
    const text = artifacts('monitor').map(a => a.sha256 + '  ' + path.basename(a.file) + '\n').join('')
    selections.push({name: MON + '/sha256.txt', file: path.join(ROOT, MON, 'sha256.txt'), content: text,
      sha256: crypto.createHash('sha256').update(text).digest('hex')})
  }
  const bad = []
  const missing = []
  // Preflight the entire selection before downloading. An invalid cached layer
  // must stop a multi-gigabyte fetch even when earlier files are absent.
  for (const item of selections) {
    const state = localState(item, false)
    if (dryRun) {
      console.log('[计划 ' + state + '] ' + item.name + '\n  ' + (item.url || '本地生成监控清单') + '\n  SHA-256 ' + item.sha256)
      continue
    }
    if (state === 'invalid' || (check && state === 'missing')) {
      bad.push(item.name)
      console.error('[' + state + '] ' + item.name)
      continue
    }
    if (state === 'missing') missing.push(item)
    else console.log('[已校验] ' + item.name)
  }
  if (bad.length) throw Error(bad.length + ' 项缓存缺失或不匹配。请先另存异常文件，重新运行准备工具。')
  for (const item of missing) {
    const state = localState(item, true)
    if (state === 'invalid') throw Error('准备期间缓存发生变化，停止下载 ' + item.name)
    if (state === 'missing') {
      console.log('[准备] ' + item.name)
      acquire(item)
    }
    console.log('[已校验] ' + item.name)
  }
}

function main(args) {
  if (args.includes('--help')) {
    console.log('node tools/prepare-deps.cjs [--check | --dry-run] [--only base|monitor|ai | --with-ai]')
    return
  }
  const opts = {}
  while (args.length) {
    const a = args.shift()
    if (a === '--dry-run') opts.dryRun = true
    else if (a === '--check') opts.check = true
    else if (a === '--with-ai') opts.withAI = true
    else if (a === '--only' || a.startsWith('--only=')) {
      opts.only = a === '--only' ? args.shift() : a.slice(7)
      if (!Object.hasOwn(pinned, opts.only)) throw Error('--only 仅接受 base、monitor 或 ai')
    } else throw Error('未知参数 ' + a)
  }
  prepareSync(opts)
}

module.exports = {artifacts, prepareSync, sha256}
if (require.main === module) {
  try { main(process.argv.slice(2)) }
  catch (e) { console.error(e.message); process.exitCode = 1 }
}
