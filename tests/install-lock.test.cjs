'use strict'
// Real lock logic with no Linux, installer, download or registry access.
const assert = require('node:assert/strict')
const {test} = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const win = path.win32
const root = path.resolve(__dirname,'..')
const lab = path.join(root,'科研集群学习站','实验环境')
const checkout = win.join('Q:\\','安装 回归','Lab-'+process.pid)
const files = Object.fromEntries(['one-click','install-lock','install','ai-install'].map(name=>{
  const file = path.join(['install','ai-install'].includes(name)?lab:path.join(root,'tools'),name+'.cjs')
  return [name,fs.readFileSync(file,'utf8')]
}))

function fixture(native=false) {
  const held = new Set()
  // Use a synthetic checkout even on Windows. Native tests use only local named pipes.
  const net = native ? require('node:net') : {createServer(){
    let onError, owner
    return {
      once(event,fn){assert.equal(event,'error');onError=fn},
      listen(options,ready){
        assert.equal(options.exclusive,true)
        assert.match(options.path,/^\\\\\.\\pipe\\hpc-campus-install-[a-f0-9]{64}$/)
        if(held.has(options.path))return onError(Object.assign(Error('busy'),{code:'EADDRINUSE'}))
        owner=options.path
        held.add(owner)
        ready()
      },
      close(done){assert.ok(held.delete(owner));done()}
    }
  }}
  function load(name,stubs,proc,cli=false,errors=[]) {
    const mod={exports:{}}
    const lookup=id=>{
      if (id==='node:path') return win
      if (id==='node:crypto') return require('node:crypto')
      if (Object.hasOwn(stubs,id)) return stubs[id]
      assert.fail('Unexpected dependency '+id)
    }
    if (cli) lookup.main=mod
    const dir=win.join(checkout,['install','ai-install'].includes(name)?'site\\env':'tools')
    vm.runInNewContext(files[name],{module:mod,require:lookup,__dirname:dir,process:proc,
      Buffer,console:{log(){},error:e=>errors.push(e)}})
    return mod.exports
  }
  const windows={platform:'win32',arch:'x64',env:{SystemRoot:'Windows',HPC_INSTALL_LOCK:'1',HPC_SKIP_LOCK:'1'}}
  const owner=load('one-click',{
    'node:net':net,'node:child_process':{},'./prepare-deps.cjs':{},
    'node:fs':{realpathSync:{native:dir=>{assert.equal(dir,checkout);return dir}}}
  },windows)
  const lock=load('install-lock',{'./one-click.cjs':owner},windows)
  async function launch(name,args=[],{duringImport,interrupt=false,asModule=false}={}) {
    const proc={...windows,argv:['node.exe',name+'.cjs',...args]}
    const calls=[],errors=[]
    let pending
    const api=load(name,{
      '../../tools/install-lock.cjs':task=>{
        calls.push('lock')
        pending=lock(task)
        return pending
      },
      '../../tools/instance.cjs':{distro:'HPC-Lab',checkedWSL:()=>{calls.push('guard');return 'mock-wsl'},
        assertInstance:()=>calls.push('guard')},
      '../../tools/prepare-deps.cjs':{prepareSync:opts=>calls.push(opts.check?'check':opts.dryRun?'plan':'prepare')},
      './install.cjs':{stageSetup:()=>calls.push('stage')},
      './ai-import.cjs':async()=>{calls.push('import');if(duringImport)await duringImport()},
      'node:fs':{accessSync(){},statSync:()=>({isFile:()=>true})},
      'node:child_process':{spawnSync(bin,argv){
        if (argv[0]==='--list') {
          calls.push('list')
          return {status:0,stdout:Buffer.from('HPC-Lab\r\n','utf16le')}
        }
        assert.equal(bin,'mock-wsl')
        const script=argv.at(-1)
        calls.push(script)
        return {status:interrupt && script.includes('scontrol shutdown')?2:0}
      }}
    },proc,!asModule,errors)
    if(asModule) await api.run(args)
    if(pending) await pending.catch(()=>{})
    return {calls,errors,status:proc.exitCode||0}
  }
  return {launch,exclusive:owner.exclusive}
}

async function collision(native) {
  const {exclusive,launch}=fixture(native)
  await exclusive(async()=>{
    for (const [name,args] of [['install',[]],['install',['--resume']],['install',['--verify-pending']],
                               ['install',['--provision']],['ai-install',[]]]) {
      const result=await launch(name,args)
      assert.equal(result.status,1)
      assert.match(result.errors[0],/已有一个安装流程/)
      assert.deepEqual(result.calls,['lock'])
    }
    for (const [arg,expected] of [['--check','check'],['--dry-run','plan']]) {
      assert.deepEqual((await launch('install',[arg])).calls,[expected])
    }
    // The owning workflow invokes module APIs directly, never a second CLI.
    const active=await launch('install',[],{asModule:true})
    assert.deepEqual(active.calls,['list','guard'])
  })
  const retry=await launch('install')
  assert.deepEqual(retry,{calls:['lock','list','guard'],errors:[],status:0})
}
test('all mutating standalone CLI modes contend with the one-click owner',()=>collision(false))
test('Windows local pipe is shared with standalone CLI modes and released on completion',
  {skip:process.platform!=='win32'},()=>collision(true))

test('AI holds the checkout through asynchronous model import and checks state again before shutdown',async()=>{
  const {exclusive,launch}=fixture()
  const result=await launch('ai-install',[],{interrupt:true,duringImport:async()=>{
    await assert.rejects(exclusive(()=>assert.fail('second owner')),/已有一个安装流程/)
    const second=await launch('ai-install')
    assert.deepEqual(second.calls,['lock'])
    assert.equal(second.status,1)
  }})
  assert.equal(result.status,1)
  const final=result.calls.at(-1)
  assert.ok(result.calls.includes('import'))
  const end=final.indexOf('scontrol shutdown')
  const guard=final.slice(final.indexOf('squeue -ah'),end)
  assert.ok(end>0 && guard.startsWith('squeue -ah'))
  for(const marker of ['/root/.hpc-campus-lab-installing','/etc/hpc-ai/enabled','/etc/hpc-ai/accounts.ready']){
    assert.ok(guard.includes('-e '+marker))
    assert.ok(guard.includes('-L '+marker))
  }
  assert.ok(guard.includes('cat /run/hpc-lab/keeper'))
  assert.equal((await launch('install')).status,0)
})

test('unexpected GPU command-line flags never enter the guest or start a download',async()=>{
  const {launch}=fixture()
  const result=await launch('ai-install',['--dry-run'])
  assert.equal(result.status,1)
  assert.deepEqual(result.calls,['lock'])
  assert.match(result.errors[0],/不接受参数/)
})
