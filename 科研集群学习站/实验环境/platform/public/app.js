'use strict'
;(()=>{
const $=s=>document.querySelector(s), el=id=>document.getElementById(id)
const form=el('signForm'),modal=el('modal'),workspace=el('workspace'),content=el('content')
const roles={admin:'管理员',leader:'课题组负责人',user:'普通用户'}
const groups={brain:'脑组',signal:'信号组'}, kinds={cpu:'CPU 计算',gpu:'GPU 检查',ai:'大模型推理'}
const resources={cpu:'CPU 核数',storage:'存储空间（MiB）',tokens:'月度 token',gpu:'GPU 与 AI 提交'}
const types={account:'账号开通',accelerator:'GPU 与 AI 权限',quota:'组额度调整'}
const pages={
 overview:['资源总览','overview','查看节点分配、服务状态和课题组额度。'],
 jobs:['作业调度','tasks','提交教学作业，按 Slurm 作业号跟踪进度和查看输出。'],
 storage:['存储与配额','drive','浏览课题组的 NFS 共享目录，使用合成文件练习备份与恢复。'],
 billing:['用量账单','invoice','按 UTC 月份复核教学费用，导出当前可见范围的 CSV。'],
 members:['账号与权限','people','检查平台角色、Linux 账号和 GPU 与 AI 使用权限。'],
 requests:['申请与审批','check','查看申请进度、审批意见和处理结果。'],
 audit:['审计日志','history','按账号、操作和课题组查阅可见的操作记录。']
}
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const txt=v=>v==null||v===''?'—':esc(v)
const valid=n=>typeof n==='number'&&Number.isFinite(n)||typeof n==='string'&&n.trim()!==''&&Number.isFinite(Number(n))
const num=(n,d=0)=>valid(n)?Number(n).toLocaleString('zh-CN',{maximumFractionDigits:d}):'—'
const money=n=>valid(n)?'¥'+Number(n).toLocaleString('zh-CN',{minimumFractionDigits:6,maximumFractionDigits:9}):'—'
const groupName=g=>groups[g]?groups[g]+' · '+g:txt(g)
const date=v=>typeof v==='number'?new Date(v<1e12?v*1000:v).toISOString().slice(0,19).replace('T',' ')+' UTC':txt(v)
const icon=n=>`<svg class="icon" aria-hidden="true"><use href="#${n}"/></svg>`
const badge=(s,t='')=>`<span class="tag ${t}"><i class="dot"></i>${esc(s)}</span>`
const act=(a,s,id='',cls='link',i='')=>`<button type="button" data-act="${a}" data-id="${esc(id)}" class="${cls}">${i?icon(i):''}${esc(s)}</button>`
const actions=(...s)=>`<div class="actions">${s.join('')}</div>`
const opts=(dict,v)=>Object.entries(dict).map(([k,t])=>`<option value="${esc(k)}"${String(v)===k?' selected':''}>${esc(t)}</option>`).join('')
const panel=(title,inside,tools='',foot='')=>`<section class="panel"><div class="panelHead"><h2>${esc(title)}</h2>${tools}</div>${inside}${foot?`<div class="footnote">${esc(foot)}</div>`:''}</section>`
const pad=s=>`<div class="pad">${s}</div>`
const empty=(s,i='node')=>`<div class="empty">${icon(i)}${esc(s)}</div>`
const table=(heads,rows,nothing='没有可显示的记录',foot='')=>rows.length?`<div class="tableWrap" tabindex="0"><table><thead><tr>${heads.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>${foot?'<tfoot>'+foot+'</tfoot>':''}</table></div>`:empty(nothing)
const tr=(...cells)=>'<tr>'+cells.map(s=>'<td>'+s+'</td>').join('')+'</tr>'
const facts=entries=>`<dl class="facts">${entries.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`
const stat=(label,i,value,sub)=>`<div class="panel stat"><div class="between">${esc(label)}${icon(i)}</div><strong class="${String(value).startsWith('¥')?'price':''}">${value}</strong><small>${esc(sub)}</small></div>`
const meter=(label,v,total,unit,d=0)=>{
 const pct=valid(v)&&valid(total)&&+total>0?Math.min(100,Math.max(0,+v/+total*100)):null
 return `<div class="meter"><div class="between"><b>${esc(label)}</b><span>${num(v,d)} / ${num(total,d)} ${unit}</span></div>${pct==null?'':`<progress class="${pct>=85?'high':''}" aria-label="${esc(label)}" value="${pct}" max="100"></progress>`}</div>`
}
const field=(key,name,control,hint='')=>`<div class="field"><label for="f-${key}">${esc(name)}</label>${control.replace('/@/',`id="f-${key}" name="${key}"`)}${hint?'<small>'+esc(hint)+'</small>':''}</div>`
const select=(k,name,list,current,hint='')=>field(k,name,`<select /@/ required>${opts(list,current)}</select>`,hint)
const input=(k,name,attrs='',hint='')=>field(k,name,`<input /@/ required ${attrs}>`,hint)
const area=(k,name,n=160)=>field(k,name,`<textarea /@/ required maxlength="${n}" placeholder="最多 ${n} 个字符"></textarea>`)
const explain=s=>`<p class="explain">${esc(s)}</p>`
const pass=(k,name)=>input(k,name,'type="password" required minlength="12" maxlength="72" autocomplete="new-password"','12 至 72 个字符，请勿使用其他平台的真实密码。')
let me=null,csrf='',page='overview',generation=0,month=new Date().toISOString().slice(0,7)
let group='',scope='',delegate='',storeMode='list',jobFilter='all',records=[],accounts=[],overview=null,noticeTimer,dialogSubmit=null
const admin=()=>me?.role==='admin',leader=()=>me?.role==='leader'
const accelButton=()=>me?.role==='user'&&!me.accelerator?act('accelerator','申请加速权限','','primary','plus'):''
const roleScope=()=>admin()?'全部课题组':leader()?groupName(me.group):'本人'
const rows=data=>{if(!Array.isArray(data?.items))throw Error('接口未返回有效的记录列表。');return data.items}
const hideError=id=>{el(id).hidden=true;el(id).textContent=''}
function error(id,s){el(id).textContent=s;el(id).hidden=false}
function notify(s,bad=false){
 clearTimeout(noticeTimer)
 const x=el('notice');x.classList.toggle('bad',bad);x.textContent=s;x.hidden=false
 noticeTimer=setTimeout(()=>x.hidden=true,5800)
}
function closeNav(){
 workspace.classList.remove('expanded')
 el('menuButton').setAttribute('aria-expanded','false')
}
function signout(message=''){
 ++generation;csrf='';me=null;accounts=[];records=[];overview=null;delegate='';group='';scope='';jobFilter='all';storeMode='list'
 closeNav();if(modal.open)modal.close();modal.innerHTML='';dialogSubmit=null
 workspace.hidden=true;el('signin').hidden=false
 for(const key of ['content','navigation','identity','tools','notice','pageError'])el(key).replaceChildren()
 el('notice').hidden=true
 form.reset();el('loginPassword').type='password';el('showPass').setAttribute('aria-pressed','false')
 hideError('loginError');if(message)error('loginError',message)
 el('showPass').setAttribute('aria-label','显示密码')
 document.title='账号登录 · HPC-Lab'
}
async function request(path,data,asCSV=false){
 const key=csrf
 const options={method:data===undefined?'GET':'POST',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Accept:asCSV?'text/csv':'application/json'}}
 if(data!==undefined){
  options.headers['Content-Type']='application/json';options.headers['X-Portal']='1'
  if(key)options.headers['X-CSRF']=key
  options.body=JSON.stringify(data)
 }
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),path==='storage'?220000:90000)
 options.signal=controller.signal
 try{
  let res
  try{res=await fetch('/api/'+path,options)}catch{throw Error(data===undefined?'无法读取服务。请检查启动窗口，稍后刷新。':'连接中断或超时。操作结果待确认，请先刷新核对，避免重复提交。')}
  if(key!==csrf)throw Error('会话已变更。')
  if(res.ok&&asCSV&&/csv|octet-stream/i.test(res.headers.get('content-type')||''))return res.blob()
  const body=await res.json().catch(()=>null)
  if(res.status===401&&me){signout('会话已失效，请重新登录。');throw Error('会话已失效。')}
  if(!res.ok)throw Object.assign(Error(body?.error||'请求失败，请核对权限和参数。'),{unauthorized:res.status===401})
  if(body?.error||!body||asCSV)throw Error(body?.error||'服务器返回格式异常，请刷新后核对。')
  return body
 }finally{clearTimeout(timer)}
}
function account(data){
 if(!data?.user||!data.csrf||!Object.hasOwn(roles,data.user.role))throw Error('无法确认账号与权限。')
 me=data.user;csrf=data.csrf;group=me.group||'brain';scope=admin()?'':me.group
 el('identity').innerHTML=`<span class="avatar">${esc(me.name.slice(0,1).toUpperCase())}</span><div><b>${txt(me.name)}</b><small>${roles[me.role]}${me.group?' · '+txt(me.group):''}</small></div>`
 el('signin').hidden=true;workspace.hidden=false;form.reset();el('notice').hidden=true
 const nav=k=>act('page',pages[k][0],k,'navItem',pages[k][1])
 el('navigation').innerHTML=`<div class="section">集群管理</div>${['overview','jobs','storage','billing'].map(nav).join('')}<div class="section">组织与权限</div>${['members','requests','audit'].map(nav).join('')}<div class="section">帮助</div><a href="/guide" target="_blank" rel="noreferrer">${icon('check')}平台使用手册 ↗</a>`
 navigate('overview')
}
form.addEventListener('submit',async e=>{
 e.preventDefault();hideError('loginError');el('signButton').disabled=true
 try{account(await request('login',{name:el('loginName').value.trim(),password:el('loginPassword').value}))}
 catch(err){error('loginError',err.message);el('loginPassword').value=''}
 finally{el('signButton').disabled=false}
})
el('showPass').onclick=e=>{
 const input=el('loginPassword'),show=input.type==='password'
 input.type=show?'text':'password';e.currentTarget.setAttribute('aria-pressed',show);e.currentTarget.setAttribute('aria-label',show?'隐藏密码':'显示密码')
}
el('logout').onclick=async()=>{
 el('logout').disabled=true
 try{await request('logout',{});signout()}
 catch(e){if(me)notify(e.message,true)}
 finally{el('logout').disabled=false}
}
el('menuButton').onclick=()=>{
 workspace.classList.add('expanded');el('menuButton').setAttribute('aria-expanded','true')
 $('#navigation button[aria-current]')?.focus()
}
el('shade').onclick=closeNav
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeNav()})
function dialog(title,body,confirm='',callback=null,danger=false,large=false){
 if(modal.open)modal.close()
 dialogSubmit=callback
 modal.className=large?'large':''
 modal.innerHTML=`<form id="actionForm" method="dialog"><div class="dialogHead"><h2 id="modalTitle">${esc(title)}</h2>${act('close','','','iconButton','close')}</div><div class="dialogBody">${body}<p id="dialogError" class="error" role="alert" hidden></p></div><div class="dialogFoot">${act('close',confirm?'取消':'关闭','','outline')}${confirm?`<button type="submit" class="${danger?'danger':'primary'}">${esc(confirm)}</button>`:''}</div></form>`
 $('#modal .iconButton').setAttribute('aria-label','关闭对话框')
 modal.showModal()
}
modal.addEventListener('cancel',e=>{if(modal.getAttribute('aria-busy')==='true')e.preventDefault()})
modal.addEventListener('close',()=>{if(!modal.open){dialogSubmit=null;modal.replaceChildren()}})
modal.addEventListener('submit',async e=>{
 e.preventDefault();if(!dialogSubmit||modal.getAttribute('aria-busy')==='true')return
 const fd=Object.fromEntries(new FormData(e.target))
 hideError('dialogError')
 modal.setAttribute('aria-busy','true')
 const btns=[...modal.querySelectorAll('button')],submitButton=$('#modal [type=submit]'),label=submitButton?.textContent
 btns.forEach(b=>b.disabled=true)
 if(submitButton)submitButton.textContent='正在处理…'
 try{
  for(const k of ['comment','reason','prompt'])if(fd[k]!==undefined&&!fd[k].trim())throw Error('请填写有效文本。')
  await dialogSubmit(fd)
 }catch(err){if(modal.open&&el('dialogError'))error('dialogError',err.message)}
 finally{modal.removeAttribute('aria-busy');btns.forEach(b=>b.disabled=false);if(submitButton)submitButton.textContent=label}
})
async function write(path,payload,after){
 const result=await request(path,payload)
 if(!result.message&&result.id==null)throw Error('未收到操作回执，请刷新核对。')
 modal.close()
 notify(result.message||'作业号 '+result.id)
 if(after)after(result);else if(me)load()
}
function register(){
 dialog('申请个人账号',input('name','用户名','autocomplete="username" minlength="3" maxlength="20" pattern="[a-z][a-z0-9_]{2,19}"','3 至 20 个字符，以小写字母开头，可用小写字母、数字和下划线。')+
 pass('password','登录密码')+select('group','所属课题组',{brain:'脑组 · brain',signal:'信号组 · signal'})+area('reason','申请理由')+
 explain('提交后由课题组负责人初审，管理员终审。请妥善保存自己的用户名和密码。'),'提交申请',data=>write('register',data,()=>{el('loginName').value=data.name}))
}
function changePassword(){
 dialog('修改密码',input('old','当前密码','type="password" autocomplete="current-password"')+pass('password','新密码')+explain('修改后会注销其他会话，初始账号窗口将不再显示本账号的密码。请妥善保存新密码。'),'确认修改',data=>write('password',data,async()=>{
  try{const result=await request('me');if(result.csrf)csrf=result.csrf}catch{if(me)notify('请重新登录确认密码状态。',true)}
 }))
}
function navigate(k){
 if(!me||!Object.hasOwn(pages,k))return
 page=k;closeNav();document.title=pages[k][0]+' · HPC-Lab'
 el('crumb').textContent=el('title').textContent=pages[k][0]
 el('subtitle').textContent=pages[k][2]
 document.querySelectorAll('.navItem').forEach(b=>{if(b.dataset.id===k)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')})
 window.scrollTo(0,0);load()
}
const refreshButton=()=>act('refresh','刷新','','outline','refresh')
const groupSelect=(all=false)=>admin()?`<select id="groupSelect" aria-label="课题组">${opts({...all?{'':'全部课题组'}:{},brain:'脑组 · brain',signal:'信号组 · signal'},all?scope:group)}</select>`:''
const selectMember=(id='delegate',current=delegate,filter='')=>{
 const members=accounts.filter(a=>a.active&&a.linux&&(!filter||a.group===filter))
 return `<select id="${id}" aria-label="执行成员" name="user" required>${opts(Object.fromEntries(members.map(a=>[a.linux,a.linux+' · '+a.group])),current)}</select>`
}
async function load(quiet=false){
 if(!me)return
 const ticket=++generation,k=page
 hideError('pageError')
 if(!quiet){
  el('tools').innerHTML=refreshButton()
  content.innerHTML='<p class="loading" role="status">正在读取平台数据…</p>'
 }
 content.setAttribute('aria-busy','true')
 const read=async url=>{
  const result=await request(url)
  if(ticket!==generation)throw Error('请求已过期')
  return result
 }
 try{
  const result=await read('me')
  if(result.user.name!==me.name){signout('当前登录账号已变更，请重新登录。');return}
  me=result.user;csrf=result.csrf
  if(k==='jobs'||k==='storage'){
   if(admin()){
    accounts=rows(await read('users'))
    const names=accounts.filter(a=>a.group===group&&a.active&&a.linux).map(a=>a.linux)
    if(!names.includes(delegate))delegate=names[0]||''
   }
  }
  let body,tools=''
  if(k==='overview'){
   overview=await read('overview')
   body=overviewPage(overview)
   tools=act('newJob','提交作业','','primary','plus')
  }else if(k==='jobs'){
   records=rows(await read('jobs'))
   body=jobPage()
   tools=act('newJob','提交作业','','primary','plus')
  }else if(k==='storage'){
   overview=await read('overview')
   const version=storeMode==='versions'
   const data=version?await request('storage',{group,action:'versions',ref:'',user:admin()?delegate:''}):
    await read('storage?'+new URLSearchParams({group,...admin()&&delegate?{user:delegate}:{}}))
   if(ticket!==generation)return
   records=rows(data)
   body=storagePage(data)
   tools=groupSelect()+(admin()?selectMember('delegate',delegate,group):'')+act('create','创建练习文件','','primary','plus')
  }else if(k==='billing'){
   const data=await read('billing?'+billingQuery())
   body=billPage(data)
   tools=groupSelect(true)+`<input id="billingMonth" type="month" aria-label="账单月份" required value="${esc(month)}">`+act('csv','导出 CSV','','primary','download')
  }else{
   records=rows(await read(k==='members'?'users':k))
   if(k==='members'){
    body=memberPage()
    tools=accelButton()
   }else if(k==='requests'){
    body=requestPage()
    tools=accelButton()+(leader()?act('quotaRequest','申请调整额度','','primary','plus'):'')
   }else body=auditPage()
  }
  if(ticket!==generation)return
  const stamp=new Date().toLocaleTimeString('zh-CN',{hour12:false})
  el('tools').innerHTML=refreshButton()+tools
  el('subtitle').textContent=pages[k][2]+'　更新于 '+stamp
  content.innerHTML=body
 }catch(err){
  if(ticket!==generation)return
  if(!quiet)content.innerHTML=empty('暂时无法读取数据，请稍后重试。')
  if(k==='storage'&&storeMode==='versions')el('tools').innerHTML=act('files','返回文件','','outline')+refreshButton()
  if(k==='billing')el('tools').innerHTML=groupSelect(true)+`<input id="billingMonth" type="month" aria-label="账单月份" value="${esc(month)}">`+refreshButton()
  error('pageError',err.message+(quiet?' 当前显示上次成功读取的数据。':''))
 }finally{if(ticket===generation)content.removeAttribute('aria-busy')}
}
const serviceNames={ollama:'Ollama',webui:'Open WebUI',gateway:'计量网关',nfs:'NFS 共享存储'}
const on=v=>v===true||v===1||v==='1'
const canUse=v=>v==null?badge('未上报'):on(v)?badge('已开启','ok'):badge('未开启')
function overviewPage(d){
 const nodes=Array.isArray(d.nodes)?d.nodes:[],gpu=d.gpu||{},services=d.services||{}
 const count=nodes.filter(n=>/^(idle|allocated|mixed|completing|alloc|mix)$/i.test(n.state)).length
 const cpus=nodes.map(n=>String(n.cpus).split('/').map(Number))
 const cores=cpus.length&&cpus.every(v=>v.length===4&&v.every(Number.isFinite))?cpus.reduce((a,v)=>a.map((t,i)=>t+v[i]),[0,0,0,0]):null
 const stats=stat('可用节点','node',nodes.length?count+'<span> / '+nodes.length+' 台</span>':'—','空闲、已分配或正在完成')+
  stat('已分配 CPU','chip',cores?num(cores[0])+'<span> / '+num(cores[3])+' 核</span>':'—',cores?'空闲 '+cores[1]+' 核 · 其他 '+cores[2]+' 核':'暂无核心数')+
  stat('GPU 利用率','pulse',valid(gpu.util_pct)?num(gpu.util_pct,1)+'<span> %</span>':'—',valid(gpu.temp_c)?'整卡温度 '+num(gpu.temp_c,1)+' °C':'整卡温度缺测')+
  stat('当前告警','shield',num(d.alerts)+'<span> 条</span>',valid(d.alerts)?+d.alerts?'请到监控系统核对':'采集时未发现告警':'未读取告警数量')
 const t=table(['计算节点','状态','CPU 分配','GPU 资源'],nodes.map(n=>tr('<b>'+txt(n.name)+'</b>',stateTag(n.state),txt(n.cpus),n.gres==='(null)'?'未登记':txt(n.gres))))
 const svc=Object.entries(serviceNames).map(([key,title])=>`<div><b>${title}</b>${services[key]==null?badge('缺测'):on(services[key])?badge('在线','ok'):badge('离线','bad')}</div>`).join('')
 const quotas=Object.entries(d.groups||{}).filter(([g])=>Object.hasOwn(groups,g)).map(([g,q])=>{
  const control=admin()?act('quota','调整额度',g):leader()?act('quotaRequest','申请调整额度',g):''
  return panel(groupName(g),pad(facts([['CPU 上限',num(q.cpu)+' 核'],['组内加速提交',canUse(q.gpu)]])+meter('存储空间',q.used_mib,q.storage_mib,'MiB',2)+meter('本月模型用量',q.used_tokens,q.tokens,'token')),control)
 }).join('')
 return `<div class="grid stats">${stats}</div>
 <div class="grid split">${panel('节点与调度',t,act('page','查看作业','jobs','link','arrow'),'CPU 依次为已分配、空闲、其他和总核数。仅 c01 登记 GPU。')}
 ${panel('平台服务',pad('<div class="serviceGrid">'+svc+'</div>'))}</div>
 ${panel('整卡显存',gpu.name?pad(facts([['设备',txt(gpu.name)],['整卡功率',num(gpu.power_w,1)+' W']])+meter('显存占用',gpu.used_mib,gpu.total_mib,'MiB')):empty('未取得 GPU 采集数据。','chip'),'','整卡采样包含 Windows 其他程序，不能直接折算为作业用量。')}
 ${quotas?'<div class="grid">'+quotas+'</div>':empty('未取得可见课题组的额度。')}`
}
function stateTag(state){
 const s=String(state||'').toUpperCase().split(/[ +]/)[0]
 const good=['IDLE','COMPLETED'],run=['RUNNING','ALLOC','ALLOCATED','MIX','MIXED','COMPLETING'],wait=['PENDING','CONFIGURING','SUSPENDED','DRAINING']
 return badge(state||'未知',good.includes(s)?'ok':run.includes(s)?'info':wait.includes(s)?'wait':/FAIL|DOWN|DRAIN|TIMEOUT|CANCEL|MEMORY/.test(s)?'bad':'')
}
const activeJob=j=>/^(RUNNING|PENDING|CONFIGURING|SUSPENDED)$/i.test(j.state)
function jobPage(){
 const visible=records.map((r,i)=>[r,i]).filter(([j])=>jobFilter==='all'||(jobFilter==='active'?activeJob(j):j.kind===jobFilter))
 const filter=`<select id="jobFilter" aria-label="筛选作业">${opts({all:'全部作业',active:'排队与运行中',...kinds},jobFilter)}</select>`
 const body=table(['作业号','成员 / 课题组','作业类型','状态','节点','用时','操作'],visible.map(([r,i])=>tr('<b class="mono">'+txt(r.id)+'</b>','<b>'+txt(r.user)+'</b><small>'+txt(r.group)+'</small>',txt(kinds[r.kind]||r.kind),stateTag(r.state),txt(r.node),txt(r.elapsed),actions(act('output','查看输出',i),activeJob(r)?act('cancel','取消',i,'link warn'):''))),'暂无符合条件的作业。')
 return panel('作业列表 · '+roleScope(),body,filter,'按当前权限查看近 7 天作业。排队和运行期间每 8 秒更新，操作表格时暂停。提交后请核对状态和输出。')
}
async function newJob(){
 if(admin()&&page!=='jobs')accounts=rows(await request('users'))
 if(admin()&&!accounts.some(a=>a.active&&a.linux))throw Error('没有可用的执行成员。')
 const members=admin()?field('submitUser','以成员身份提交',selectMember('f-submitUser','',''),'作业、用量和费用将记入所选成员及其课题组。'):explain('执行身份　'+(me.linux||me.name)+'　/　'+me.group)
 dialog('提交作业',members+select('kind','作业类型',kinds,'cpu')+'<div class="fields" id="jobFields"></div>','提交作业',data=>{
  const payload={user:admin()?data.user:'',kind:data.kind,cpus:Number(data.cpus||1),seconds:Number(data.seconds||5),prompt:data.prompt?.trim()||''}
  return write('submit',payload,()=>{jobFilter='all';navigate('jobs')})
 })
 const fields=()=>{
  const kind=el('f-kind').value,a=admin()?accounts.find(x=>x.linux===el('f-submitUser').value):me
  const denied=kind!=='cpu'&&!a?.accelerator
  el('jobFields').innerHTML=denied?'<p class="error">所选成员尚无 GPU 与 AI 权限。普通成员可在「申请与审批」提出申请，负责人请联系管理员授权。</p>':
   kind==='ai'?area('prompt','合成提示词',300)+explain('请求使用 GPU 和推理许可。请勿输入受试者信息、密码或真实科研材料。关闭窗口后仍可能产生用量。'):
   (kind==='cpu'?'<div class="grid">'+select('cpus','CPU 核数',a?.group==='signal'?{1:'1 核'}:{1:'1 核',2:'2 核'},'1')+input('seconds','运行秒数','type="number" min="5" max="90" value="15"','5 至 90 秒')+'</div>':input('seconds','运行秒数','type="number" min="5" max="90" value="15"','5 至 90 秒')+explain('此模板使用一个 CPU 核、一份 GPU 和一个推理许可。提交后可在输出中核对设备信息。'))
  $('#modal [type=submit]').disabled=denied
 }
 el('f-kind').onchange=fields
 if(admin())el('f-submitUser').onchange=fields
 fields()
}
async function jobOutput(r){
 const id=r.id
 dialog('作业输出 · '+id,'<div class="loading">正在读取输出…</div>','',null,false,true)
 const box=$('#modal .dialogBody')
 try{
  const data=await request('output?id='+encodeURIComponent(id))
  if(box.isConnected)box.innerHTML=data.output?'<pre>'+esc(data.output)+'</pre>':empty('暂时没有输出。请核对作业状态，稍后重新查看。','tasks')
 }catch(e){if(box.isConnected)box.textContent=e.message}
}
function storagePage(data){
 const versions=storeMode==='versions',manage=admin()||leader()
 const bar=manage?actions(act(versions?'files':'versions',versions?'文件目录':'备份版本','','outline compact'),act('backup','新建备份','','outline compact')):''
 const view=versions?
 table(['版本号','备份内容','字节数','操作'],records.map((r,i)=>tr('<span class="mono">'+txt(r.id)+'</span>',txt(r.name),num(r.size),actions(act('verify','校验',i),act('restore','恢复副本',i)))),'还没有备份版本。请先创建练习文件，再新建备份。'):
 table(['文件路径','所有者','字节数','元数据与完整性'],records.map(r=>tr('<div class="wrap mono">'+txt(r.name)+'</div>',txt(r.owner),num(r.size),r.sha256?`<details><summary>${txt(r.title||'查看 SHA-256')}</summary><div class="wrap mono">SHA-256　${txt(r.sha256)}</div></details>`:'未提供编目信息')),'当前目录没有文件。可以创建一份合成练习文件。')
 const quota=overview?.groups?.[group],who=admin()?delegate:me.linux
 return panel(groupName(group)+' · 共享空间',pad(facts([['执行成员',txt(who)],['所属课题组',txt(group)],['操作范围',manage?'文件与备份管理':'查看与创建文件']])+
 (quota?meter('存储空间',quota.used_mib,quota.storage_mib,'MiB',2):explain('未读取到存储配额，请在总览中复核。'))))+
 panel(versions?'备份版本':'文件目录',view,bar,data.message||'')
}
function storeAction(action,r){
 const who=admin()?delegate:me.linux
 if(!who)throw Error('请先选择有效的 Linux 成员。')
 const labels={create:'创建练习文件',backup:'新建备份',verify:'校验',restore:'恢复副本'}
 const messages={
  create:'将创建一份只有合成数值的 CSV 练习文件，并登记到课题组数据目录。',
  backup:'将为当前课题组创建一份新的备份版本，操作可能需要数分钟。',
  verify:'逐项比对这个备份版本的 SHA-256 校验值。请等待读取结果。',
  restore:'默认恢复此版本中执行成员最近创建的练习文件。系统写入新副本并校验完整性，原文件保留。'
 }
 const v=r?.id||''
 dialog(labels[action],facts([['课题组',groupName(group)],['执行成员',txt(who)]])+explain(messages[action])+
 (v?`<p>版本号　<code>${txt(v)}</code></p>`:'')+
 (action==='restore'?field('file','指定原路径（可选）','<input /@/ maxlength="110" placeholder="raw/portal-…csv">','留空自动选择。指定时请填写该成员创建且已备份的练习文件路径。'):''),
 labels[action],data=>{
  const ref=action==='restore'&&data.file?.trim()?v+'|'+data.file.trim():v
  if(ref.length>90)throw Error('路径和版本号合计过长，请使用原始练习文件路径或留空。')
  return write('storage',{action,group,ref,...admin()?{user:who}:{}},result=>{
   storeMode=action==='backup'||action==='verify'?'versions':'list'
   load().then(()=>{if(me&&page==='storage'&&result.message){const x=document.createElement('p');x.className='success';x.textContent=result.message;content.prepend(x)}})
  })
 })
}
const billingQuery=()=>new URLSearchParams({month,...admin()&&scope?{group:scope}:{}}).toString()
function billPage(d){
 if(!Array.isArray(d.rows)||!d.totals||d.month!==month)throw Error('账期或报表数据不完整，请重新读取。')
 const t=d.totals,visible=admin()&&scope?groupName(scope):roleScope()
 const hasReview=valid(t.review_requests)&&valid(t.review_cny),pending=hasReview&&Number(t.review_requests)>0
 const review=panel('AI 交付复核 · '+visible,'',
  hasReview?badge('待复核 AI 请求 '+num(t.review_requests)+' 笔',pending?'wait':'info')+'<b>已计入试算 '+money(t.review_cny)+'</b>':badge('未收到复核数据','wait'),
  hasReview?'待复核金额已包含在推理费用和教学试算合计中，请勿重复相加。'+(pending?'请按下方计费说明中的明细号和作业号人工核对交付，尚未确认实际收费。':'平台不发起实际扣款。'):'请刷新账单或核对服务版本，缺失的复核数据不能按零处理。')
 const aiFee=r=>money(r.ai_cny)+(valid(r.review_requests)&&Number(r.review_requests)>0?'<small>含待复核 '+num(r.review_requests)+' 笔 · '+money(r.review_cny)+'</small>':'')
 const cols=r=>[money(r.total_cny),money(r.cpu_cny),money(r.gpu_cny),money(r.storage_cny),aiFee(r),num(r.cpu_seconds),num(r.gpu_seconds),num(r.storage_gib_days,8),num(r.tokens)]
 const statCards=stat('教学试算合计','invoice',money(t.total_cny),'人民币元 · '+month)+stat('CPU 用量','chip',num(t.cpu_seconds)+'<span> 核秒</span>','计算费用 '+money(t.cpu_cny))+
 stat('GPU 用量','pulse',num(t.gpu_seconds)+'<span> 卡秒</span>','GPU 费用 '+money(t.gpu_cny))+
 stat('模型用量','tasks',num(t.tokens)+'<span> token</span>','推理费用 '+money(t.ai_cny))
 const billRows=d.rows.map(r=>tr('<b>'+txt(r.user)+'</b><small>'+txt(r.group)+'</small>',...cols(r)))
 const list=table(['成员 / 课题组','合计（元）','CPU 费用','GPU 费用','存储费用','推理费用','CPU 核秒','GPU 卡秒','GiB·天','token'],billRows,'当前账期没有可见的计费记录。',tr('合计',...cols(t)))
 const summary=d.groups?.length>1?panel('按课题组汇总',table(['课题组','CPU','GPU','存储','推理','合计'],d.groups.map(r=>tr(groupName(r.group),money(r.cpu_cny),money(r.gpu_cny),money(r.storage_cny),aiFee(r),'<b>'+money(r.total_cny)+'</b>')))):''
 const notes=(d.notes||[]).map(n=>'<p class="row">'+esc(n)+'</p>').join('')
 return '<div class="grid stats">'+statCards+'</div>'+review+summary+panel('账单明细 · '+visible,list,badge(d.month+' UTC','info'),'金额为当前可见范围的教学试算。总计、课题组小计与成员明细不能重复相加。')+
 (notes?panel('计费说明',pad(notes)):'')
}
async function downloadCSV(btn){
 const query=billingQuery(),file='HPC-Lab-'+month+'-'+(admin()?scope||'all':me.group)+'-billing.csv'
 btn.disabled=true
 try{
  const body=await request('export?'+query,undefined,true)
  if(!body.size)throw Error('没有收到可下载的账单文件。')
  const href=URL.createObjectURL(body),link=document.createElement('a')
  link.href=href;link.download=file;link.click();setTimeout(()=>URL.revokeObjectURL(href),30000)
 }finally{btn.disabled=false}
}
function memberPage(){
 const body=table(['平台账号','角色','课题组','Linux 成员','账号状态','GPU 与 AI',...admin()?['操作']:[]],records.map((r,i)=>{
  const buttons=admin()&&r.role!=='admin'&&r.name!==me.name?actions(
   r.active?act('disable','停用',i,'link warn'):act('enable','启用',i),
   r.active?(r.accelerator?act('revoke','收回加速',i):act('grant','授予加速',i)):''):'—'
  return tr('<b>'+txt(r.name)+'</b>',txt(roles[r.role]),txt(r.group),txt(r.linux),r.active?badge('启用','ok'):badge('停用','bad'),r.role==='admin'?'按执行成员':r.accelerator?badge('已授权','info'):badge('未授权'),...admin()?[buttons]:[])
 }))
 return panel('账号列表 · '+roleScope(),body,'','个人加速授权与组内加速提交开关分别生效。提交前还需检查 GPU、推理许可和组额度。')+
 panel('开通新账号',pad('新成员先在登录页选择「申请新账号」，提交用户名、密码、所属课题组和理由。负责人初审后由管理员终审。'+(admin()||leader()?' 请前往「申请与审批」查看待处理事项。':'')),act('page','申请与审批','requests','link','arrow'))
}
function memberAction(action,r){
 const label={enable:'启用账号',disable:'停用账号',grant:'授予加速权限',revoke:'收回加速权限'}[action]
 dialog(label,facts([['成员',txt(r.name)],['Linux 身份',txt(r.linux)],['组',txt(r.group)]])+explain('将修改此成员的'+(['enable','disable'].includes(action)?'平台访问状态。':'GPU 和 AI 权限。')+'请核对成员身份和课题组，已运行的作业请另行检查。'),label,()=>write('member',{name:r.name,action}),['disable','revoke'].includes(action))
}
const requestStage={leader:['待负责人初审','wait'],admin:['待管理员终审','info'],approved:['已通过','ok'],rejected:['已驳回','bad']}
const reqDetail=r=>txt(types[r.type]||r.type)+(r.type==='quota'?'<small>'+txt(resources[r.resource])+' · '+txt(r.value)+'</small>':'')
function requestPage(){
 const pending=records.filter(r=>r.can_review).length
 const t=table(['申请人 / 组','事项','申请理由','状态','处理人及意见','提交时间','操作'],records.map((r,i)=>tr('<b>'+txt(r.name)+'</b><small>'+txt(r.group)+'</small>',reqDetail(r),'<div class="wrap">'+txt(r.reason)+'</div>',badge(...(requestStage[r.status]||[r.status||'未知'])),'<div class="wrap">'+txt(r.reviewer)+'<small>'+txt(r.comment)+'</small></div>',date(r.at),r.can_review?act('review','审核',i,'outline compact'):'—')),'暂时没有可见的申请。')
 return panel('申请记录',t,pending?badge('待我处理 '+pending,'wait'):'','按当前账号的审批范围显示。新账号和普通成员加速申请先由组内负责人初审，之后由管理员终审。')
}
function review(r){
 dialog('审核申请',facts([['申请人',txt(r.name)],['所属组',txt(r.group)],['事项',reqDetail(r)]])+explain('申请理由　'+r.reason)+
 select('decision','审核意见',{'':'请选择审核结果',yes:r.status==='leader'?'通过初审，提交终审':'通过并执行',no:'驳回申请'})+area('comment','处理说明'),'提交审核',
 data=>write('review',{id:r.id,approve:data.decision==='yes',comment:data.comment.trim()}))
}
function requestAccelerator(){
 dialog('申请加速权限',explain('申请后可在授权范围内使用 GPU 检查与大模型教学模板。组内额度和服务状态仍会影响作业提交。')+area('reason','申请理由'),'提交申请',d=>write('request',{type:'accelerator',reason:d.reason.trim(),resource:'',value:0},()=>navigate('requests')))
}
function quota(g,ask){
 const q=overview?.groups?.[g]
 dialog(ask?'申请调整额度':'调整额度',explain('课题组　'+groupName(g)+'。请填写调整后的目标额度。')+
 select('resource','资源类型',resources,'cpu')+'<div class="fields" id="quotaFields"></div>'+(ask?area('reason','申请理由'):''),
 ask?'提交申请':'确认调整',d=>{
  const data={resource:d.resource,value:Number(d.value)}
  return ask?write('request',{...data,type:'quota',reason:d.reason.trim()},()=>navigate('requests')):write('quota',{...data,group:g})
 })
 const change=()=>{
  const key=el('f-resource').value,current=q?.[key==='storage'?'storage_mib':key]
  const [min,max]=({cpu:[1,4],storage:[32,g==='brain'?128:96],tokens:[q?.used_tokens??0,10000000],gpu:[0,1]})[key]
  const limits='允许范围 '+num(min)+' 至 '+num(max)+(key==='storage'?' MiB。已用空间之外至少保留 1 MiB。':key==='tokens'?'。不得低于当月已使用的 token。':'。')
  el('quotaFields').innerHTML=key==='gpu'?select('value','组内加速提交',{'':'请选择',0:'关闭',1:'开启'},current,'组内成员还需要个人 GPU 与 AI 权限。'):
   input('value','目标额度','type="number" min="'+min+'" max="'+max+'" step="1" '+(valid(current)?'value="'+esc(current)+'"':''),limits)
 }
 el('f-resource').onchange=change;change()
}
function auditPage(){
 const items=records.map(r=>tr(date(r.at),'<b>'+txt(r.name)+'</b>',txt(r.group),txt(r.action),'<div class="wrap">'+txt(typeof r.detail==='object'&&r.detail?JSON.stringify(r.detail):r.detail)+'</div>'))
 return panel('操作记录 · '+roleScope(),table(['记录时间','账号','课题组','操作','详情'],items,'没有可见的操作记录。'),'<input id="auditSearch" type="search" aria-label="搜索已加载的审计记录" placeholder="筛选已加载记录">')+'<p hidden class="empty" id="auditNone">没有匹配的记录。</p>'
}
document.addEventListener('click',async e=>{
 const btn=e.target.closest('button[data-act]')
 if(!btn||btn.disabled)return
 const {act:a,id}=btn.dataset,r=records[Number(id)]
 try{
  if(a==='close'){modal.close();return}
  if(a==='register'){register();return}
  if(!me)return
  switch(a){
   case 'page':navigate(id);break
   case 'password':{changePassword();break}
   case 'refresh':load();break
   case 'quota':quota(id,false);break
   case 'quotaRequest':quota(me.group,true);break
   case 'newJob':btn.disabled=true;try{await newJob()}finally{btn.disabled=false}break
   case 'output':await jobOutput(r);break
   case 'cancel':
    dialog('取消作业',facts([['作业号',txt(r.id)],['执行成员',txt(r.user)],['状态',stateTag(r.state)]])+explain('此操作将向 Slurm 提交取消请求，已经发生的用量仍可能计入账单。'),'确认取消',()=>write('cancel',{id:r.id}),true);break
   case 'versions':case 'files':storeMode=a==='versions'?'versions':'list';load();break
   case 'backup':case 'create':storeAction(a,null);break
   case 'verify':case 'restore':storeAction(a,r);break
   case 'csv':await downloadCSV(btn);break
   case 'enable':case 'disable':case 'grant':case 'revoke':memberAction(a,r);break
   case 'accelerator':requestAccelerator();break
   case 'review':review(r);break
  }
 }catch(err){if(me)error('pageError',err.message)}
})
document.addEventListener('change',e=>{
 const {id,value}=e.target
 if(id==='groupSelect'){
  if(page==='billing')scope=value;else{group=value;storeMode='list';delegate=''}
  load()
 }else if(id==='delegate'){delegate=value;load()}
 else if(id==='jobFilter'){jobFilter=value;content.innerHTML=jobPage()}
 else if(id==='billingMonth'&&/^\d{4}-\d\d$/.test(value)){month=value;load()}
})
document.addEventListener('input',e=>{
 if(e.target.id!=='auditSearch')return
 const q=e.target.value.trim().toLowerCase()
 let count=0
 content.querySelectorAll('tbody tr').forEach(r=>{r.hidden=!r.textContent.toLowerCase().includes(q);if(!r.hidden)count++})
 el('auditNone').hidden=!!count||!records.length
})
setInterval(()=>{
 if(me&&page==='jobs'&&!document.hidden&&!modal.open&&content.getAttribute('aria-busy')!=='true'&&records.some(activeJob)&&!content.contains(document.activeElement))load(true)
},8000)
el('signButton').disabled=true
request('me').then(account).catch(e=>{
 if(!e.unauthorized)error('loginError',e.message)
}).finally(()=>{el('signButton').disabled=false})
})()
