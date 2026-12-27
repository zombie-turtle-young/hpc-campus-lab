'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const os=require('node:os')
const {spawnSync}=require('node:child_process')
const installation=fs.readFileSync(require.resolve('../科研集群学习站/实验环境/install.cjs'),'utf8')
const {inspectScript}=require('../tools/one-click.cjs')
const distro='Campus-Mock'
const marker='/root/.hpc-campus-lab-installing'

// Never use a real WSL installation, registry, network request or Windows file.
function fixture({existing=true,pending=true,checkStatus=0,failedProbe=false}={}) {
  const commands=[],scripts=[]
  const mod={exports:{}}
  const result=(status=0,out='')=>({status,stdout:Buffer.from(out)})
  const guest={
    spawnSync(bin,args,opts) {
      if(args[0]==='--list')return result(0,existing?distro+'\n':'')
      if(args[0]==='--import'||args[0]==='--terminate'){
        assert.equal(args[1],distro)
        commands.push(args[0])
        return result()
      }
      if(bin.endsWith('tar.exe'))return result()
      assert.equal(bin,'bound-guest')
      assert.deepEqual(Array.from(args.slice(0,7)),['-d',distro,'-u','root','--cd','/','--exec'])
      if(args[8]==='-ec'){
        assert.deepEqual(Array.from(args.slice(-4)),['lab-health',distro,'/usr/local/sbin/hpc-lab','check'])
        scripts.push(args[9])
        commands.push('check')
        return result(checkStatus)
      }
      const body=opts.input?.toString()||''
      if(body)scripts.push(body)
      if(body.includes('echo HPC_CHECK_PENDING')){
        commands.push('probe')
        return result(failedProbe?1:0,pending?'HPC_CHECK_PENDING\n':'')
      }
      if(body.includes('bash /root/hpc-setup/provision.sh'))commands.push('provision')
      if(body.includes('bash /root/hpc-setup/packages.sh'))commands.push('packages')
      return result()
    }
  }
  const stub=id=>{
    if(id==='node:path')return path.win32
    if(id==='node:fs')return {statSync:()=>({isFile:()=>true}),accessSync(){},lstatSync:()=>undefined}
    if(id==='node:child_process')return guest
    if(id==='../../tools/instance.cjs')return {distro,assertInstance(){},checkedWSL:()=> 'bound-guest'}
    if(id==='../../tools/prepare-deps.cjs')return {
      artifacts:()=>[{file:'fixture.tar.gz'}],
      prepareSync:opts=>commands.push('cache '+opts.only)
    }
    if(id==='./monitor-install.cjs')return ()=>commands.push('monitor')
    assert.fail('unmocked dependency '+id)
  }
  vm.runInNewContext(installation,{module:mod,require:stub,__dirname:'fixture',Buffer,
    process:{platform:'win32',arch:'x64',env:{SystemRoot:'Windows'}}})
  return {commands,scripts,run:mod.exports.run}
}

test('provision publishes a pending marker before restart and the health command alone clears it',()=>{
  const f=fixture({existing:false,checkStatus:1})
  assert.throws(()=>f.run([]),/exit 1/)
  assert.deepEqual(f.commands,['cache base','--import','--terminate','packages','cache monitor','monitor',
    'provision','--terminate','check'])
  const create=f.scripts.find(s=>s.includes('touch '+marker))
  assert.match(create,/umask 077/)
  const publish=f.scripts.find(s=>s.includes('bash /root/hpc-setup/provision.sh'))
  assert.match(publish,/provision\.sh\n.*mktemp.*\nprintf 'check-pending\\n' > "\$tmp"\nmv -T "\$tmp" "\$marker"/)
  assert.ok(f.scripts.slice(0,-1).every(s=>!s.includes('unlink')))
  const verify=f.scripts.at(-1)
  assert.match(verify,/set -euo pipefail/)
  assert.match(verify,/squeue -ah[\s\S]*idle_shell\n[\s\S]*"\$@" 8>&-\n[\s\S]*unlink "\$marker"/)
  assert.match(verify,/flock -n 8/)
  assert.match(verify,/pgrep -x -u trainee bash/)
  assert.doesNotMatch(verify,/scancel|shutdown|--terminate|packages\.sh|provision\.sh/)
})

test('resume dispatches only the recorded stage and refuses ambiguous probes',()=>{
  for(const flag of ['--verify-pending','--resume']){
    for(const checkStatus of [0,1]){
      const f=fixture({checkStatus})
      if(checkStatus)assert.throws(()=>f.run([flag]),/exit 1/)
      else f.run([flag])
      assert.deepEqual(f.commands,flag==='--resume'?['probe','check']:['check'])
    }
  }
  const corrupt=fixture({failedProbe:true})
  assert.throws(()=>corrupt.run(['--resume']),/exit 1/)
  assert.deepEqual(corrupt.commands,['probe'])
  const legacy=fixture({pending:false})
  legacy.run(['--resume'])
  assert.deepEqual(legacy.commands,['probe','--terminate','packages','cache monitor','monitor','provision','--terminate','check'])
  for(const script of [inspectScript,legacy.scripts[0],legacy.scripts.at(-1)]){
    assert.ok(script.includes(marker))
    assert.match(script,/test ! -L/)
    assert.match(script,/stat -c %u:%h .* = 0:1/)
    assert.match(script,/printf 'check-pending\\n' \| cmp -s -/)
  }
})

// Linux CI also executes the actual shell decision logic. The fake lab, marker,
// and keeper command line live in one disposable directory. No service is used.
test('guest refuses invalid markers, queue errors and active sessions; clears only after a successful check',
  {skip:process.platform!=='linux'},t=>{
    const f=fixture()
    f.run(['--verify-pending'])
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hpc-health-'))
    const file=name=>path.join(dir,name)
    t.after(()=>{
      for(const name of ['progress','lab','cmdline','conf'])if(fs.existsSync(file(name)))fs.unlinkSync(file(name))
      fs.rmdirSync(dir)
    })
    fs.writeFileSync(file('lab'),'#!/bin/bash\necho "FIXTURE $1"\nif [ "$1" = check ]; then exit "$CHECK"; fi\n',{mode:0o700})
    fs.writeFileSync(file('cmdline'),'_inside\0./lab\0')
    fs.writeFileSync(file('conf'),'synthetic')
    const script=f.scripts[0].replaceAll(marker,'./progress')
      .replaceAll('= 0:1','= '+process.getuid()+':1')
      .replace('/etc/slurm/slurm.conf','./conf')
      .replace('pid=$(cat /run/hpc-lab/keeper)',()=> 'pid=$$')
      .replaceAll('/proc/$pid/cmdline','./cmdline')
    assert.doesNotMatch(script,/\/root\/|\/etc\/|\/run\//)
    const mocks='pgrep(){ return "$SHELL_STATUS"; }\ntimeout(){ printf "%s" "$JOBS"; return "$QUEUE"; }\n'
    const run=env=>spawnSync('/bin/bash',['--noprofile','--norc','-ec',mocks+script,'lab-health',distro,'./lab','check'],
      {cwd:dir,encoding:'utf8',timeout:4000,env:{PATH:'/usr/bin:/bin',WSL_DISTRO_NAME:distro,
        SHELL_STATUS:'1',JOBS:'',QUEUE:'0',CHECK:'0',...env}})
    const valid='check-pending\n'
    for(const [data,env] of [['',{}],['check-pending',{}],['check-pending\n\n',{}],['check-pending\0\n',{}],
      [valid,{WSL_DISTRO_NAME:'foreign'}],[valid,{SHELL_STATUS:'0'}],[valid,{SHELL_STATUS:'2'}],
      [valid,{QUEUE:'1'}],[valid,{JOBS:'42 RUNNING'}],[valid,{CHECK:'1'}]]){
      fs.writeFileSync(file('progress'),data)
      const result=run(env)
      assert.ok(result.status>0,result.stderr)
      assert.equal(result.stdout.includes('FIXTURE check'),env.CHECK==='1',result.stderr)
      assert.equal(fs.readFileSync(file('progress'),'utf8'),data)
    }
    const done=run({})
    assert.equal(done.status,0,done.stderr)
    assert.match(done.stdout,/FIXTURE check/)
    assert.ok(!fs.existsSync(file('progress')))
  })
