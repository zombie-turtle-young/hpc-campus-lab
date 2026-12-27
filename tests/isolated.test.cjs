'use strict'
// Exercise the CLI against a disposable set of synthetic files. No command is
// sent to the OS. Both registry output and WSL responses come from this fixture.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const win = path.win32
const source = fs.readFileSync(require.resolve('../tools/instance.cjs'),'utf8')
const primary = 'HPC-Lab'
const secondary = 'HPC-Lab-ReleaseTest'
const drive = 'Q:' + win.sep
const root = win.join(drive,'教学 资料','公开版')
const home = win.join(root,'HPC-Lab')
const instance = win.join(home,'instance')
const profile = win.join(home,'profile.json')
const site = win.join(root,'科研集群学习站')
const copy = win.join(home,'课程')
const existing = win.join(drive,'另一份资料','HPC-Lab','instance')
const pages = ['index.html','reading.html','assets/app.js','assets/catalog.js','assets/reading.js',
  'assets/site.css','assets/lessons.js','实验环境/platform/guide.html']
const record = (DistributionName,BasePath) => ({DistributionName,BasePath})

function fixture(t) {
  const parent = fs.realpathSync(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(parent,'hpc-isolated-'))
  t.after(()=>{
    const verified = fs.realpathSync(dir)
    assert.equal(path.dirname(verified),parent)
    assert.match(path.basename(verified),/^hpc-isolated-[a-z0-9]+$/i)
    fs.rmSync(verified,{recursive:true,force:true})
  })
  // Map a fake Windows drive to our own temp folder on Windows and Linux.
  function file(name) {
    const rel = win.relative(root,name)
    assert.ok(!win.isAbsolute(rel) && !rel.split(win.sep).includes('..'),'fixture path escaped')
    return path.join(dir,...rel.split(win.sep))
  }
  function write(name,text) {
    fs.mkdirSync(path.dirname(file(name)),{recursive:true})
    fs.writeFileSync(file(name),text)
  }
  const read = name => fs.readFileSync(file(name),'utf8')
  const exists = name => fs.existsSync(file(name))
  for (const page of pages) {
    write(win.join(site,page),'<title>课程</title> '+page+' http://127.0.0.1:18746/ http://127.0.0.1:18744/ 127.0.0.1:18747\n')
  }
  write(win.join(site,'实验环境','unpublished.txt'),'private synthetic material')
  const links = new Set(),hardlinks = new Set()
  const vfs = {
    lstatSync(name,opts) {
      const st = fs.lstatSync(file(name),opts)
      if (st && links.has(name)) st.isSymbolicLink=()=>true
      if (st && hardlinks.has(name)) st.nlink=2
      return st
    }
  }
  for (const method of ['readFileSync','writeFileSync','mkdirSync','readdirSync','existsSync']) {
    vfs[method]=(name,...args)=>fs[method](file(name),...args)
  }
  const rows = [], registry = [], guests = []
  const mockProcess = {spawnSync(bin,args,opts) {
    if (bin===win.join(drive,'Windows','System32','wsl.exe')) {
      assert.equal(opts.shell,false)
      guests.push([...args])
      return {status:0}
    }
    assert.equal(bin,win.join(drive,'Windows','System32','WindowsPowerShell','v1.0','powershell.exe'))
    assert.equal(opts.shell,false)
    assert.equal(opts.encoding,'utf8')
    const query=args.at(-1)
    assert.match(query,/CurrentUser\.OpenSubKey\(.*\\Lxss', \$false\)/)
    assert.match(query,/GetValue\('DistributionName'\)/)
    assert.match(query,/GetValue\('BasePath'\)/)
    assert.doesNotMatch(query,/SetValue|DeleteValue|CreateSubKey|DeleteSubKey|Set-Item|Remove-Item/i)
    registry.push(query)
    return {status:0,stdout:JSON.stringify(rows)}
  }}
  function load(action) {
    const module = {exports:{}}, errors = [], messages = []
    const process = {platform:'win32',arch:'x64',env:{SystemRoot:win.join(drive,'Windows')},
      argv:['node','instance.cjs',action]}
    const stub = id => {
      if (id==='node:path') return win
      if (id==='node:fs') return vfs
      if (id==='node:child_process') return mockProcess
      assert.fail('unexpected dependency '+id)
    }
    if (action!==undefined) stub.main=module
    vm.runInNewContext(source,{process,module,__dirname:win.join(root,'tools'),require:stub,
      console:{log:s=>messages.push(s),error:s=>errors.push(s)}})
    return {api:module.exports,status:process.exitCode||0,errors,messages}
  }
  return {load,write,read,exists,rows,registry,guests,links,hardlinks,
    mkdir:name=>fs.mkdirSync(file(name),{recursive:true})}
}

test('isolated CLI writes only its own profile and course copy, preserving synthetic user data',t=>{
  const f=fixture(t)
  const notes=win.join(home,'个人记录','notes.txt')
  const bill=win.join(home,'AI账单','summary.txt')
  f.write(notes,'preserve notes')
  f.write(bill,'preserve account history')
  f.rows.push(record(primary,existing))
  const old=f.load().api
  assert.equal(old.distro,primary)
  assert.equal(old.isolated,false)
  assert.deepEqual([old.portalPort,old.webUIPort,old.grafanaPort],[18746,18744,18747])
  const before=pages.map(name=>f.read(win.join(site,name)))
  const cli=f.load('--select-isolated')
  assert.equal(cli.status,0,cli.errors.join(' '))
  assert.deepEqual(JSON.parse(f.read(profile)),{version:1,distro:secondary})
  const selected=f.load().api
  assert.equal(selected.distro,secondary)
  assert.equal(selected.isolated,true)
  assert.equal(selected.instanceDir,instance)
  assert.deepEqual([selected.portalPort,selected.webUIPort,selected.grafanaPort],[28746,28744,28747])
  assert.throws(()=>old.checkedWSL(),/配置已变化/)
  assert.ok(!f.exists(win.join(copy,'实验环境','unpublished.txt')))
  for (const [i,name] of pages.entries()) {
    const dest=f.read(win.join(copy,name))
    assert.equal(f.read(win.join(site,name)),before[i])
    for (const port of [28746,28747]) assert.ok(dest.includes('127.0.0.1:'+port),name)
    assert.ok(dest.includes('http://localhost:28744/'),name)
    assert.doesNotMatch(dest,/127\.0\.0\.1:28744\b/,name)
    assert.doesNotMatch(dest,/:1874[467]\b/)
  }
  assert.equal(f.read(notes),'preserve notes')
  assert.equal(f.read(bill),'preserve account history')
  assert.equal(f.guests.length,0)
  assert.equal(f.registry.length,1)
})

test('regenerating the real G04 link replaces the old IP alias only in the isolated course',t=>{
  const f=fixture(t)
  const app=win.join(site,'assets','app.js')
  const installed=win.join(copy,'assets','app.js')
  const template=fs.readFileSync(path.resolve(__dirname,'../科研集群学习站/assets/app.js'),'utf8')
  f.write(app,template)
  f.load().api.selectIsolated()
  f.write(installed,template.replaceAll('18744','28744'))
  f.load().api.selectIsolated()
  assert.equal(f.read(app),template)
  assert.ok(f.read(installed).includes('http://localhost:28744/'))
  assert.doesNotMatch(f.read(installed),/127\.0\.0\.1:28744\b|:18744\b/)
  assert.equal(f.guests.length,0)
})

test('default instance and Windows aliases cannot be rebound to another profile',t=>{
  const f=fixture(t)
  const variants=[instance,'\\\\?\\'+instance,'\\??\\'+instance,instance.toUpperCase()+'\\',
    instance.replaceAll('\\','/'),home+'\\临时\\..\\instance']
  for (const alias of variants) {
    f.rows.splice(0,f.rows.length,record(primary.toUpperCase(),alias))
    const api=f.load().api
    assert.doesNotThrow(()=>api.assertInstance())
    assert.throws(()=>api.selectIsolated(),/已绑定/)
    assert.ok(!f.exists(profile))
    assert.ok(!f.exists(copy))
  }
  f.rows.length=0
  f.write(win.join(instance,'keep.txt'),'existing disk data')
  assert.equal(f.load('--select-isolated').status,1)
  assert.equal(f.read(win.join(instance,'keep.txt')),'existing disk data')
  assert.ok(!f.exists(profile))
  assert.equal(f.guests.length,0)
})

test('a different checkout or duplicate registration with the same isolated name stops selection',t=>{
  const f=fixture(t)
  f.rows.push(record(primary,existing),record(secondary.toLowerCase(),existing+'-two'))
  assert.equal(f.load('--select-isolated').status,1)
  assert.ok(!f.exists(profile))
  f.rows.pop()
  f.load().api.selectIsolated()
  const saved=f.read(profile)
  f.rows.push(record(secondary,instance),record(secondary.toUpperCase(),existing+'-other'))
  const selected=f.load().api
  assert.throws(()=>selected.selectIsolated())
  assert.throws(()=>selected.checkedWSL())
  assert.equal(f.load('shell').status,1)
  assert.equal(f.read(profile),saved)
  assert.equal(f.guests.length,0)
})

test('first selection refuses a nonempty course folder before writing the profile or any page',t=>{
  const f=fixture(t)
  const custom=win.join(copy,'index.html')
  const notes=win.join(copy,'笔记','交接记录.txt')
  f.write(custom,'existing course landing page')
  f.write(notes,'private notes')
  f.rows.push(record(primary,existing))
  const before=JSON.stringify(f.rows)
  const result=f.load('--select-isolated')
  assert.equal(result.status,1)
  assert.match(result.errors[0],/课程目录/)
  assert.ok(!f.exists(profile))
  assert.ok(!f.exists(win.join(copy,'assets')))
  assert.ok(!f.exists(win.join(copy,'reading.html')))
  assert.equal(f.read(custom),'existing course landing page')
  assert.equal(f.read(notes),'private notes')
  assert.equal(JSON.stringify(f.rows),before)
  assert.equal(f.guests.length,0)
})

test('an empty course destination is usable and does not affect user files alongside it',t=>{
  const f=fixture(t)
  f.mkdir(copy)
  const note=win.join(home,'本地记录.txt')
  f.write(note,'keep me')
  assert.equal(f.load('--select-isolated').status,0)
  assert.equal(f.load().api.distro,secondary)
  assert.match(f.read(win.join(copy,'index.html')),/:28746/)
  assert.equal(f.read(note),'keep me')
  assert.equal(f.guests.length,0)
})

test('a default registration pointing into an isolated checkout blocks refresh and all guest actions',t=>{
  const f=fixture(t)
  f.load().api.selectIsolated()
  const saved=f.read(profile)
  const page=win.join(copy,'index.html')
  f.write(page,'do not refresh this file')
  const selected=f.load().api
  // The normal name may incorrectly be the only registered instance or may
  // share a directory with another entry under an equivalent Windows path.
  for (const alias of ['\\\\?\\'+instance.toUpperCase()+'\\',home+'\\暂存\\..\\instance']) {
    for (const alsoSelected of [false,true]) {
      f.rows.splice(0,f.rows.length,record(primary.toLowerCase(),alias))
      if (alsoSelected) f.rows.push(record(secondary,instance))
      const before=JSON.stringify(f.rows)
      assert.throws(()=>selected.assertInstance({missing:!alsoSelected}),/拒绝/)
      assert.throws(()=>selected.selectIsolated(),/拒绝/)
      assert.equal(f.load('--select-isolated').status,1)
      assert.equal(f.load('shell').status,1)
      assert.equal(f.read(profile),saved)
      assert.equal(f.read(page),'do not refresh this file')
      assert.equal(JSON.stringify(f.rows),before)
    }
  }
  assert.equal(f.guests.length,0)
})

test('the default profile rejects a competing isolated path even before an import',t=>{
  const f=fixture(t)
  const api=f.load().api
  f.rows.push(record(secondary.toUpperCase(),instance.replaceAll('\\','/')))
  assert.throws(()=>api.assertInstance({missing:true}),/拒绝/)
  f.rows.push(record(primary,instance))
  assert.throws(()=>api.checkedWSL(),/拒绝/)
  assert.equal(f.load('status').status,1)
  assert.ok(!f.exists(profile))
  assert.equal(f.guests.length,0)
})

test('default WebUI account viewer and course keep their original browser host',t=>{
  const f=fixture(t)
  f.mkdir(instance)
  f.rows.push(record(primary,instance))
  const result=f.load('ai-accounts')
  assert.equal(result.status,0)
  assert.deepEqual(result.messages,['http://127.0.0.1:18744'])
  const app=fs.readFileSync(path.resolve(__dirname,'../科研集群学习站/assets/app.js'),'utf8')
  assert.ok(app.includes('http://127.0.0.1:18744/'))
})

test('registered isolated copy accepts equivalent path spelling and never targets the old distro',t=>{
  const f=fixture(t)
  f.rows.push(record(primary,existing))
  f.load().api.selectIsolated()
  f.mkdir(instance)
  f.rows.push(record(secondary.toLowerCase(),'\\\\?\\'+instance.toUpperCase()+'\\'))
  const selected=f.load().api
  assert.doesNotThrow(()=>selected.selectIsolated())
  assert.throws(()=>selected.assertInstance({missing:true}))
  for (const action of ['check','status','shell','ai-accounts']) {
    const result=f.load(action)
    assert.equal(result.status,0)
    assert.deepEqual(f.guests.at(-1).slice(0,7),['-d',secondary,'-u','root','--cd','/','--exec'])
    if (action==='ai-accounts') assert.deepEqual(result.messages,['http://localhost:28744'])
    else assert.equal(f.guests.at(-1).at(-1),action)
  }
  f.rows[1]=record(secondary,existing)
  assert.equal(f.load('check').status,1)
  assert.equal(f.guests.length,4)
})

test('malformed profile, mismatched version and directory aliases are never silently adopted',t=>{
  const f=fixture(t)
  for (const data of ['{',JSON.stringify({version:2,distro:secondary}),JSON.stringify({version:1,distro:primary})]) {
    f.write(profile,data)
    assert.throws(()=>f.load('--select-isolated'))
    assert.equal(f.read(profile),data)
  }
  f.write(profile,JSON.stringify({version:1,distro:secondary}))
  for (const dir of [home,profile]) {
    f.links.add(dir)
    assert.throws(()=>f.load(),/链接/)
    f.links.clear()
  }
  assert.equal(f.registry.length,0)
  assert.equal(f.guests.length,0)
})

test('refuse a junction in the course destination or a file shared by multiple links',t=>{
  const f=fixture(t)
  f.load().api.selectIsolated()
  const selected=f.load().api
  const dest=win.join(copy,'assets','lessons.js')
  f.write(dest,'preserve linked content')
  f.links.add(win.join(copy,'assets'))
  assert.throws(()=>selected.selectIsolated(),/链接/)
  f.links.clear()
  f.hardlinks.add(dest)
  assert.throws(()=>selected.selectIsolated(),/链接/)
  assert.equal(f.read(dest),'preserve linked content')
  assert.equal(f.guests.length,0)
})

test('Windows batch launchers delegate to Node without embedding a distro name or service port',()=>{
  const dir=path.resolve(__dirname,'../科研集群学习站')
  const expected={'Shell.cmd':'shell','Logs.cmd':'status','Check.cmd':'check','AI-Accounts.cmd':'ai-accounts'}
  const scripts=fs.readdirSync(dir).filter(name=>/\.cmd$/i.test(name))
  for (const name of Object.keys(expected)) assert.ok(scripts.includes(name))
  for (const name of [...scripts,'../Install.cmd']) {
    const script=fs.readFileSync(path.join(dir,name),'utf8')
    assert.doesNotMatch(script,/\bwsl(?:\.exe)?"?\s+(?:-|\/)|\b[12]874[467]\b|(?:--distribution|-d|distro=)\s*"?HPC-Lab/i,name)
    assert.match(script,/\.cjs\b/i,name)
    assert.match(script,/runtime[\\/]node\.exe/i,'portable Node missing in '+name)
    if (expected[name]) assert.match(script,new RegExp('instance\\.cjs"?\\s+'+expected[name]+'\\b','i'),name)
  }
})

test('course batch launchers scope UTF-8 and keep the Node exit code across pause and cleanup',()=>{
  const dir=path.resolve(__dirname,'../科研集群学习站')
  for (const name of fs.readdirSync(dir).filter(file=>/\.cmd$/i.test(file))) {
    const script=fs.readFileSync(path.join(dir,name),'utf8').replaceAll('\r','')
    assert.match(script,/^@echo off\nsetlocal EnableExtensions DisableDelayedExpansion\nset "WSL_UTF8=1"\n/i,name)
    assert.match(script,/pushd "%~dp0" \|\| \([\s\S]*?exit \/b 1\n\)/i,name)
    // Keep a blank line after UTF-8 notices. Some cmd.exe builds skip the next executable name.
    assert.doesNotMatch(script,/^echo [^\n]*[^\x00-\x7f][^\n]*\nnode\.exe /im,name)
    assert.match(script,/^node\.exe "[^\n]+"\s*[^\n]*\nset "labResult=%ERRORLEVEL%"\n(?::finish\n)?popd\n/m,name)
    assert.match(script,/popd\n(?:if not "%labResult%"=="0" )?pause\n(?:cls\n)?if defined labCodePage chcp %labCodePage% >nul\nendlocal & exit \/b %labResult%\n?$/,name)
    if (name==='AI-Bill.cmd') {
      assert.match(script,/ai-bill\.cjs" "%~1"$/m)
      assert.doesNotMatch(script,/%\*|%[1-9]/)
    }
  }
})
