'use strict'
// Exercise launch.cjs without a real guest, web request, account, browser or timer.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const source=fs.readFileSync(path.join(__dirname,'../科研集群学习站/实验环境/platform/launch.cjs'),'utf8')
const id='a1'.repeat(16)

async function launch(mode,{port=28746,receipt='PORTAL_ALIVE '+id,health={ok:true,launch_id:id},
                            accountFailure=false,stale=false,networkDelay=false}={}){
  const mod={exports:{}}
  const proc={argv:['node.exe','launch.cjs',mode],env:{},pid:123,execPath:'node.exe'}
  const distro=port===28746?'HPC-Lab-ReleaseTest':'HPC-Lab'
  const run=[],opened=[],probes=[],logs=[],errors=[]
  let checks=0,script=''
  const api={distro,portalPort:port,checkedWSL:()=> 'mock-WSL',assertInstance(){
    if(++checks>1&&stale)throw Error('profile changed')
  }}
  const child={
    execFileSync(file){assert.equal(file,'tar.exe');return Buffer.alloc(0)},
    spawnSync(file,args){
      assert.equal(file,'mock-WSL')
      assert.deepEqual(Array.from(args.slice(0,7)),['-d',distro,'-u','root','--cd','/','--exec'])
      if (args[7]==='python3'){
        run.push('accounts')
        return {status:accountFailure?1:0,stdout:'SYNTHETIC_VIEW',stderr:'SYNTHETIC_ERROR'}
      }
      assert.equal(args[7],'bash')
      script=args[9]
      run.push(args.at(-1))
      return {status:0,stdout:receipt+'\n'}
    },
    spawn(file,args){opened.push(args.at(-1));return {unref(){}}}
  }
  const stubs={'node:child_process':child,'node:path':path.win32,'node:fs':{existsSync:()=>true},
    '../../../tools/instance.cjs':api}
  const lookup=key=>{assert.ok(Object.hasOwn(stubs,key));return stubs[key]}
  lookup.main=mod
  const context={require:lookup,module:mod,process:proc,__dirname:'platform',
    console:{log:s=>logs.push(s),error:s=>errors.push(s)},setInterval(){},setTimeout:cb=>cb(),
    AbortSignal:{timeout:()=>({})},
    fetch:async(url,options)=>{
      probes.push([url,options])
      if(networkDelay&&probes.length===1)throw Error('not ready')
      return {ok:true,json:async()=>{if(health===null)throw Error('invalid JSON');return health}}
    }}
  await vm.runInNewContext(source,context)
  return {run,opened,probes,logs,errors,checks,script,status:proc.exitCode||0}
}

test('only a matching WSL receipt opens the requested local instance',async()=>{
  for(const port of [18746,28746]){
    const result=await launch('--open',{port,networkDelay:true})
    assert.equal(result.status,0)
    assert.equal(result.checks,2)
    assert.deepEqual(result.run,['--open'])
    assert.equal(result.opened.length,2)
    assert.ok(result.opened[0].includes('127.0.0.1:'+port))
    assert.equal(result.probes.length,2)
    for(const [url,opts] of result.probes){
      assert.equal(url,'http://127.0.0.1:'+port+'/api/health')
      assert.equal(opts.credentials,'omit')
      assert.equal(opts.redirect,'error')
      assert.equal(opts.cache,'no-store')
      assert.ok(!JSON.stringify(opts).includes(id))
    }
    assert.ok(!result.logs.join(' ').includes(id))
    assert.match(result.script,/stat -c %u:%a:%h.*0:600:1/)
    assert.match(result.script,/grep -azFxq "\$lib\/enroll.py" "\/proc\/\$owner\/cmdline"/)
    assert.match(result.script,/if \[\[ "\$1" = --refresh \|\| "\$1" = --stop \]\];then\s+kill -TERM/)
  }
})

test('legacy live services never restart automatically or open a browser',async()=>{
  for(const mode of ['--open','--start']){
    for(const receipt of ['PORTAL_ALIVE','PORTAL_UNVERIFIED','PORTAL_ALIVE short']){
      const result=await launch(mode,{receipt})
      assert.equal(result.status,1)
      assert.deepEqual(result.run,[mode])
      assert.deepEqual(result.opened,[])
      assert.deepEqual(result.probes,[])
      assert.match(result.errors[0],/runtime\\node\.exe.*launch\.cjs" --refresh/)
    }
  }
})

test('an unrelated endpoint or a changed registration cannot authorize browser launch',async()=>{
  for (const health of [{ok:true},{ok:1,launch_id:id},{ok:true,launch_id:'bc'.repeat(16)},null]){
    const result=await launch('--open',{health})
    assert.equal(result.status,1)
    assert.equal(result.probes.length,1)
    assert.deepEqual(result.run,['--open'])
    assert.deepEqual(result.opened,[])
    assert.match(result.errors[0],/勿输入账号或口令/)
  }
  const stale=await launch('--open',{stale:true})
  assert.equal(stale.status,1)
  assert.deepEqual(stale.opened,[])
})

test('explicit refresh and start return after the new service responds',async()=>{
  for(const mode of ['--refresh','--start']){
    const result=await launch(mode,{receipt:'LAB_READY\nPORTAL_STARTED '+id})
    assert.equal(result.status,0)
    assert.deepEqual(result.run,[mode])
    assert.equal(result.probes.length,1)
    assert.deepEqual(result.opened,[])
  }
})

test('stop and account display bypass HTTP, and a failed account read does not leak partial output',async()=>{
  const stopped=await launch('--stop',{receipt:'PORTAL_STOPPED'})
  assert.deepEqual(stopped.run,['--stop'])
  const shown=await launch('--accounts')
  assert.deepEqual(shown.run,['accounts'])
  assert.deepEqual(shown.logs,['SYNTHETIC_VIEW'])
  const failed=await launch('--accounts',{accountFailure:true})
  assert.equal(stopped.status,0)
  assert.equal(shown.status,0)
  assert.equal(failed.status,1)
  assert.doesNotMatch([...failed.logs,...failed.errors].join(' '),/SYNTHETIC_/)
  for(const result of [stopped,shown,failed]){
    assert.deepEqual(result.opened,[])
    assert.deepEqual(result.probes,[])
  }
})
