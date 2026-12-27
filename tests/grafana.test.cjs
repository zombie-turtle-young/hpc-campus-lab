'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const zlib=require('node:zlib')
const {createViewer,frame,parseReply,project}=require('../科研集群学习站/实验环境/grafana.cjs')

const epoch=Date.UTC(2026,0,1)
const decode=req=>JSON.parse(Buffer.from(req.body,'base64'))
function fixture(request) {
  const results={}
  for (const q of decode(request).queries) {
    results[q.refId]={status:200,frames:[{
      schema:{fields:[{type:'time'},{type:'number',labels:{
        node:'c01',state:'RUNNING',account:'brain',project:'signal',reason:'Priority',
        alertname:'HpcExample',severity:'warning',alertstate:'firing',gpu:'0',collector:'sinfo',
        job_id:'PRIVATE_JOB',user:'PRIVATE_USER',extra:'PRIVATE_LABEL'}}]},
      data:{values:[[epoch-5000,epoch],[1,2]]}
    }]}
  }
  return results
}

async function launch(t) {
  let now=epoch
  const queries=[]
  const view=createViewer(async x=>{queries.push(x);return fixture(x)},()=>now)
  await new Promise((resolve,reject)=>view.server.once('error',reject).listen(0,'127.0.0.1',resolve))
  t.after(()=>{view.server.close();view.server.closeAllConnections()})
  const {address,port}=view.server.address()
  assert.equal(address,'127.0.0.1')
  function get(path,headers={},method='GET') {
    return new Promise((resolve,reject)=>{
      const req=http.request({host:address,port,path,headers,method,agent:false},res=>{
        let text=''
        res.setEncoding('utf8')
        res.on('data',c=>{text+=c})
        res.on('end',()=>resolve({code:res.statusCode,text,headers:res.headers}))
      })
      req.on('error',reject)
      req.end()
    })
  }
  const ticket={'X-HPC-Ticket':new URL(view.entry()).hash.slice(1)}
  const login=async()=>{
    const r=await get('/session',ticket)
    assert.equal(r.code,200)
    assert.ok(/^[a-f0-9]{64}$/.test(r.text))
    assert.ok(r.text!==ticket['X-HPC-Ticket'])
    assert.ok(!r.headers['set-cookie'])
    return {'X-HPC-View':r.text}
  }
  return {get,ticket,login,queries,advance:ms=>{now+=ms},view}
}

test('all three presets query only the provisioned Grafana data source and project limited labels',()=>{
  let count=0
  for(const name of ['ops','storage','ai']) {
    const request=frame(name,epoch)
    assert.equal(request.url,'/grafana/api/ds/query')
    assert.equal(request.method,'POST')
    assert.deepEqual(Object.keys(request).sort(),['accept','body','id','method','url'])
    const {queries,from,to}=decode(request)
    assert.equal(+to-Number(from),(name==='ops'?15:30)*60000)
    assert.equal(queries.length,new Set(queries.map(x=>x.refId)).size)
    for(const q of queries) {
      assert.deepEqual(q.datasource,{type:'prometheus',uid:'hpc-prometheus'})
      assert.equal(q.format,'time_series')
      assert.equal(typeof q.expr,'string')
      assert.equal(q.range,!q.instant)
      count++
    }
    const results=fixture(request)
    const mock={id:1,status:200,headers:{'content-encoding':'gzip'},
      body:zlib.gzipSync(JSON.stringify({results})).toString('base64')}
    const data=project(name,parseReply(JSON.stringify(mock)),epoch)
    assert.equal(data.panels.length,{ops:17,storage:19,ai:23}[name])
    assert.ok(data.panels.every(p=>p.items.length && !p.partial))
    assert.ok(!JSON.stringify(data).includes('PRIVATE_'))
    assert.ok(!JSON.stringify(data).includes('hpc-prometheus'))
    assert.ok(data.panels.some(p=>p.items[0].points?.length===2))
    if(name==='ops') assert.deepEqual(data.panels[9].items[0],['brain','RUNNING','Priority',2])
  }
  assert.equal(count,83)
  assert.throws(()=>frame('other',epoch))
  assert.throws(()=>parseReply('{"id":1,"status":302}'))
  assert.ok(project('ops',{},epoch).panels.every(p=>p.partial && !p.items.length))
})

test('one-use launch grant, session lifetime and no credentials in HTML or response headers',async t=>{
  const {get,ticket,login,queries,advance,view}=await launch(t)
  const page=await get('/')
  assert.equal(page.code,200)
  assert.ok(!page.text.includes(ticket['X-HPC-Ticket']))
  assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/)
  assert.equal(page.headers['referrer-policy'],'no-referrer')
  assert.ok(!page.headers['access-control-allow-origin'])
  assert.equal((await get('/board/ops')).code,403)
  assert.equal((await get('/session',{'X-HPC-Ticket':'bad'})).code,403)
  assert.equal((await get('/session',{...ticket,origin:'http://localhost'})).code,403)
  const auth=await login()
  assert.ok(view.entry()===null)
  assert.equal((await get('/session',ticket)).code,403)
  const r=await get('/board/ops',auth)
  assert.equal(r.code,200)
  assert.equal(JSON.parse(r.text).panels.length,17)
  assert.match(r.headers['cache-control'],/no-store/)
  assert.ok(!r.text.includes(auth['X-HPC-View']))
  assert.equal((await get('/board/ops',auth)).code,200)
  assert.equal(queries.length,1)
  advance(5001)
  assert.equal((await get('/board/ops',auth)).code,200)
  assert.equal(queries.length,2)
  advance(3600000)
  assert.ok(view.expired())
  assert.equal((await get('/board/ops',auth)).code,403)
  assert.equal(queries.length,2)
})

test('inactive grants time out without contacting the bridge',async t=>{
  const {get,ticket,advance,queries}=await launch(t)
  advance(90001)
  assert.equal((await get('/session',ticket)).code,403)
  assert.equal(queries.length,0)
})

test('reject nonlocal host, cross-site, writes, arbitrary routes and query strings before the bridge',async t=>{
  const {get,login,queries}=await launch(t)
  const auth=await login()
  for(const k of [{host:'other.invalid'},{origin:'http://localhost'},{'Sec-Fetch-Site':'cross-site'},{'Sec-Fetch-Site':'same-site'}]) {
    assert.equal((await get('/board/ops',{...auth,...k})).code,403)
  }
  for(const method of ['POST','PATCH','DELETE','PUT','HEAD','OPTIONS']) {
    assert.equal((await get('/board/ops',auth,method)).code,405)
  }
  for(const route of ['/grafana/','/terminal/open','/grafana/api/ds/query','/api/admin',
    '/board/ops?query=other','/board/ops/extra','/board/other','/board/%6fps','/board/../ops']) {
    assert.equal((await get(route,auth)).code,404)
  }
  assert.equal(queries.length,0)
  for(const board of ['ops','storage','ai']) {
    assert.equal((await get('/board/'+board,{...auth,authorization:'ignored',cookie:'ignored'})).code,200)
  }
  assert.equal(queries.length,3)
  assert.ok(!JSON.stringify(queries).includes('ignored'))
  assert.ok(!JSON.stringify(queries).includes(auth['X-HPC-View']))
})
