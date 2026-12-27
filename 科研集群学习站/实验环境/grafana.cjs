'use strict'
// A fixed Grafana query client. The browser can select one of three boards, never an upstream URL.
const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const cp = require('node:child_process')
const crypto = require('node:crypto')
const zlib = require('node:zlib')
const {distro,grafanaPort,assertInstance,checkedWSL} = require('../../tools/instance.cjs')
const HOST = '127.0.0.1'
const PORT = grafanaPort
const GRANT_MS = 90_000
const SESSION_MS = 60 * 60_000
const UIDS = {ops:'hpc-lab-ops', storage:'hpc-storage', ai:'hpc-ai'}
const source = {type:'prometheus', uid:'hpc-prometheus'}
const boards = new Map()
const random = () => crypto.randomBytes(32).toString('hex')

for (const [key, uid] of Object.entries(UIDS)) {
  const file = path.join(__dirname, 'setup/monitor/grafana/dashboards', key + '.json')
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (board.uid !== uid || !board.panels.length) throw Error('Grafana 预设面板不匹配。')
  const panels = board.panels.map(p => {
    const targets = p.targets.map(t => {
      if (t.datasource?.uid !== source.uid || t.datasource.type !== source.type ||
          !/^[A-Z]$/.test(t.refId) || typeof t.expr !== 'string' || !t.expr || typeof t.instant !== 'boolean') {
        throw Error('Grafana 预设查询不匹配。')
      }
      // Time series format preserves Prometheus labels, including for instant table rows.
      return {refId:'P'+p.id+t.refId, datasource:source, expr:t.expr, format:'time_series',
        legendFormat:t.legendFormat, instant:t.instant, range:!t.instant,
        intervalMs:5000, maxDataPoints:360}
    })
    const fields = p.fieldConfig.defaults
    return {id:p.id, title:p.title, kind:p.type, width:p.gridPos.w, unit:fields.unit || 'none',
      mappings:fields.mappings?.find(m => m.type==='value')?.options || {}, targets}
  })
  boards.set(key,{title:board.title, minutes:key==='ops'?15:30, panels})
}

// Only this function creates bridge frames. The URL, method, time range, tenant and query
// expressions are independent of browser input. No browser headers pass through to WSL.
function frame(key, to) {
  const board = boards.get(key)
  if (!board) throw Error('Unknown preset')
  const payload = {from:String(to - board.minutes*60_000), to:String(to), queries:board.panels.flatMap(p=>p.targets)}
  return {id:1, url:'/grafana/api/ds/query', method:'POST', accept:'application/json',
    body:Buffer.from(JSON.stringify(payload)).toString('base64')}
}

function parseReply(line) {
  const msg = JSON.parse(line)
  if (msg.id !== 1 || msg.status !== 200 || typeof msg.body !== 'string') throw Error('Grafana query unavailable')
  const encoding = msg.headers?.['content-encoding']
  if (encoding && encoding !== 'gzip' && encoding !== 'identity') throw Error('Unknown encoding')
  const bytes = Buffer.from(msg.body, 'base64')
  const body = encoding === 'gzip' ? zlib.gunzipSync(bytes,{maxOutputLength:12*1024*1024}) : bytes
  const result = JSON.parse(body)
  if (!result?.results || typeof result.results !== 'object') throw Error('Missing Grafana results')
  return result.results
}

function readGrafana(request) {
  return new Promise((resolve,reject) => {
    const args = ['-d',distro,'-u','root','--cd','/','--exec','/usr/local/sbin/hpc-lab','bridge']
    // The bridge drops to trainee. End stdin after exactly one frame. Do not expose stderr.
    const proc = cp.execFile(checkedWSL(), args, {windowsHide:true, timeout:45000, maxBuffer:16*1024*1024},
      (error, stdout) => {
        if (error) return reject(Error('WSL bridge unavailable'))
        try { resolve(parseReply(stdout.trim())) } catch { reject(Error('Grafana unavailable')) }
      })
    proc.stdin.on('error',()=>reject(Error('WSL bridge closed')))
    proc.stdin.end(JSON.stringify(request)+'\n')
  })
}

// Only public teaching labels are displayed. Omit job IDs, usernames, raw headers and
// backend diagnostic strings, even when they are included in the original data frame.
const allowed = {
  node:/^c0[12]$/, state:/^[A-Za-z_+*~$-]{1,24}$/, account:/^(brain|signal|training)$/,
  project:/^(brain|signal)(-test)?$/, collector:/^(sinfo|squeue|sacct|host|storage|ai)$/,
  reason:/^[A-Za-z_]{1,45}$/, alertname:/^Hpc[A-Za-z0-9]{1,60}$/,
  alertstate:/^(pending|firing)$/, severity:/^(info|warning|critical)$/, gpu:/^0$/,
  service:/^(ollama|gateway|webui)$/
}
function label(labels,name) {
  const v=labels?.[name]
  return Object.hasOwn(allowed,name) && typeof v==='string' && allowed[name].test(v) ? v : '—'
}
function tableColumns(board,id) {
  if (board==='ops' && id===7) return [['节点','状态','分配核数'],['node','state']]
  if (board==='ops' && id===10) return [['课题组','状态','原因','核数'],['account','state','reason']]
  return [['规则','状态','级别'],['alertname','alertstate','severity']]
}
function project(boardKey, results, stamp) {
  const board=boards.get(boardKey)
  const panels=board.panels.map(p=>{
    const {targets,...out}=p
    out.items=[]
    if (p.kind==='table') out.columns=tableColumns(boardKey,p.id)[0]
    for (const t of targets) {
      const result=results[t.refId]
      if (!result || result.error || result.status >= 400 || !Array.isArray(result.frames)) {
        out.partial=true
        continue
      }
      for (const f of result.frames) {
        const fields=f.schema?.fields, values=f.data?.values
        if (!Array.isArray(fields) || !Array.isArray(values)) continue
        const times=values[fields.findIndex(x=>x.type==='time')]
        for (const [i,field] of fields.entries()) {
          if (field.type!=='number' || !Array.isArray(values[i]) || !values[i].length) continue
          if (out.items.length>=100) {out.truncated=true; break}
          const val=values[i].at(-1)
          if (p.kind==='table') {
            if (!Number.isFinite(val)) continue
            const cells=tableColumns(boardKey,p.id)[1].map(k=>label(field.labels,k))
            if (boardKey==='ops' && (p.id===7 || p.id===10)) cells.push(val)
            out.items.push(cells)
            continue
          }
          const name=t.legendFormat.replace(/\{\{(\w+)\}\}/g,(_,key)=>label(field.labels,key))
          const item={name,value:Number.isFinite(val)?val:null}
          if (p.kind==='timeseries' && Array.isArray(times)) {
            item.points=[]
            for (let j=Math.max(0,times.length-420);j<times.length;j++) {
              if (Number.isFinite(times[j])) item.points.push([times[j],Number.isFinite(values[i][j])?values[i][j]:null])
            }
          }
          out.items.push(item)
        }
      }
    }
    return out
  })
  return {title:board.title,minutes:board.minutes,stamp,panels}
}

function matches(input,expected) {
  return !!expected && typeof input==='string' && /^[a-f0-9]{64}$/.test(input) &&
    crypto.timingSafeEqual(Buffer.from(input),Buffer.from(expected))
}

function createViewer(read=readGrafana, clock=Date.now) {
  let ticket=random(), session=null, expires=clock()+GRANT_MS
  const cache=new Map()
  function load(key) {
    const previous=cache.get(key), stamp=clock()
    if (previous && (previous.busy || stamp-previous.stamp<5000)) return previous.promise
    const slot={busy:true,stamp}
    slot.promise=Promise.resolve().then(()=>read(frame(key,stamp))).then(data=>project(key,data,stamp))
      .finally(()=>{slot.busy=false})
    cache.set(key,slot)
    return slot.promise
  }
  const server=http.createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:8000}, async (req,res)=>{
    const host=HOST+':'+server.address().port
    const h=req.headers
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Referrer-Policy','no-referrer')
    const nonce=random()
    res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'")
    function reply(code,body='',mime='text/plain') {
      res.writeHead(code,{'Content-Type':mime+'; charset=utf-8'})
      res.end(body)
    }
    if (req.socket.remoteAddress!==HOST || h.host!==host || (h.origin && h.origin!=='http://'+host) ||
        (h['sec-fetch-site'] && !['none','same-origin'].includes(h['sec-fetch-site']))) return reply(403)
    if (req.method!=='GET' || h['transfer-encoding'] || (h['content-length'] && h['content-length']!=='0')) return reply(405)
    if (req.url==='/') return reply(200,page(nonce),'text/html')
    if (clock()>=expires) return reply(403)
    if (req.url==='/session' && matches(h['x-hpc-ticket'],ticket)) {
      ticket=null
      session=random()
      expires=clock()+SESSION_MS
      return reply(200,session)
    }
    if (!matches(h['x-hpc-view'],session)) return reply(403)
    const pathMatch=/^\/board\/(ops|storage|ai)$/.exec(req.url)
    if (!pathMatch) return reply(404)
    try {
      const data=await load(pathMatch[1])
      if (clock()>=expires) return reply(403)
      reply(200,JSON.stringify(data),'application/json')
    } catch { reply(503,'请检查实验环境和 Grafana 状态。') }
  })
  server.maxConnections=16
  server.on('clientError',(_,socket)=>socket.destroy())
  server.on('upgrade',(_,socket)=>socket.destroy())
  server.on('connect',(_,socket)=>socket.destroy())
  return {server, expired:()=>clock()>=expires,
    entry:()=>ticket?'http://'+HOST+':'+server.address().port+'/#'+ticket:null}
}

// Everything below is local, with no network fonts, scripts, plugins or persistent browser storage.
function page(nonce) {
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>HPC-Lab · Grafana 只读查看器</title>'+
    '<style nonce="'+nonce+'">'+css+'</style>'+
    '<header><div class="bar"><b><span>▦</span> HPC-Lab</b><strong>Grafana 只读查看器</strong><small>仅限本机</small></div></header>'+
    '<main><nav><button data-board="ops" aria-pressed="true">集群巡检</button><button data-board="storage">存储与备份</button><button data-board="ai">模型与 GPU</button></nav>'+
    '<div class="line"><h1 id="name">正在连接</h1><button id="refresh" disabled>立即刷新</button></div>'+
    '<p id="state" role="status">首次查询可能需要等待监控服务启动。</p><section id="grid"></section>'+
    '<footer>Grafana · HPC Prometheus　｜　数据只在本机展示。结束查看请在启动窗口按 Ctrl+C。</footer></main>'+
    '<script nonce="'+nonce+'">('+client.toString()+')()</script></html>'
}
const css=[
  '*{box-sizing:border-box}body{margin:0;color:#15353a;background:#f3f7f7;font:15px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}',
  'header{background:#0f3738;color:white}main,.bar{width:min(1440px,94%);margin:auto}.bar,.line,nav,.pair{display:flex;align-items:center;gap:12px;flex-wrap:wrap}',
  '.bar{min-height:72px}b{font-size:22px}.bar b span{color:#6defc9}.bar strong{font-weight:500;padding-left:15px;border-left:1px solid #50716f}.bar small{margin-left:auto;color:#96edd7}',
  'nav{margin:24px 0 12px;gap:6px}button{color:#345259;cursor:pointer;border:1px solid #cddcdd;border-radius:8px;background:white;font:inherit;padding:8px 15px}',
  'button[aria-pressed=true]{color:white;background:#087466;border-color:#087466}button:disabled{opacity:.6}button:focus-visible,button:hover{outline:2px solid #239887;outline-offset:2px}',
  '.line,.pair{justify-content:space-between}h1{font-size:24px;margin:12px 0}h2{font-size:15px;margin:0 0 12px;font-weight:600}p,footer,small{color:#556f76;font-size:13px}p{margin:0 0 20px}footer{padding:26px 0}',
  'section{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:13px}article{background:white;border-radius:12px;border:1px solid #d8e5e3;padding:18px;grid-column:span var(--span);min-width:0;overflow-wrap:anywhere}',
  '.stat{font-size:30px;font-weight:650;color:#087466}.pair{margin-top:7px;font-size:14px}.pair strong{color:#087466}.warn,.pair strong.warn,p.warn{color:#ad4623}',
  '.plot{display:block;width:100%;height:143px}i{display:inline-block;height:9px;width:9px;border-radius:50%;margin-right:7px}.scroll{overflow:auto;max-height:243px}',
  'table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:9px 6px;text-align:left;border-bottom:1px solid #edf2f2}th{color:#537277;position:sticky;top:0;background:#f1f7f6}',
  'progress{height:12px;width:100%;accent-color:#087466}.muted{color:#607980;font-size:14px}svg{overflow:visible}',
  '@media(max-width:1100px){section{grid-template-columns:repeat(6,minmax(0,1fr))}article{grid-column:span 3}article.short{grid-column:span 2}}',
  '@media(max-width:700px){main,.bar{width:92%}section{gap:9px}article{grid-column:span 6;padding:14px}article.short{grid-column:span 3}.bar{gap:8px}.bar strong{font-size:14px;padding-left:8px}.bar b{font-size:18px}.bar small{font-size:11px}button{font-size:13px;padding:8px 9px}h1{font-size:19px}.stat{font-size:26px}}'
].join('\n')

function client() {
  const id=x=>document.getElementById(x)
  const colors=['#05826e','#3768c1','#bc6428','#8456b8']
  const grid=id('grid'), refresh=id('refresh'), state=id('state')
  const buttons=document.querySelectorAll('[data-board]')
  let board='ops', session='', timer, controller
  const clock=stamp=>new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false})
  const add=(parent,tag,text,cls)=>{
    const node=document.createElement(tag)
    if (text!=null) node.textContent=text
    if (cls) node.className=cls
    parent.append(node)
    return node
  }
  function number(v,p) {
    if (!Number.isFinite(v)) return '—'
    if (p.mappings[v]?.text) return p.mappings[v].text
    if (p.unit==='dateTimeAsLocal') return new Date(v).toLocaleString('zh-CN',{hour12:false})
    if (p.unit==='bytes') {
      const i=Math.min(4,Math.floor(Math.log(Math.max(v,1))/Math.log(1024)))
      return +(v/1024**i).toFixed(2)+' '+['B','KiB','MiB','GiB','TiB'][i]
    }
    if (p.title.includes('金额')) return '¥ '+v.toFixed(6)
    return v.toLocaleString('zh-CN',{maximumFractionDigits:2})+({s:' 秒',celsius:' ℃',percent:'%',watt:' W'}[p.unit]||'')
  }
  function plot(card,p,board) {
    const pts=p.items.flatMap(i=>i.points||[]).filter(q=>Number.isFinite(q[1]))
    if (!pts.length) return add(card,'div','暂无采样','muted')
    const top=Math.max(1,...pts.map(x=>x[1]))
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    const start=board.stamp-board.minutes*60000
    const mark=(type,attrs)=>{
      const m=document.createElementNS(svg.namespaceURI,type)
      for (const [k,v] of Object.entries(attrs)) m.setAttribute(k,String(v))
      svg.append(m)
    }
    svg.setAttribute('viewBox','0 0 440 145')
    svg.setAttribute('preserveAspectRatio','none')
    svg.setAttribute('class','plot')
    svg.setAttribute('aria-hidden','true')
    add(card,'small',number(top,p))
    for (const y of [5,50,95,140]) mark('line',{x1:0,x2:440,y1:y,y2:y,stroke:'#e1e9eb'})
    p.items.forEach((item,i)=>{
      const color=colors[i%colors.length]
      let d='',previous=0,last=null
      for (const [t,v] of item.points||[]) {
        if (v===null) {previous=0;continue}
        const x=Math.min(440,Math.max(0,(t-start)/(board.stamp-start)*440)), y=140-v/top*135
        d+=(previous && t-previous<=15000?'L':'M')+x+' '+y
        previous=t;last={cx:x,cy:y}
      }
      mark('path',{d,fill:'none',stroke:color,'stroke-width':2.2,'vector-effect':'non-scaling-stroke'})
      if (last) mark('circle',{...last,r:3,fill:color})
    })
    card.append(svg)
    const axis=add(card,'div',null,'pair')
    add(axis,'small',clock(start));add(axis,'small',clock(board.stamp))
  }
  function draw(data) {
    const batch=document.createDocumentFragment()
    id('name').textContent=data.title.replace('HPC-Lab · ','')
    const partial=data.panels.some(p=>p.partial)
    state.className=partial?'warn':''
    state.textContent=clock(data.stamp)+' 更新 · 最近 '+data.minutes+' 分钟 · 每 10 秒刷新'+
      (partial?' · 部分查询失败，请检查 lab-monitor status':'')+
      (board==='ai' && !data.panels[0].items.length?' · 未检测到模型服务数据，请核对 AI 安装状态':'')
    for (const panel of data.panels) {
      const card=add(batch,'article',null,panel.width<=4?'short':'')
      card.style.setProperty('--span',String(panel.width))
      add(card,'h2',panel.title)
      if (panel.partial) add(card,'div','查询不完整','warn')
      if (!panel.items.length) {
        add(card,'div',panel.kind==='table'?'暂无记录':'暂无采样','muted')
        continue
      }
      if (panel.kind==='table') {
        const table=add(add(card,'div',null,'scroll'),'table')
        const head=add(add(table,'thead'),'tr')
        panel.columns.forEach(c=>add(head,'th',c))
        const body=add(table,'tbody')
        for (const row of panel.items) {
          const tr=add(body,'tr')
          row.forEach(v=>add(tr,'td',v))
        }
        if (panel.truncated) add(card,'small','仅显示前 100 条')
        continue
      }
      if (panel.kind==='timeseries') plot(card,panel,data)
      for (const [i,item] of panel.items.entries()) {
        const color=panel.mappings[item.value]?.color
        const warn=['orange','red'].includes(color) || (item.value>0 && /正在告警|存储告警|活动告警|完整性异常/.test(panel.title))
        if (panel.kind==='stat' && panel.items.length===1 && panel.width===4) {
          add(card,'div',number(item.value,panel),'stat'+(warn?' warn':''))
          continue
        }
        const pair=add(card,'div',null,'pair')
        const label=add(pair,'span')
        if (panel.kind==='timeseries') add(label,'i').style.background=colors[i%colors.length]
        label.append(item.name)
        add(pair,'strong',number(item.value,panel),warn?'warn':'')
        if (panel.kind==='bargauge' && item.value!==null) {
          const bar=add(card,'progress')
          bar.max=100;bar.value=item.value;bar.setAttribute('aria-label',item.name)
        }
      }
    }
    grid.replaceChildren(batch)
  }
  function lock() {
    clearTimeout(timer); session=''
    controller?.abort()
    controller=null
    refresh.disabled=true
    grid.replaceChildren()
    id('name').textContent='查看会话已结束'
    state.className='warn'
    state.textContent='请在原启动窗口按 Ctrl+C 结束查看器，重新双击 Grafana.cmd。'
  }
  async function load() {
    if (!session) return
    clearTimeout(timer)
    controller?.abort()
    const local=controller=new AbortController()
    refresh.disabled=true
    try {
      const response=await fetch('/board/'+board,{headers:{'X-HPC-View':session},signal:local.signal,credentials:'omit'})
      if (local!==controller) return
      if (response.status===403) return lock()
      if (!response.ok) throw Error()
      const data=await response.json()
      if (local===controller) draw(data)
    } catch {
      if (local!==controller) return
      grid.replaceChildren()
      state.className='warn'
      state.textContent='暂时取不到监控数据。请检查启动窗口和 lab-monitor status，10 秒后重试。'
    } finally {
      if (local===controller && session) {
        refresh.disabled=false
        timer=setTimeout(load,10000)
      }
    }
  }
  for (const button of buttons) button.onclick=()=>{
    if (!session || board===button.dataset.board) return
    board=button.dataset.board
    for (const b of buttons) b.setAttribute('aria-pressed',String(button===b))
    grid.replaceChildren()
    id('name').textContent=button.textContent
    state.textContent='正在查询 Grafana…'
    load()
  }
  refresh.onclick=load
  let grant=location.hash.slice(1)
  history.replaceState(null,'','/')
  if (!/^[a-f0-9]{64}$/.test(grant)) return lock()
  fetch('/session',{headers:{'X-HPC-Ticket':grant},credentials:'omit'}).then(async r=>{
    grant=''
    if (!r.ok) return lock()
    session=await r.text()
    if (!/^[a-f0-9]{64}$/.test(session)) return lock()
    setTimeout(lock,60*60*1000)
    load()
  }).catch(lock)
}

function main() {
  assertInstance()
  const view=createViewer()
  const stop=()=>{
    view.server.close()
    view.server.closeAllConnections()
  }
  view.server.on('error',()=>{
    console.error('无法监听 127.0.0.1:'+PORT+'。请检查是否已有查看器在运行。')
    process.exitCode=1
  })
  view.server.listen(PORT,HOST,()=>{
    const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    const open=cp.spawnSync(exe,['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:HPC_VIEW_URL"],
      {windowsHide:true,stdio:'ignore',timeout:15000,env:{...process.env,HPC_VIEW_URL:view.entry()}})
    if (open.status!==0) {
      console.error('浏览器启动失败，请确认默认浏览器后重试。')
      process.exitCode=1
      return stop()
    }
    console.log('HPC-Lab · Grafana 只读查看器已启动，仅监听 127.0.0.1:'+PORT+'。')
    console.log('请保留此窗口，按 Ctrl+C 停止。临时会话最多一小时。')
    const watchdog=setInterval(()=>{ if(view.expired()) stop() },3000)
    watchdog.unref()
    view.server.once('close',()=>clearInterval(watchdog))
  })
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
}

module.exports={createViewer,frame,parseReply,project}
if (require.main===module) {
  try { main() } catch (e) { console.error(e.message); process.exitCode=1 }
}
