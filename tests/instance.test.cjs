'use strict'
// Simulated current-user registrations and processes only. No WSL, registry
// access, downloads, or filesystem writes are needed for this test suite.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const {verifyInstance} = require('../tools/instance.cjs')
const site = path.resolve(__dirname, '../科研集群学习站')
const env = path.join(site, '实验环境')
const drive = 'X:' + path.win32.sep
const checkout = drive + '教学 副本\\lab'
const expected = checkout + '\\HPC-Lab\\instance'
const own = {DistributionName: 'HPC-Lab', BasePath: expected}
const foreign = {...own, BasePath: drive + '其他副本\\HPC-Lab\\instance'}
const machine = {platform: 'win32', arch: 'x64', env: {SystemRoot: drive + 'Windows'}}

test('match the current checkout independent of Windows spelling and path prefix', () => {
  for (const base of [expected, '\\\\?\\' + expected, '\\??\\' + expected,
    expected.toUpperCase() + '\\', expected.replaceAll('\\', '/')]) {
    verifyInstance([{DistributionName: 'Ubuntu'}, {DistributionName: 'hpc-lab', BasePath: base}], expected)
  }
})

test('reject missing, ambiguous, malformed or foreign registrations', () => {
  for (const rows of [null, [], [null], [{}], [foreign], [own, own], [own, foreign]]) {
    assert.throws(() => verifyInstance(rows, expected))
  }
  for (const base of [null, '', 123, 'instance', 'D:relative', '\\\\host\\share', expected+'-copy', expected+'\\extra']) {
    assert.throws(() => verifyInstance([{...own, BasePath: base}], expected))
  }
  verifyInstance([], expected, {missing:true})
  for (const entry of [own, foreign]) {
    assert.throws(() => verifyInstance([entry], expected, {missing:true}), /换一个 Windows 用户/)
  }
})

function mockRegistry(result) {
  const mod = {exports:{}}
  const cp = {spawnSync(file, args, opts) {
    assert.equal(file, drive + 'Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    assert.equal(opts.shell, false)
    assert.equal(opts.encoding, 'utf8')
    assert.match(args.at(-1), /CurrentUser\.OpenSubKey\(.*\\Lxss', \$false\)/)
    assert.doesNotMatch(args.at(-1), /(?:SetValue|CreateSubKey|DeleteSubKey)/i)
    return result()
  }}
  vm.runInNewContext(fs.readFileSync(require.resolve('../tools/instance.cjs'),'utf8'), {
    module:mod, process:machine, __dirname:checkout+'\\tools',
    require: id => id==='node:fs' ? {lstatSync:()=>undefined} : id==='node:path' ? path.win32 : id==='node:child_process' ? cp : assert.fail(id)
  })
  return mod.exports
}
const rows = data => ({status:0, stdout:JSON.stringify(data)})

test('re-read the registration on each call and fail closed on registry errors', () => {
  let current = rows([own])
  const guard = mockRegistry(() => current)
  assert.equal(guard.checkedWSL(), drive + 'Windows\\System32\\wsl.exe')
  for (current of [rows([foreign]), rows([]), {status:1, stdout:'[]'}, {status:0, stdout:'???'}, {status:null}]) {
    assert.throws(() => guard.checkedWSL())
  }
})

const entries = ['install','monitor-install','ai-bill','ai-watch','ai-import','ai-install','inspect','platform/launch','grafana']
async function simulate(entry, args, {cli=true, present=true, registration=()=>rows([foreign]), busy=false}={}) {
  const mod = {exports:{}}, calls = [], errors = []
  const process = {...machine, argv:['node',entry,...args]}
  const guard = mockRegistry(() => { calls.push('registry'); return registration() })
  const dependencies = {prepareSync(opts){calls.push(opts?.dryRun ? 'plan' : opts?.check ? 'check' : 'download')}}
  const cp = {spawnSync(file, argv) {
    if (argv[0]==='--list') {
      calls.push('list')
      return {status:0, stdout:Buffer.from(present?'HPC-Lab\r\n':'Ubuntu\r\n','utf16le')}
    }
    calls.push(argv.at(-1))
    return {status:busy?1:0}
  }}
  const stub = id => {
    if (id.endsWith('/tools/install-lock.cjs')) return task=>Promise.resolve().then(task)
    if (id.endsWith('/tools/instance.cjs')) return guard
    if (id.endsWith('/tools/prepare-deps.cjs')) return dependencies
    if (id==='node:child_process') return cp
    if (id==='node:fs') return {
      accessSync(){}, statSync:()=>({isFile:()=>true}), lstatSync:()=>undefined,
      readFileSync(file) {
        const name=path.win32.basename(file)
        assert.match(name,/^(ops|storage|ai)\.json$/)
        return fs.readFileSync(path.join(env,'setup/monitor/grafana/dashboards',name),'utf8')
      }
    }
    if (id==='node:http'||id==='node:zlib') return {}
    if (id==='node:path') return path.win32
    if (id==='node:crypto') return require(id)
    if (id==='./install.cjs') return {stageSetup:()=>calls.push('stage-setup')}
    if (id==='./ai-import.cjs') return async () => calls.push('import')
    assert.fail(id)
  }
  if (cli) stub.main = mod
  vm.runInNewContext(fs.readFileSync(path.join(env,entry+'.cjs'),'utf8'), {
    module:mod, process, Buffer, require:stub, __dirname:checkout+'\\site\\env',
    console:{log(){},error:e=>errors.push(e)}
  })
  await new Promise(resolve=>setImmediate(resolve))
  return {status:process.exitCode||0,calls,errors}
}

test('module imports and dependency-only checks never query the registry', async () => {
  for (const name of entries) {
    const result = await simulate(name,['--invalid'],{cli:false})
    assert.deepEqual(result, {status:0,calls:[],errors:[]},name)
  }
  for (const [flag, expected] of [['--check','check'],['--dry-run','plan']]) {
    assert.deepEqual(await simulate('install',[flag]), {status:0,calls:[expected],errors:[]})
  }
})

test('every Windows entry refuses foreign HPC-Lab before any targeted command', async () => {
  const modes = {
    install:['','--resume','--provision'], 'platform/launch':['--open','--accounts','--stop','--start','--refresh'],
    'ai-watch':['--once']
  }
  for (const name of entries) {
    for (const mode of modes[name] || ['']) {
      const result = await simulate(name,mode?[mode]:[])
      assert.equal(result.status,1,name+mode)
      assert.match(result.errors[0],/拒绝操作同名/,name+mode)
      assert.deepEqual(result.calls,name==='install'?['list','registry']:['registry'],name+mode)
    }
  }
  for (const file of fs.readdirSync(site).filter(f=>f.endsWith('.cmd'))) {
    const source = fs.readFileSync(path.join(site,file),'utf8')
    if (/wsl\.exe/i.test(source)) {
      assert.match(source,/instance\.cjs"[\s\S]*if errorlevel 1[\s\S]*exit \/b 1[\s\S]*wsl\.exe/i,file)
    }
  }
})

test('first install rechecks the name after slow downloads and before import', async () => {
  const replies = [rows([]),rows([foreign])]
  const result = await simulate('install',[],{present:false,registration:()=>replies.shift()})
  assert.equal(result.status,1)
  assert.match(result.errors[0],/拒绝操作同名/)
  assert.deepEqual(result.calls,['list','registry','download','registry'])
})

test('AI checks queue and interactive shells before downloading and before shutdown', async () => {
  const registration = () => rows([own])
  const halted = await simulate('ai-install',[],{registration,busy:true})
  assert.equal(halted.status,1)
  assert.ok(!halted.calls.includes('download'))
  const {status,calls} = await simulate('ai-install',[],{registration})
  assert.equal(status,0)
  const phases = calls.filter(c=>c.includes('squeue -ah') && c.includes('pgrep -x -u trainee bash'))
  assert.equal(phases.length,2)
  assert.ok(calls.indexOf(phases[0]) < calls.indexOf('stage-setup'))
  assert.ok(calls.indexOf('stage-setup') < calls.findIndex(x=>x.includes('/web-install.sh')))
  assert.ok(calls.indexOf(phases[0]) < calls.indexOf('download'))
  assert.ok(calls.indexOf(phases[1]) > calls.indexOf('import'))
  assert.ok(phases[1].indexOf('scontrol shutdown') > phases[1].indexOf('squeue -ah'))
})
