'use strict'
const cp=require('node:child_process')
const {distro,checkedWSL}=require('../../tools/instance.cjs')
const args=['-d',distro,'-u','root','--cd','/','--exec','/usr/local/sbin/hpc-lab','run']
// Only the fixed, read-only queries below run inside the trainee shell.
const input=`set -u
export LC_ALL=C.UTF-8
[[ $(id -un) == trainee && $(hostname) == control ]] || exit 2
echo WATCH_BEGIN
echo GPU
lab-gpu json || echo null
echo BILL
lab-ai json || echo null
echo NODES
sinfo -N -h -o '%N %T %G %C'
echo LIC
scontrol show licenses
echo JOBS
squeue -a -h -o '%i %u %a %T %M %R' | sed -n '1,5p'
if (( \${PIPESTATUS[0]} != 0 )); then echo QUEUE_ERROR; fi
echo WATCH_END
`
const clean=v=>String(v??'—').replace(/[\x00-\x1f\x7f-\x9f]/g,'').replace(/[a-f0-9]{32,}/ig,'…').slice(0,110)
function render(out){
 const rows=out.replaceAll('\r','').split('\n')
 const part=(a,b)=>rows.slice(rows.indexOf(a)+1,rows.indexOf(b)).filter(Boolean)
 if(!rows.includes('WATCH_BEGIN')||!rows.includes('WATCH_END'))throw Error('No trainee response')
 const gpu=JSON.parse(part('GPU','BILL')[0]),ai=JSON.parse(part('BILL','NODES')[0])
 const g=gpu?.gpu,svc=gpu?.services,model=gpu?.loaded
 const lines=['GPU  '+(g?clean(g.name)+'  '+clean(g.used_mib)+' / '+clean(g.total_mib)+' MiB   '+clean(g.util_pct)+'%   '+clean(g.temp_c)+' °C':'无新鲜读数')]
 const state=n=>svc?.[n]===1?'UP':svc?.[n]===0?'DOWN':'?'
 lines.push('Ollama '+state('ollama')+'   WebUI '+state('webui')+'   Gateway '+state('gateway')+
  '   模型显存 '+(Number.isFinite(model?.size_vram)?Math.round(model.size_vram/1048576)+' MiB':'未驻留或缺测'))
 const nodes=part('NODES','LIC'),lic=part('LIC','JOBS').join(' ')
 lines.push('','Slurm   节点 / 状态 / GPU / CPU 已分配·空闲·其他·总数')
 for(const line of nodes)if(/^c0[12] /.test(line))lines.push('  '+clean(line))
 if(!nodes.length)lines.push('  无节点读数')
 lines.push('  ollama  '+(lic.match(/(?:Total|Used|Free)=\d+/g)?.join('  ')||'无许可读数'))
 lines.push('','队列前 5 条   作业号 / 用户 / 组 / 状态 / 时长 / 节点或原因')
 const jobs=part('JOBS','WATCH_END')
 if(jobs.includes('QUEUE_ERROR'))lines.push('  队列读取失败')
 else if(!jobs.length)lines.push('  暂无排队或运行作业')
 else for(const line of jobs)if(/^\d/.test(line))lines.push('  '+clean(line))
 lines.push('','UTC '+clean(ai?.month)+'   '+(ai?.busy?'推理中':ai?'空闲':'未取得额度')+'   教学试算')
 for(const name of ['brain','signal']){
  const d=ai?.groups?.[name]
  lines.push('  '+name.padEnd(8)+(d?'token '+clean(d.tokens)+' / '+clean(d.quota)+'  剩余 '+clean(d.remaining)+'  成功 '+clean(d.requests)+'  CNY '+clean(d.amount_cny):'额度缺测'))
 }
 return {lines,ok:!!(g&&ai?.groups?.brain&&ai.groups.signal&&nodes.length&&lic.includes('ollama')&&!jobs.includes('QUEUE_ERROR'))}
}
function main(){
 const once=process.argv[2]==='--once',parent=Number(process.argv[3])
 if(!once&&!(process.argv[2]==='--parent'&&Number.isSafeInteger(parent)&&parent>0))throw Error('Use the portal launcher or node ai-watch.cjs --once')
 process.title='HPC-Lab | GPU + Slurm'
 function tick(){
  if(!once){try{process.kill(parent,0)}catch{return}}
  const start=Date.now()
  let wsl
  try { wsl=checkedWSL() } catch(e) { console.error(e.message);process.exitCode=1;return }
  const r=cp.spawnSync(wsl,args,{input,encoding:'utf8',windowsHide:true,timeout:once?90000:12000,maxBuffer:256*1024})
  let sample
  if(!r.error&&r.status===0){try{sample=render(r.stdout)}catch{}}
  if(!once&&process.stdout.isTTY)console.clear()
  console.log('HPC-Lab  trainee@control   '+new Date().toLocaleTimeString('zh-CN')+(once?'   单次只读':'   每 4 秒刷新   Ctrl+C 关闭此窗口'))
  console.log(sample?.lines.join('\n')||'未取得快照。请核对主窗口、HPC-Lab 和服务启动状态。')
  if(once){console.log(sample?.ok?'PASS ai-watch':'WARN ai-watch');process.exitCode=sample?.ok?0:1}
  else setTimeout(tick,Math.max(250,4000-(Date.now()-start)))
 }
 tick()
}
if(require.main===module){
 try{main()}catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={render,input}
