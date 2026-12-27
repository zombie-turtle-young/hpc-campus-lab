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
  const before = fs.lstatSync(file)
  if (!ordinary(before)) throw Error('拒绝链接或非常规文件')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    if (!sameFile(before, fs.fstatSync(fd))) throw Error('校验文件发生变化')
    const buffer = Buffer.allocUnsafe(1024 * 1024)
    for (;;) {
      const n = fs.readSync(fd, buffer, 0, buffer.length, null)
      if (!n) break
      digest.update(buffer.subarray(0, n))
    }
    const after = fs.fstatSync(fd)
    if (!sameFile(before, after) || !sameFile(after, fs.lstatSync(file)) ||
        before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw Error('校验期间文件发生变化')
    return digest.digest('hex')
  } finally { fs.closeSync(fd) }
}

// Refuse symlinks/junctions, including a pre-existing link in an ancestor of a cache file.
function cacheParent(item, createDirs) {
  let cursor = ROOT
  for (const part of path.relative(ROOT, path.dirname(item.file)).split(path.sep)) {
    if (!part || part === '..') throw Error('缓存路径越界')
    cursor = path.join(cursor, part)
    const st = fs.lstatSync(cursor, {throwIfNoEntry: false})
    if (st && (!st.isDirectory() || st.isSymbolicLink())) throw Error('拒绝链接或非法缓存目录 ' + cursor)
    if (!st && !createDirs) return false
    if (!st) fs.mkdirSync(cursor)
  }
  return true
}

function localState(item, createDirs) {
  if (!cacheParent(item, createDirs)) return 'missing'
  const st = fs.lstatSync(item.file, {throwIfNoEntry: false})
  if (!st) return 'missing'
  if (!ordinary(st)) throw Error('拒绝链接或非常规文件 ' + item.name)
  if (item.size && st.size !== item.size) return 'invalid'
  return sha256(item.file) === item.sha256 ? 'ok' : 'invalid'
}

// Large pinned releases keep one append-only payload, never an arbitrary curl output
// path. Only a verified Content-Range is appended. Redirect headers stay in memory.
const RESUME_THRESHOLD = 100 * 1024 * 1024
const BLOCK_SIZE = 32 * 1024 * 1024
const HEADER_LIMIT = 128 * 1024
const retryable = new Set([5, 6, 7, 16, 18, 28, 35, 52, 55, 56, 92])

function ordinary(st) {
  return st && st.isFile() && !st.isSymbolicLink() && st.nlink === 1
}
function sameFile(a, b) {
  return ordinary(a) && ordinary(b) && a.dev === b.dev && a.ino === b.ino
}
function curlPath() {
  return process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'curl.exe') : 'curl'
}
function curlArgs(limit, seconds) {
  return ['-q', '--fail', '--location', '--max-redirs', '8', '--proto', '=https', '--proto-redir', '=https',
    '--show-error', '--connect-timeout', '30', '--max-time', String(seconds),
    '--speed-limit', '2048', '--speed-time', '100', '--max-filesize', String(limit)]
}

function publish(item, source) {
  const state = localState(item, false)
  if (state === 'missing') {
    try { fs.copyFileSync(source, item.file, fs.constants.COPYFILE_EXCL) }
    catch (err) { if (err.code !== 'EEXIST') throw err }
  }
  if (state === 'invalid' || localState(item, false) !== 'ok') {
    throw Error('目标缓存已有其他内容，拒绝覆盖 ' + item.name)
  }
}

function response(bytes) {
  let start = 0
  while (start < HEADER_LIMIT) {
    const split = bytes.indexOf('\r\n\r\n', start)
    if (split < 0 || split + 4 > HEADER_LIMIT) return null
    const [status, ...fields] = bytes.toString('latin1', start, split).split('\r\n')
    const code = Number(/^HTTP\/\d+(?:\.\d+)?\s+(\d{3})\b/.exec(status)?.[1])
    if (!code) return null
    start = split + 4
    if (code < 200 || (code >= 300 && code < 400) || /^HTTP\/\S+ 200 Connection established/i.test(status)) continue
    function header(name) {
      const found = fields.filter(x => x.toLowerCase().startsWith(name + ':'))
      if (found.length > 1) throw Error('服务器返回重复响应头 ' + name)
      return found.length ? found[0].slice(name.length + 1).trim() : undefined
    }
    return {code, header, body: bytes.subarray(start)}
  }
  return null
}

function getRange(item, offset) {
  const count = Math.min(BLOCK_SIZE, item.size - offset)
  const end = offset + count - 1
  const args = [...curlArgs(count, 7200), '--silent', '--header', 'Accept-Encoding: identity',
    '--dump-header', '-', '--range', offset + '-' + end, '--output', '-', '--url', item.url]
  const r = cp.spawnSync(curlPath(), args, {windowsHide:true, shell:false,
    stdio:['ignore','pipe','pipe'], maxBuffer:count + HEADER_LIMIT})
  const reply = response(r.stdout || Buffer.alloc(0))
  if (reply?.code === 416 || reply?.code === 200 || r.status === 33) return {fallback:true}
  if (r.error || (r.status !== 0 && !retryable.has(r.status))) {
    throw Error('分段下载失败 curl ' + (r.status ?? r.error?.code))
  }
  if (!reply) {
    if (r.status !== 0) return {body:Buffer.alloc(0), interrupted:true}
    throw Error('缺少分段响应头')
  }
  const range = reply.header('content-range')
  const encoding = reply.header('content-encoding')
  const length = reply.header('content-length')
  if (reply.code !== 206 || range !== 'bytes ' + offset + '-' + end + '/' + item.size ||
      (encoding && encoding.toLowerCase() !== 'identity') ||
      (length !== undefined && length !== String(count)) || reply.body.length > count ||
      (r.status === 0 && reply.body.length !== count)) {
    throw Error('服务器返回的字节范围或长度不符，未追加')
  }
  return {body:reply.body, interrupted:r.status !== 0}
}

function progress(item, create) {
  if (!cacheParent(item, false)) {
    if (create) throw Error('缓存父目录已变更，停止续传')
    return null
  }
  const folder = path.join(path.dirname(item.file), '.hpc-download-' + item.sha256)
  const file = path.join(folder, 'payload')
  const existing = fs.lstatSync(folder, {throwIfNoEntry:false})
  if (!existing) {
    if (!create) return null
    fs.mkdirSync(folder, {mode:0o700})
  } else if (!existing.isDirectory() || existing.isSymbolicLink()) {
    throw Error('拒绝链接或非法续传目录 ' + folder)
  }
  if (fs.readdirSync(folder).some(name => name !== 'payload')) {
    throw Error('续传目录包含其他文件，请先另存并检查 ' + folder)
  }
  const st = fs.lstatSync(file, {throwIfNoEntry:false})
  if (st && (!ordinary(st) || st.size > item.size)) {
    throw Error('续传文件不是单链接普通文件或大小超限，请先另存并检查 ' + file)
  }
  return {folder, file, st}
}

// Some proxies ignore Range. Use a separate exclusive file for ONE bounded fresh
// attempt. Never truncate the previous progress or send its path to curl.
function fromZero(item, append, offset) {
  console.log('[不支持分段] 改为一次完整下载 ' + item.name)
  const dir = fs.mkdtempSync(path.join(path.dirname(item.file), '.hpc-download-fresh-'))
  const fresh = path.join(dir, 'payload')
  const fd = fs.openSync(fresh, 'wx+', 0o600)
  try {
    const args = [...curlArgs(item.size, 43200), '--output', '-', '--url', item.url]
    const r = cp.spawnSync(curlPath(), args, {stdio:['ignore',fd,'inherit'], windowsHide:true, shell:false})
    const st = fs.fstatSync(fd)
    if (!sameFile(st, fs.lstatSync(fresh)) || st.size > item.size) throw Error('完整下载文件异常')
    if (r.status !== 0) {
      if (offset === 0 && retryable.has(r.status) && st.size < item.size) {
        const block = Buffer.allocUnsafe(1024*1024)
        for (let at = 0; at < st.size;) {
          const n = fs.readSync(fd, block, 0, Math.min(block.length, st.size-at), at)
          if (!n) break
          append(block.subarray(0, n))
          at += n
        }
      }
      throw Error('完整下载中断 curl ' + (r.status ?? r.error?.code))
    }
    if (st.size !== item.size || sha256(fresh) !== item.sha256) {
      throw Error('完整下载的大小或 SHA-256 校验失败。请核对代理或上游版本，勿跳过校验。')
    }
    publish(item, fresh)
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(fresh)
    fs.rmdirSync(dir)
  }
}

function resume(item) {
  const {folder, file, st} = progress(item, true)
  const c = fs.constants
  const fd = fs.openSync(file, c.O_WRONLY | c.O_APPEND | (c.O_NOFOLLOW || 0) |
    (st ? 0 : c.O_CREAT | c.O_EXCL), 0o600)
  let offset = st?.size || 0
  const initial = st || fs.fstatSync(fd)
  function check() {
    const current = fs.fstatSync(fd)
    if (!sameFile(initial,current) || current.size !== offset ||
        !sameFile(current,progress(item, false)?.st)) throw Error('续传文件有变化，请勿同时运行多个安装器')
  }
  function append(bytes) {
    check()
    if (bytes.length + offset > item.size) throw Error('拒绝写入超长数据')
    for (let i = 0; i < bytes.length;) {
      const n = fs.writeSync(fd, bytes, i, bytes.length - i)
      if (n <= 0) throw Error('进度写入失败')
      i += n
      offset += n
    }
    fs.fsyncSync(fd)
    check()
  }
  try {
    check()
    let failures = 0
    let full = false
    while (offset < item.size) {
      console.log('[分段 ' + offset + '/' + item.size + '] ' + item.name)
      const part = getRange(item, offset)
      if (part.fallback) {
        fromZero(item, append, offset)
        full = true
        break
      }
      if (part.body.length) append(part.body)
      if (part.interrupted && ++failures >= 3 && offset < item.size) {
        throw Error('本轮已中断三次，停止重试')
      }
    }
    check()
    if (!full) {
      if (sha256(file) !== item.sha256) {
        throw Error('SHA-256 校验失败。请将整个续传目录另存到缓存外，再重新执行下载 ' + folder)
      }
      check()
      publish(item, file)
    }
  } catch (err) {
    throw Error(err.message + '\n[进度 ' + offset + '/' + item.size + '] ' + file +
      (offset < item.size ? '。进度已保留，排除故障后重新运行同一命令。' : '。未覆盖已存在的缓存文件。'))
  } finally {
    fs.closeSync(fd)
  }
  const latest = progress(item, false)
  if (sameFile(initial, latest?.st) && latest.st.size === offset) {
    fs.unlinkSync(file)
    fs.rmdirSync(folder)
  }
}

function acquire(item) {
  if (item.size > RESUME_THRESHOLD) return resume(item)
  const dir = fs.mkdtempSync(path.join(path.dirname(item.file), '.hpc-download-'))
  const partial = path.join(dir, 'payload')
  try {
    if (item.content !== undefined) {
      fs.writeFileSync(partial, item.content, {flag: 'wx'})
    } else {
      const args = [...curlArgs(item.size || 64000000, 3600), '--retry', '3',
        '--output', partial, '--url', item.url]
      const r = cp.spawnSync(curlPath(), args, {stdio: 'inherit', windowsHide: true, shell: false})
      if (r.status !== 0) throw Error('下载失败 ' + item.name + ' ' + (r.error?.message || 'curl ' + r.status))
    }
    if ((item.size && fs.statSync(partial).size !== item.size) || sha256(partial) !== item.sha256) {
      throw Error('上游内容与固定版本不符，已停止 ' + item.name)
    }
    publish(item, partial)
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
    if (state === 'missing' && item.size > RESUME_THRESHOLD) progress(item, false)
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
