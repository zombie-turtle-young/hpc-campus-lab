'use strict'
// Test all download paths against a fake transport and an empty temporary checkout.
const assert = require('node:assert/strict')
const {test} = require('node:test')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs')
const vm = require('node:vm')
const crypto = require('node:crypto')
const deps = require('../tools/prepare-deps.cjs')
const script = fs.readFileSync(require.resolve('../tools/prepare-deps.cjs'), 'utf8')
const installation = fs.readFileSync(require.resolve('../科研集群学习站/实验环境/install.cjs'), 'utf8')
const payload = Buffer.from('synthetic release fixture\n')
const checksum = crypto.createHash('sha256').update(payload).digest('hex')

function fixture(t, download, source = script) {
  const parent = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(parent, 'hpc-qa-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), parent)
    assert.match(path.basename(root), /^hpc-qa-[a-z0-9]+$/i)
    fs.rmSync(root, {recursive: true, force: true})
  })
  const logs = []
  const sandbox = {
    __dirname: path.join(root, 'tools'),
    require: id => id === 'node:child_process' ? {
      spawnSync: download || (() => assert.fail('unexpected download'))
    } : require(id),
    module: {exports: {}}, Buffer, process,
    console: {log: line => logs.push(line), error: line => logs.push(line)}
  }
  vm.runInNewContext(source, sandbox)
  return {...sandbox.module.exports, root, logs}
}

test('all dependencies are versioned HTTPS sources with SHA-256 pins', () => {
  const names = new Set()
  for (const group of ['base', 'monitor', 'ai']) {
    const items = deps.artifacts(group)
    assert.ok(items.length)
    for (const {url, name, file, sha256, size} of items) {
      assert.equal(new URL(url).protocol, 'https:')
      assert.doesNotMatch(url, /\/latest\//)
      assert.match(sha256, /^[0-9a-f]{64}$/)
      assert.equal(file, path.resolve(__dirname, '..', name))
      assert.ok(!name.includes('..') && !path.isAbsolute(name))
      assert.ok(!names.has(name))
      names.add(name)
      if (size !== undefined) assert.ok(Number.isSafeInteger(size) && size > 0)
      if (url.includes('/blobs/')) assert.ok(url.endsWith('sha256:' + sha256))
    }
  }
  assert.throws(() => deps.artifacts('__proto__'))
})

test('check and dry run leave no cache and make no network requests', t => {
  const lab = fixture(t)
  lab.prepareSync({dryRun: true, withAI: true})
  assert.ok(lab.logs.some(item => item.includes('ollama')))
  assert.ok(lab.logs.some(item => item.includes('sha256.txt')))
  assert.throws(() => lab.prepareSync({check: true, only: 'base'}), /1 项/)
  assert.throws(() => lab.prepareSync({dryRun: true, check: true}), /互斥/)
  assert.throws(() => lab.prepareSync({withAI: true, only: 'base'}), /互斥/)
  assert.deepEqual(fs.readdirSync(lab.root), [])
})

test('unexpected download contents fail closed and discard the partial file', t => {
  const lab = fixture(t, (_, args) => {
    fs.writeFileSync(args[args.indexOf('--output') + 1], payload)
    return {status: 0}
  })
  assert.throws(() => lab.prepareSync({only: 'base'}), /固定版本/)
  assert.deepEqual(fs.readdirSync(path.dirname(lab.artifacts('base')[0].file)), [])
})

test('interrupted transfer can be retried without trusting partial data', t => {
  let attempts = 0
  const lab = fixture(t, (_, args) => {
    attempts++
    fs.writeFileSync(args[args.indexOf('--output') + 1], attempts === 1 ? 'interrupted' : payload)
    return {status: attempts === 1 ? 18 : 0}
  }, script.replace(deps.artifacts('base')[0].sha256, checksum))
  const file = lab.artifacts('base')[0].file
  assert.throws(() => lab.prepareSync({only: 'base'}), /下载失败/)
  assert.deepEqual(fs.readdirSync(path.dirname(file)), [])
  lab.prepareSync({only: 'base'})
  assert.equal(lab.sha256(file), checksum)
  assert.equal(attempts, 2)
})

test('invalid later cache entries stop the whole plan before downloading', t => {
  const lab = fixture(t)
  const item = lab.artifacts('ai').at(-1)
  fs.mkdirSync(path.dirname(item.file), {recursive: true})
  fs.writeFileSync(item.file, 'obsolete')
  assert.throws(() => lab.prepareSync({withAI: true}), /1 项/)
  assert.equal(fs.existsSync(lab.artifacts('base')[0].file), false)
  assert.equal(fs.existsSync(path.dirname(lab.artifacts('monitor')[0].file)), false)
  assert.equal(fs.readFileSync(item.file, 'utf8'), 'obsolete')
})

test('monitor checksums are generated from the pinned archive names in order', t => {
  let source = script
  for (const item of deps.artifacts('monitor')) {
    source = source.replace(item.sha256, checksum).replace(String(item.size), String(payload.length))
  }
  const lab = fixture(t, (_, args) => {
    fs.writeFileSync(args[args.indexOf('--output') + 1], payload)
    return {status: 0}
  }, source)
  lab.prepareSync({only: 'monitor'})
  lab.prepareSync({only: 'monitor', check: true})
  const items = lab.artifacts('monitor')
  const file = path.join(path.dirname(items[0].file), 'sha256.txt')
  assert.equal(fs.readFileSync(file, 'utf8'), items.map(x => checksum + '  ' + path.basename(x.file) + '\n').join(''))
})

test('verified cache is reused, tampered cache is never overwritten', t => {
  let downloads = 0
  const lab = fixture(t, (_, args, opts) => {
    downloads++
    assert.equal(opts.shell, false)
    assert.equal(args[0], '-q')
    for (const key of ['--proto', '--proto-redir']) assert.equal(args[args.indexOf(key) + 1], '=https')
    fs.writeFileSync(args[args.indexOf('--output') + 1], payload)
    return {status: 0}
  }, script.replace(deps.artifacts('base')[0].sha256, checksum))
  lab.prepareSync({only: 'base'})
  lab.prepareSync({only: 'base', check: true})
  lab.prepareSync({only: 'base'})
  const file = lab.artifacts('base')[0].file
  assert.equal(lab.sha256(file), checksum)
  fs.writeFileSync(file, 'do not overwrite')
  assert.throws(() => lab.prepareSync({only: 'base'}), /1 项/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'do not overwrite')
  assert.equal(downloads, 1)
})

test('cache directories cannot redirect writes via symlinks or junctions', t => {
  const lab = fixture(t)
  const outside = path.join(lab.root, 'other-directory')
  fs.mkdirSync(outside)
  try {
    fs.symlinkSync(outside, path.dirname(lab.artifacts('base')[0].file), 'junction')
  } catch (err) {
    if (process.platform === 'win32' && ['EACCES', 'EPERM'].includes(err.code)) {
      return t.skip('Windows sandbox does not allow junctions')
    }
    throw err
  }
  assert.throws(() => lab.prepareSync({only: 'base'}), /拒绝/)
  assert.deepEqual(fs.readdirSync(outside), [])
})

function installer(t, args, names = '', allowResume = false, mounted = false) {
  let marker = allowResume
  const {root} = fixture(t)
  const calls = []
  const platform = {platform: 'win32', arch: 'x64', env: {SystemRoot: root}, argv: ['node', 'install.cjs', ...args]}
  const stub = {
    '../../tools/install-lock.cjs': task => Promise.resolve(task()),
    '../../tools/instance.cjs': {distro:'HPC-Lab', assertInstance() {}, checkedWSL: () => 'wsl.exe'},
    'node:fs': {accessSync() {}, statSync: () => ({isFile: () => true}), lstatSync: () => undefined},
    'node:child_process': {spawnSync: (_, argv, opts) => {
      const input = opts.input?.toString() || ''
      calls.push(input || argv.join(' '))
      if (input.includes('touch /root/.hpc-campus-lab-installing')) marker = true
      const fail = (input.includes('test -f /root/.hpc-campus-lab-installing') && !marker) ||
        (mounted && input.includes('/proc/self/mountinfo'))
      return {status: fail ? 1 : 0, stdout: Buffer.from(names, 'utf16le')}
    }},
    '../../tools/prepare-deps.cjs': {prepareSync: flags => calls.push(flags?.dryRun ? 'plan' : 'prepare'),
      artifacts: () => [{file: 'fixture.tar.gz'}]},
    './monitor-install.cjs': () => calls.push('monitor')
  }
  const main = {exports: {}}
  const resolve = id => Object.hasOwn(stub, id) ? stub[id] : require(id)
  resolve.main = main
  vm.runInNewContext(installation, {
    __dirname: path.join(root, 'site', 'env'), Buffer, process: platform,
    require: resolve, module: main,
    console: {log() {}, error() {}}
  })
  return {calls, status: platform.exitCode || 0}
}

test('installer dry run, unknown arguments and existing WSL instance never provision', t => {
  assert.deepEqual(installer(t, ['--dry-run']), {calls: ['plan'], status: 0})
  assert.deepEqual(installer(t, ['--force']), {calls: [], status: 1})
  assert.deepEqual(installer(t, [], '\uFEFFUbuntu\r\nhpc-lab\r\n'), {calls: ['--list --quiet'], status: 0})
})

test('resume requires its installation marker before package preparation', t => {
  const refused = installer(t, ['--resume'], 'HPC-Lab\r\n')
  assert.equal(refused.status, 1)
  assert.ok(refused.calls.at(-1).includes('.hpc-campus-lab-installing'))
  assert.ok(!refused.calls.includes('prepare'))
  const resumed = installer(t, ['--resume'], 'HPC-Lab\r\n', true)
  assert.equal(resumed.status, 0)
  assert.ok(resumed.calls.includes('monitor'))
  assert.ok(!resumed.calls.some(s => s.includes('--import')))
})

test('first installation verifies the cache before import and ends with a health check', t => {
  const {calls, status} = installer(t, [])
  assert.equal(status, 0)
  assert.ok(calls.indexOf('prepare') > 0)
  assert.ok(calls.findIndex(x => x.includes('--import')) > calls.indexOf('prepare'))
  assert.ok(calls.findIndex(x => x.includes('packages.sh')) < calls.indexOf('monitor'))
  assert.ok(calls.findIndex(x => x.includes('provision.sh')) > calls.indexOf('monitor'))
  assert.match(calls.at(-1), /hpc-lab check$/)
})

test('only restart the bound guest and require Windows drives to be detached before APT', t => {
  for (const resume of [false,true]) {
    const {calls,status} = installer(t, resume?['--resume']:[], resume?'HPC-Lab':'', resume, true)
    assert.equal(status,1)
    const config = calls.findIndex(x=>x.includes('mountFsTab=false') && x.includes('appendWindowsPath=false'))
    assert.ok(config > 0)
    assert.ok(calls.indexOf('--terminate HPC-Lab') > config)
    assert.match(calls.at(-1), /mountinfo/)
    assert.equal(calls.some(x=>x.includes('--shutdown') || x.includes('--unregister') || x.includes('packages.sh')),false)
  }
})
