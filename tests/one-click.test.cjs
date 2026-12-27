'use strict'
// Guest, HTTP, Windows registry and installer processes always use doubles.
// One Windows test uses a disposable, local-only named pipe and no real files.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const vm = require('node:vm')
const installer = require('../tools/one-click.cjs')
const source = fs.readFileSync(require.resolve('../tools/one-click.cjs'),'utf8')
const GiB = 1024 ** 3
const profile = {distro:'Campus-Test',portalPort:27461,grafanaPort:27462,webUIPort:27463}
const ready = {ready:1,marker:0,busy:0,enabled:0,partial:0,gpu:6144}
const incomplete = {...ready,ready:0,marker:1,gpu:0}
const awaitingCheck = {...ready,marker:2}
const full = {...ready,enabled:1}

function scenario(args=[],overrides={}) {
  const events = [],messages = []
  const states = [...(overrides.states || [ready,full])]
  const free = overrides.free ?? 40*GiB
  const result = installer.workflow(installer.parse(args),{...profile,isolated:!!overrides.isolated},{
    host:()=>({exists:!!overrides.exists,gpu:6144,free}),
    inspect:()=>{events.push('inspect'); return states.shift() || assert.fail('unexpected guest inspection')},
    network:async groups=>{
      events.push('network '+groups.join('+'))
      if(overrides.offline || (overrides.aiOffline && groups.includes('ai'))) throw Error('offline')
    },
    base:resume=>events.push(resume?'resume':'base'),disk:()=>free,
    verify:async()=>{events.push('verify');if(overrides.checkError) throw Error('health failed')},
    gpu:()=>{events.push('gpu');if(overrides.gpuError) throw Error('partial installation')},
    waitAI:()=>{events.push('waitAI');if(overrides.pending) throw Error('services pending')},
    portal:()=>events.push('portal'),
    open:target=>events.push('open '+target.replaceAll('\\','/')),log:line=>messages.push(line)
  })
  return {events,result,messages}
}

test('reject contradictory options and unknown switches',()=>{
  for (const args of [['--base','--gpu'],['--dry-run','--check'],['--provision'],['--delete']]) {
    assert.throws(()=>installer.parse(args),/Install.cmd/)
  }
})

test('WSL table parsing supports localized UTF-16, names with a suffix, and rejects WSL 1',()=>{
  const data = Buffer.from('\ufeff  名称  状态  版本\r\n* Campus-Test-Old  正在运行  2\r\n  campus-test 已停止 2\r\n','utf16le')
  const table = installer.decode(data)
  assert.deepEqual(installer.wslInfo(table,profile.distro),{exists:true,hasWSL2:true})
  assert.equal(installer.wslInfo(table,'Campus').exists,false)
  assert.throws(()=>installer.wslInfo(' * Campus-Test Running 1',profile.distro),/WSL 2/)
  assert.throws(()=>installer.wslInfo('Campus-Test ???',profile.distro),/WSL 2/)
  assert.throws(()=>installer.wslInfo('Campus-Test Uninstalling 2',profile.distro),/变更/)
})

test('fresh install selects GPU only from guest evidence and opens the selected profile',async()=>{
  const gpu = scenario()
  await gpu.result
  assert.deepEqual(gpu.events,['network base+monitor','base','inspect','network ai','gpu','inspect','waitAI','portal',
    'open http://127.0.0.1:'+profile.portalPort+'/'])
  assert.match(gpu.messages.join(' '),/管理平台账号\.cmd/)
  assert.match(gpu.messages.join(' '),/AI-Accounts\.cmd/)
  for (const config of [{states:[{...ready,gpu:0}]},{states:[{...ready,gpu:4096}]},{free:16*GiB}]) {
    const basic = scenario([],config)
    await basic.result
    assert.equal(basic.events.includes('gpu'),false)
    assert.match(basic.events.at(-1),/科研集群学习站\/index\.html$/)
  }
})

test('fall back only before an optional AI install, never hide explicit failures',async()=>{
  for (const overrides of [{aiOffline:true},{states:[{...ready,busy:1}]},{exists:true,states:[{...full,gpu:0}]}]) {
    const demo = scenario([],overrides)
    await demo.result
    assert.match(demo.events.at(-1),/科研集群学习站\/index\.html$/)
    assert.ok(!demo.events.includes('gpu') && !demo.events.includes('portal'))
  }
  const explicit = scenario(['--gpu'],{aiOffline:true})
  await assert.rejects(explicit.result,/offline/)
  const partial = scenario([],{gpuError:true})
  await assert.rejects(partial.result,/partial installation/)
  assert.equal(partial.events.at(-1),'gpu')
  const unavailable = scenario(['--gpu'],{exists:true,states:[{...full,gpu:0}]})
  await assert.rejects(unavailable.result,/GPU/)
  assert.deepEqual(unavailable.events,['inspect'])
})

test('explicit base mode never starts GPU and isolated courses use the copied links',async()=>{
  const base = scenario(['--base'],{isolated:true})
  await base.result
  assert.match(base.events.pop(),/HPC-Lab\/课程\/index\.html$/)
  assert.deepEqual(base.events,['network base+monitor','base','inspect'])
  const silent = scenario(['--base','--no-open'])
  await silent.result
  assert.deepEqual(silent.events,base.events)
})

test('an existing base is reused without upgrading automatically, active work is preserved',async()=>{
  const base = scenario([],{exists:true,states:[{...ready,busy:1}]})
  await base.result
  assert.deepEqual(base.events.slice(0,-1),['inspect'])
  const current = scenario(['--no-open'],{exists:true,states:[full]})
  await current.result
  assert.deepEqual(current.events,['inspect','waitAI','portal'])
  const upgrade = scenario(['--gpu','--no-open'],{exists:true,states:[{...ready,gpu:4096},full]})
  await upgrade.result
  assert.deepEqual(upgrade.events,['inspect','network ai','gpu','inspect','waitAI','portal'])
  for (const state of [{...ready,busy:1},{...ready,partial:1},{...ready,gpu:0},{...ready,ready:0}]) {
    const denied = scenario(['--gpu'],{exists:true,states:[state]})
    await assert.rejects(denied.result)
    assert.deepEqual(denied.events,['inspect'])
  }
})

test('resume requires an installation marker twice and never imports a second instance',async()=>{
  const valid = scenario(['--resume','--base','--no-open'],{exists:true,states:[incomplete,incomplete,ready]})
  await valid.result
  assert.deepEqual(valid.events,['inspect','network monitor','inspect','resume','inspect'])
  for (const states of [[ready],[{...incomplete,busy:1}],[incomplete,ready],[incomplete,awaitingCheck],[incomplete,{...incomplete,busy:1}]]) {
    const invalid = scenario(['--resume'],{exists:true,states})
    await assert.rejects(invalid.result)
    assert.ok(!invalid.events.some(x=>['resume','base','gpu'].includes(x)))
  }
  await assert.rejects(scenario(['--resume']).result,/续装/)
})

test('no downloads after failed probes, and --check never enters a guest',async()=>{
  const blocked = scenario([],{offline:true})
  await assert.rejects(blocked.result,/offline/)
  assert.deepEqual(blocked.events,['network base+monitor'])
  const check = scenario(['--check'],{exists:true})
  await check.result
  assert.deepEqual(check.events,['network base+monitor+ai'])
})

test('automatic and requested health retries never reinstall, fetch dependencies or upgrade AI',async()=>{
  for (const args of [[],['--resume'],['--base'],['--resume','--base']]) {
    const retry=scenario([...args,'--no-open'],{exists:true,states:[awaitingCheck,ready],offline:true})
    await retry.result
    assert.deepEqual(retry.events,['inspect','verify','inspect'])
    assert.ok(retry.messages.some(line=>line.includes('双节点短作业')))
  }
  const open=scenario([],{exists:true,isolated:true,states:[awaitingCheck,ready]})
  await open.result
  assert.match(open.events.at(-1),/HPC-Lab\/课程\/index\.html$/)
  const gpu=scenario(['--gpu'],{exists:true,states:[awaitingCheck]})
  await assert.rejects(gpu.result,/--resume --base.*--gpu/)
  assert.deepEqual(gpu.events,['inspect'])
})

test('pending health is fail-closed on an occupied lab, missing components, failed check or stale marker',async()=>{
  for(const patch of [{busy:1},{ready:0},{partial:1},{enabled:1}]) {
    const blocked=scenario([],{exists:true,states:[{...awaitingCheck,...patch}]})
    await assert.rejects(blocked.result)
    assert.deepEqual(blocked.events,['inspect'])
  }
  const failed=scenario([],{exists:true,states:[awaitingCheck],checkError:true})
  await assert.rejects(failed.result,/health failed/)
  assert.deepEqual(failed.events,['inspect','verify'])
  for(const stale of [awaitingCheck,incomplete,{...ready,ready:0},full,{...ready,partial:1}]){
    const retry=scenario([],{exists:true,states:[awaitingCheck,stale]})
    await assert.rejects(retry.result,/验收/)
    assert.deepEqual(retry.events,['inspect','verify','inspect'])
    assert.ok(!retry.messages.some(line=>line.includes('环境已就绪')))
  }
  const fresh=scenario([],{states:[awaitingCheck]})
  await assert.rejects(fresh.result,/基础安装状态/)
  assert.deepEqual(fresh.events,['network base+monitor','base','inspect'])
})

// Drive the real command-line orchestration with no access to host processes.
function cli({conflict=false,available=40*GiB,hypervisor=true,compute=true,curlFails=false,isolated=true,
  quiet=profile.distro,verbose=profile.distro+' Running 2',status='默认版本: 2',version='内核版本: 6.6.87.2-1',
  absent=false,stale=false,selectorFailure=false,held=new Set(),directory,realDirectory,waitForProbe,
  nativePipe=false,pipeError,guestState='HPC_STATE 0 1 0 0 0 0',aiReply='HPC_AI_READY'}={}) {
  const events = [], landing=[], messages=[]
  const win=path.win32
  const checkout=directory||win.join('Q:'+win.sep,'科研 教学','实验 包')
  const node=win.join(checkout,'runtime','node.exe')
  const pipes=[]
  const mod = {exports:{}}
  const instance = {...profile,instanceDir:win.join(checkout,'instance'),isolated,
    assertInstance(opts){
      events.push('assert')
      if (opts) assert.equal(opts.missing,!quiet?.includes(profile.distro))
      if (conflict) throw Error('foreign 同名，请使用 Install.cmd --isolated')
      if (stale && !opts) throw Error('profile changed')
    },
    checkedWSL(){events.push('verified');return 'verified-wsl'}
  }
  const commands = {
    spawnSync(file,argv,opts) {
      const ok = (value,encoding='utf8') => value===null ? {status:1} : {status:0,stdout:Buffer.from(value,encoding)}
      assert.equal(opts.shell,false)
      if (file===node) {
        assert.equal(opts.cwd,checkout)
        assert.ok(argv[0].startsWith(checkout+win.sep))
        assert.ok(!['install.cjs','ai-install.cjs'].includes(win.basename(argv[0])),'a child CLI would lock twice')
        events.push(argv[1] || 'child')
        if (selectorFailure && argv[1]==='--select-isolated') return {status:1}
        return ok('')
      }
      if (file==='verified-wsl') {
        assert.equal(argv[1],profile.distro)
        if (argv.includes(installer.readyScript)) {
          assert.equal(argv.at(-1),profile.distro)
          events.push('waitAI')
          assert.ok(opts.timeout>0 && opts.timeout<=360000)
          return ok(aiReply)
        }
        events.push('inspect '+argv[1])
        const value=Array.isArray(guestState)?guestState.shift():guestState
        assert.ok(value,'unexpected extra guest inspection')
        return ok(value+'\n')
      }
      if (argv[0]==='--status') {events.push('status');return ok(status,'utf16le')}
      if (argv[0]==='--version') {events.push('version');return ok(version,'utf16le')}
      if (argv[0]==='--list') {
        assert.ok(['--quiet','--verbose'].includes(argv[1]))
        events.push(argv[1])
        return ok(argv[1]==='--quiet'?quiet:verbose,'utf16le')
      }
      if (file.endsWith('powershell.exe')) {
        if (opts.env.HPC_LANDING) {
          assert.ok(!argv.at(-1).includes(checkout))
          landing.push(opts.env.HPC_LANDING)
          return ok('')
        }
        assert.equal(opts.env.HPC_CHECKOUT,checkout)
        return ok(JSON.stringify({available,format:'NTFS',hypervisor,compute}))
      }
      if (file.endsWith('nvidia-smi.exe')) return ok('6144')
      assert.fail(file)
    },
    execFile(file,argv,options,callback) {
      assert.ok(file.endsWith('curl.exe'))
      assert.equal(options.shell,false)
      assert.ok(argv.includes('--head') && argv.includes('=https'))
      events.push('HEAD')
      const reply=()=>callback(curlFails?Error('network'):null,'200')
      if (waitForProbe) waitForProbe(reply)
      else reply()
    }
  }
  const mock = id => {
    if (id==='node:path') return win
    if (id==='node:child_process') return commands
    if (id==='node:crypto') return require('node:crypto')
    if (id==='node:fs') return {existsSync:file=>!file.endsWith('.fixture') && !(absent && file.endsWith('wsl.exe')),
      realpathSync:{native:dir=>{assert.equal(dir,checkout);return realDirectory||checkout}},
      lstatSync:()=>undefined,readdirSync:()=>[]}
    if (id==='node:net') return {createServer:(options,discard)=>{
      assert.equal(options.pauseOnConnect,true)
      const server=nativePipe?require('node:net').createServer(options,discard):null
      let fail, pipe
      return {
        once(event,callback){
          assert.equal(event,'error')
          fail=callback
          if (server) server.once(event,callback)
        },
        listen(config,callback){
          assert.equal(config.exclusive,true)
          assert.equal(config.port,undefined)
          assert.match(config.path,/^\\\\\.\\pipe\\hpc-campus-install-[0-9a-f]{64}$/)
          pipe=config.path
          pipes.push(pipe)
          events.push('lock')
          if (server) return server.listen(config,callback)
          if (pipeError || held.has(pipe)) return fail(Object.assign(Error(),{code:pipeError||'EADDRINUSE'}))
          held.add(pipe)
          let dropped=false
          discard({destroy:()=>{dropped=true}})
          assert.equal(dropped,true)
          callback()
        },
        close(callback){
          events.push('release')
          if (server) return server.close(callback)
          assert.ok(held.delete(pipe))
          callback()
        }
      }
    }}
    if (id==='./instance.cjs') {events.push('profile');return instance}
    if ([win.join(checkout,'科研集群学习站','实验环境','install.cjs'),win.join(checkout,'科研集群学习站','实验环境','ai-install.cjs')].includes(id)) {
      return {run:async args=>{
        assert.equal(events.filter(x=>x==='lock').length,events.filter(x=>x==='release').length+1)
        assert.ok(events.includes('profile'))
        await Promise.resolve()
        events.push(win.basename(id)==='ai-install.cjs'?'run-ai':args[0]||'run-base')
      }}
    }
    if (id==='./prepare-deps.cjs') return {
      prepareSync:opts=>{assert.equal(opts.dryRun,true);events.push('plan')},
      artifacts:()=>[{url:'https://example.org/no-request',size:1024,file:'asset.fixture'}]
    }
    assert.fail(id)
  }
  vm.runInNewContext(source,{module:mod,__dirname:win.join(checkout,'tools'),require:mock,
    console:{log:line=>messages.push(line)},URL,Buffer,process:{platform:'win32',arch:'x64',env:{SystemRoot:'Windows'},versions:{node:'18.20'},execPath:node}})
  return {main:mod.exports.main,events,landing,checkout,messages,pipes}
}

test('isolated selection runs before loading the profile, and dry-run has no side effects',async()=>{
  const selected=cli()
  await selected.main(['--isolated','--base','--no-open'])
  assert.deepEqual(selected.events,['lock','--select-isolated','profile','status','--quiet','assert','--verbose','verified',
    'inspect '+profile.distro,'release'])
  const plan=cli()
  await plan.main(['--isolated','--dry-run'])
  assert.deepEqual(plan.events,['plan'])
  await assert.rejects(plan.main(['--isolated','--check']))
  assert.deepEqual(plan.events,['plan'])
})

test('native workflow keeps health retry and GPU installers inside a single outer lock',async()=>{
  const retry=cli({guestState:['HPC_STATE 2 1 0 0 0 6144','HPC_STATE 0 1 0 0 0 6144']})
  await retry.main(['--resume','--no-open'])
  assert.deepEqual(retry.events,['lock','profile','status','--quiet','assert','--verbose','verified',
    'inspect '+profile.distro,'--verify-pending','verified','inspect '+profile.distro,'release'])
  const automatic=cli({quiet:'',guestState:['HPC_STATE 0 1 0 0 0 6144','HPC_STATE 0 1 1 0 0 6144']})
  await automatic.main(['--no-open'])
  assert.deepEqual(automatic.events.filter(s=>['lock','run-base','run-ai','verified','waitAI','--start','release'].includes(s)),
    ['lock','run-base','verified','run-ai','verified','verified','waitAI','--start','release'])
  const invalid=cli({guestState:'HPC_PROGRESS_INVALID'})
  await assert.rejects(invalid.main(['--resume']),/标记异常/)
  assert.ok(!invalid.events.some(s=>['HEAD','--resume','--verify-pending','run-base','run-ai'].includes(s)))
  const check=cli({guestState:'HPC_STATE 2 1 0 0 0 6144'})
  await check.main(['--resume','--check'])
  assert.ok(!check.events.some(s=>['verified','--verify-pending','run-base','lock'].includes(s)))
})

test('name collision, unavailable virtualization, disk shortage and network failure stop early',async()=>{
  for (const [config,reason] of [[{conflict:true},/foreign/],[{quiet:'',hypervisor:false},/虚拟机/],
    [{available:1},/缓存/],[{curlFails:true},/连接下载源/]]) {
    const fixture = cli(config)
    await assert.rejects(fixture.main(['--check']),reason)
    assert.ok(!fixture.events.includes('verified'))
    assert.ok(!fixture.events.includes('lock'))
  }
  const ok = cli()
  await ok.main(['--check'])
  assert.ok(ok.events.includes('HEAD'))
  assert.ok(!ok.events.includes('verified'))
})

test('a fresh WSL 2 host accepts an empty quiet list, skips verbose and preserves a Chinese ZIP path',async()=>{
  const app = cli({quiet:'',verbose:null,isolated:false})
  await app.main(['--base'])
  assert.ok(!app.events.includes('--verbose'))
  assert.ok(app.events.includes('version'))
  assert.ok(app.events.indexOf('run-base') > app.events.indexOf('HEAD'))
  assert.ok(app.events.indexOf('verified') > app.events.indexOf('run-base'))
  assert.deepEqual(app.landing,[path.win32.join(app.checkout,'科研集群学习站','index.html')])
})

test('WSL unavailable or uncertain inventory never starts an install or a network probe',async()=>{
  for (const [config,pattern] of [
    [{absent:true},/--install --no-distribution/],
    [{quiet:null,status:null},/WSL 发行版列表/],
    [{quiet:'',status:null,version:null},/状态或版本/],
    [{quiet:'',compute:false},/vmcompute/],
    [{verbose:null},/核对已注册/],
    [{verbose:'Other Stopped 2'},/列表正在变化/],
    [{verbose:profile.distro+' Running 1'},/WSL 2/]
  ]) {
    const app=cli(config)
    await assert.rejects(app.main(['--base']),pattern)
    assert.ok(!app.events.some(e=>['HEAD','verified','run-base'].includes(e)))
    assert.deepEqual(app.landing,[])
  }
})

test('unknown optional probes never block a healthy WSL platform',async()=>{
  for (const config of [{hypervisor:null,compute:null},{quiet:'',hypervisor:null,compute:null,version:'WSL 版本: 2.6.3.0'},
    {quiet:'Ubuntu',verbose:'Ubuntu Stopped 2',hypervisor:null,compute:true,status:null}]) {
    const app=cli(config)
    await app.main(['--check'])
    assert.ok(app.events.includes('HEAD'))
    assert.ok(!app.events.includes('verified'))
    if(config.version)assert.ok(app.messages.some(line=>line.includes('未读到明确的内核版本')))
  }
})

test('existing registration suggests isolation, selection failures and stale profiles do not open a browser',async()=>{
  const conflict=cli({conflict:true,isolated:false})
  await assert.rejects(conflict.main([]),e=>e.distroConflict && e.message.includes('--isolated'))
  assert.deepEqual(conflict.landing,[])
  for (const config of [{selectorFailure:true},{isolated:false},{stale:true}]) {
    const app=cli(config)
    await assert.rejects(app.main(['--isolated','--base']))
    assert.deepEqual(app.landing,[])
  }
  const app=cli()
  await app.main(['--isolated','--base'])
  assert.deepEqual(app.landing,[path.win32.join(app.checkout,'HPC-Lab','课程','index.html')])
})

async function concurrentInstall(nativePipe) {
  // Hold a fresh installation before the mocked installer can run.
  // The competing session must not even select its profile or inspect a guest.
  const held=new Set()
  const win=path.win32
  const directory=win.join('Q:'+win.sep,'教学 仓库','CampusLab-'+process.pid)
  let started,release
  const pending=new Promise(ok=>{started=ok})
  const gate=new Promise(ok=>{release=ok})
  const first=cli({directory,held,nativePipe,quiet:'',isolated:false,
    waitForProbe:reply=>{started();gate.then(reply)}})
  const active=first.main(['--base','--no-open'])
  try {
    await Promise.race([pending,active.then(()=>assert.fail('install did not wait for the fixture'))])
    for (const [args,realDirectory] of [
      [['--isolated','--gpu'],'\\\\?\\'+directory.toUpperCase()+'\\'],
      [['--resume'],directory+'\\子目录\\..'],
      [['--base'],directory.replaceAll('\\','/')],
      [[],directory]
    ]) {
      const second=cli({directory:directory+'-alias',realDirectory,held,nativePipe})
      await assert.rejects(second.main(args),/已有一个安装流程/)
      assert.deepEqual(second.events,['lock'])
      assert.deepEqual(first.pipes,second.pipes)
      assert.deepEqual(second.landing,[])
    }
    const other=cli({directory:directory+'-separate',held,nativePipe})
    await other.main(['--base','--no-open'])
    assert.notEqual(first.pipes[0],other.pipes[0])
    assert.ok(!first.events.includes('run-base'))
  } finally {
    release()
    await active
  }
  assert.equal(first.events.filter(e=>e==='run-base').length,1)
  assert.equal(first.events.at(-1),'release')
  const retry=cli({directory,held,nativePipe})
  await retry.main(['--base','--no-open'])
  assert.deepEqual(first.pipes,retry.pipes)
  assert.equal(held.size,0)
}

test('one lock per real checkout precedes isolated selection, resume, caches and imports',()=>concurrentInstall(false))
test('Windows local pipe rejects a second owner and releases the checkout for a retry',
  {skip:process.platform!=='win32'},()=>concurrentInstall(true))

test('Windows releases the named pipe after a process exits without closing its server',
  {skip:process.platform!=='win32'},async()=>{
    const directory=path.win32.join('Q:'+path.win32.sep,'退出回收 '+process.pid)
    const simulated=cli({directory})
    await simulated.main(['--base','--no-open'])
    const pipe=simulated.pipes[0]
    assert.match(pipe,/^\\\\\.\\pipe\\hpc-campus-install-[0-9a-f]{64}$/)
    const child=require('node:child_process').spawnSync(process.execPath,['-e',
      "require('node:net').createServer({pauseOnConnect:true},s=>s.destroy()).listen({path:process.argv[1],exclusive:true},()=>process.exit(0))",
      pipe],{windowsHide:true,shell:false,timeout:15000,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot}})
    assert.equal(child.status,0,child.error?.message || child.stderr)
    const retry=cli({directory,nativePipe:true})
    await retry.main(['--base','--no-open'])
    assert.equal(retry.pipes[0],pipe)
  })

test('no locks for help, read-only preflight or dry runs, and no insecure fallback on bind errors',async()=>{
  for (const args of [['--help'],['--dry-run'],['--isolated','--dry-run'],['--check']]) {
    const app=cli()
    await app.main(args)
    assert.deepEqual(app.pipes,[])
  }
  const denied=cli({pipeError:'EACCES'})
  await assert.rejects(denied.main(['--isolated']),/命名管道权限/)
  assert.deepEqual(denied.events,['lock'])
})

test('failed profile selection, registry guard and interrupted download always release the lock',async()=>{
  const held=new Set()
  for (const config of [{selectorFailure:true},{conflict:true},{quiet:'',curlFails:true}]) {
    const app=cli({held,...config})
    await assert.rejects(app.main(['--isolated']))
    assert.equal(app.events[0],'lock')
    assert.equal(app.events.at(-1),'release')
    assert.equal(held.size,0)
  }
})

test('AI enabled alone cannot launch the portal or open a browser',async()=>{
  for (const [reply,reason] of [['HPC_AI_PENDING accounts',/账号初始化/],['HPC_AI_PENDING services',/GPU 读数/],
    ['PASS gpu-status',/启动状态/],[null,/启动状态/]]) {
    const app=cli({guestState:'HPC_STATE 0 1 1 0 0 6144',aiReply:reply})
    await assert.rejects(app.main([]),error=>{
      assert.match(error.message,reason)
      for(const item of ['Logs.cmd','/var/log/hpc-ai/service.log','/var/log/hpc-ai/webui.log','--base']) {
        assert.ok(error.message.includes(item))
      }
      return true
    })
    assert.deepEqual(app.landing,[])
    assert.equal(app.events.at(-1),'release')
    assert.ok(!app.events.includes('--start') && !app.events.includes('child'))
    assert.ok(!app.messages.some(s=>s.includes('完整环境就绪')))
  }
  const fresh=scenario([],{pending:true})
  await assert.rejects(fresh.result,/services pending/)
  assert.equal(fresh.events.at(-1),'waitAI')
})

test('busy but healthy AI accepts read-only status checks, while --base skips the AI wait',async()=>{
  const guestState='HPC_STATE 0 1 1 0 1 6144'
  const busy=cli({guestState})
  await busy.main([])
  assert.deepEqual(busy.events.filter(e=>['waitAI','--start','child'].includes(e)),['waitAI','--start'])
  assert.deepEqual(busy.landing,['http://127.0.0.1:'+profile.portalPort+'/'])
  const base=cli({guestState,aiReply:null})
  await base.main(['--base'])
  assert.ok(!base.events.some(e=>['waitAI','--start','child'].includes(e)))
  assert.match(base.landing[0],/index\.html$/)
})

test('guest readiness is bounded, starts services first, and requires both WebUI and GPU evidence',()=>{
  const probe=installer.readyScript
  assert.ok(probe.indexOf('hpc-lab start')>0)
  assert.ok(probe.indexOf('hpc-lab start')<probe.indexOf('accounts.ready'))
  assert.match(probe,/cat \/etc\/hpc-ai\/accounts\.ready\)" = OK/)
  assert.match(probe,/SECONDS\+240/)
  assert.match(probe,/timeout 8 .*hpc-lab run/)
  assert.match(probe,/lab-gpu status/)
  assert.match(probe,/grep -Fxq 'PASS gpu-status'/)
  assert.doesNotMatch(probe,/\b(?:squeue|scontrol|sbatch|srun|scancel|shutdown|kill|drill|touch|install|unlink|rm)\b|accounts\.json/)
})

test('the PyPI preflight checks the same uv wheel as the Ubuntu installer', () => {
  const boot=fs.readFileSync(path.resolve(__dirname,
    '../科研集群学习站/实验环境/setup/ai/web-install.sh'),'utf8')
  const target=installer.downloads(['ai']).urls.get('files.pythonhosted.org')
  assert.match(target,/^https:\/\/files\.pythonhosted\.org\/packages\/[^ ]+\.whl$/)
  assert.ok(boot.replace(/'\s*'/g,'').includes(target))
})
