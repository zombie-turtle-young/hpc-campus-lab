'use strict'
// Synthetic, intentionally tiny blocks. No child process, WSL or network access.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const deps = require('../tools/prepare-deps.cjs')
const source = fs.readFileSync(require.resolve('../tools/prepare-deps.cjs'), 'utf8')
const data = Buffer.from('arbitrary fixture bytes\n')
const hash = crypto.createHash('sha256').update(data).digest('hex')
const address = 'https://example.invalid/fixture'
const redirect = 'HTTP/1.1 200 Connection established\r\n\r\nHTTP/2 302\r\nLocation: https://example.invalid/hidden\r\n\r\n'
const http = (code, headers = '', body = Buffer.alloc(0), status = 0) => ({
  status, stdout: Buffer.concat([Buffer.from(redirect + 'HTTP/2 ' + code + '\r\n' + headers + '\r\n'), body])
})

function block(query, partial = null, corrupt = false) {
  const [start, end] = query
  const bytes = Buffer.from(data.subarray(start, end+1))
  if (corrupt) bytes[0] ^= 1
  return http(206, 'Content-Range: bytes ' + start + '-' + end + '/' + data.length +
    '\r\nContent-Length: ' + bytes.length + '\r\n',
  partial === null ? bytes : bytes.subarray(0,partial), partial === null ? 0 : 18)
}

function fixture(t) {
  const parent = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(parent, 'hpc-range-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), parent)
    assert.match(path.basename(root), /^hpc-range-[a-z0-9]+$/i)
    fs.rmSync(root, {recursive:true, force:true})
  })
  const state = {root, calls:[], transport: query => block(query), logs:[]}
  function spawnSync(_, args, options) {
    const arg = key => args.includes(key) ? args[args.indexOf(key)+1] : undefined
    assert.equal(options.shell, false)
    assert.equal(args[0], '-q')
    assert.equal(arg('--proto'), '=https')
    assert.equal(arg('--proto-redir'), '=https')
    assert.equal(arg('--url'), address)
    assert.equal(arg('--output'), '-')
    const query = arg('--range')?.split('-').map(Number)
    assert.equal(Number(arg('--max-filesize')), query ? query[1]-query[0]+1 : data.length)
    assert.ok(Number(arg('--max-time')) > 3600)
    state.calls.push(query)
    return state.transport(query, options.stdio[1])
  }
  const sandbox = {Buffer, process, module:{exports:{}}, __dirname:path.join(root, 'tools'),
    require: id => id === 'node:child_process' ? {spawnSync} : require(id),
    console:{log: x=>state.logs.push(x), error: x=>state.logs.push(x)},
    fixturePin:['HPC-Lab/demo.tar.gz', address, hash, data.length]}
  vm.runInNewContext(source.replace('100 * 1024 * 1024', '8').replace('32 * 1024 * 1024', '6') +
    '\npinned.base = [fixturePin]', sandbox)
  state.run = (opts={}) => sandbox.module.exports.prepareSync({only:'base', ...opts})
  state.file = sandbox.module.exports.artifacts('base')[0].file
  state.folder = path.join(root,'HPC-Lab','.hpc-download-'+hash)
  state.payload = path.join(state.folder,'payload')
  state.seed = value => {
    fs.mkdirSync(state.folder, {recursive:true})
    fs.writeFileSync(state.payload,value)
  }
  return state
}

test('only the three large pinned artifacts enter the resumable path', () => {
  const items = ['base','monitor','ai'].flatMap(deps.artifacts).filter(x=>x.size>100*1024*1024)
  assert.deepEqual(items.map(x=>x.size), [495839722,1757318934,1929903008])
})

test('interruption preserves bytes, rerun starts at exact offset and verifies full content', t => {
  const f = fixture(t)
  f.transport = query => block(query, 2)
  assert.throws(() => f.run(), /进度已保留/)
  assert.deepEqual(f.calls,[[0,5],[2,7],[4,9]])
  assert.deepEqual(fs.readFileSync(f.payload),data.subarray(0,6))
  assert.equal(fs.existsSync(f.file),false)
  f.run({dryRun:true})
  assert.throws(() => f.run({check:true}), /1 项/)
  assert.equal(f.calls.length,3)
  f.transport = query => block(query)
  f.run()
  f.run({check:true})
  assert.deepEqual(f.calls.slice(3),[[6,11],[12,17],[18,23]])
  assert.deepEqual(fs.readFileSync(f.file),data)
  assert.equal(fs.existsSync(f.folder),false)
  assert.ok(!f.logs.join(' ').includes('hidden'))
})

test('wrong Content-Range, status or oversized response cannot append', t => {
  const f = fixture(t)
  const first = data.subarray(0,4)
  f.seed(first)
  for (const response of [
    http(206,'Content-Range: bytes 0-5/24\r\n',data.subarray(0,6)),
    http(206,'Content-Range: bytes 4-9/24\r\n',data.subarray(4,11)),
    http(206,'Content-Range: bytes 4-9/24\r\nContent-Range: bytes 4-9/24\r\n',first),
    http(206,'Content-Range: bytes 4-9/24\r\nContent-Encoding: gzip\r\n',data.subarray(4,10)),
    http(404,'',first,22)
  ]) {
    f.transport = () => response
    assert.throws(() => f.run(), /进度已保留/)
    assert.deepEqual(fs.readFileSync(f.payload),first)
    assert.equal(fs.existsSync(f.file),false)
  }
})

test('ignored ranges retry once on a fresh stream and keep prior bytes on failure', t => {
  const f = fixture(t)
  const first = data.subarray(0,7)
  f.seed(first)
  f.transport = (query, fd) => {
    if (query) return http(200,'Content-Length: 24\r\n',Buffer.alloc(0),63)
    fs.writeSync(fd, data.subarray(0,3))
    return {status:28}
  }
  assert.throws(() => f.run(), /进度已保留/)
  assert.deepEqual(f.calls,[[7,12],undefined])
  assert.deepEqual(fs.readFileSync(f.payload),first)
  f.transport = (query, fd) => {
    if (query) return http(416,'',Buffer.alloc(0),22)
    fs.writeSync(fd, data)
    return {status:0}
  }
  f.run()
  assert.deepEqual(fs.readFileSync(f.file),data)
  assert.equal(fs.existsSync(f.folder),false)
})

test('fresh fallback interruption yields reusable bytes and full-size hash mismatches stop', t => {
  const f = fixture(t)
  f.transport = (query, fd) => {
    if (query) return http(200,'Content-Length: 24\r\n', Buffer.alloc(0),63)
    fs.writeSync(fd, data.subarray(0,5))
    return {status:18}
  }
  assert.throws(() => f.run(), /进度已保留/)
  assert.deepEqual(fs.readFileSync(f.payload),data.subarray(0,5))
  f.transport = query => block(query,null,true)
  assert.throws(() => f.run(), /SHA-256.*另存/)
  assert.equal(fs.existsSync(f.file),false)
  const attempts = f.calls.length
  assert.throws(() => f.run(), /SHA-256.*另存/)
  assert.equal(f.calls.length,attempts)
})

test('unexpected files, oversized checkpoints and concurrent target creation are refused', t => {
  const f = fixture(t)
  f.seed(Buffer.alloc(data.length+1))
  assert.throws(() => f.run(), /大小超限/)
  fs.writeFileSync(f.payload, data.subarray(0,1))
  const other = path.join(f.folder,'foreign')
  fs.writeFileSync(other,'do not remove')
  assert.throws(() => f.run(), /其他文件/)
  assert.equal(fs.readFileSync(other,'utf8'),'do not remove')
  fs.unlinkSync(other)
  assert.equal(f.calls.length,0)
  f.transport = query => {
    if (!fs.existsSync(f.file)) fs.writeFileSync(f.file,'newer local file')
    return block(query)
  }
  assert.throws(() => f.run(), /拒绝覆盖/)
  assert.equal(fs.readFileSync(f.file,'utf8'),'newer local file')
  assert.deepEqual(fs.readFileSync(f.payload),data)
})

test('hard links to a checkpoint or final file are never opened for writing', t => {
  const f = fixture(t)
  f.seed(data.subarray(0,5))
  const alias = path.join(f.root,'alias')
  try { fs.linkSync(f.payload,alias) }
  catch (err) {
    if (process.platform==='win32' && ['EACCES','EPERM'].includes(err.code)) return t.skip('No Windows hard links')
    throw err
  }
  assert.throws(() => f.run(), /单链接/)
  assert.deepEqual(fs.readFileSync(alias),data.subarray(0,5))
  fs.linkSync(alias,f.file)
  assert.throws(() => f.run(), /链接/)
  assert.equal(f.calls.length,0)
})

test('a checkpoint junction cannot redirect downloads', t => {
  const f = fixture(t)
  const other = path.join(f.root,'other')
  fs.mkdirSync(other)
  fs.mkdirSync(path.dirname(f.folder))
  try { fs.symlinkSync(other, f.folder, 'junction') }
  catch (err) {
    if (process.platform==='win32' && ['EACCES','EPERM'].includes(err.code)) return t.skip('No Windows junctions')
    throw err
  }
  assert.throws(() => f.run(), /拒绝链接/)
  assert.deepEqual(fs.readdirSync(other),[])
  assert.equal(f.calls.length,0)
})
