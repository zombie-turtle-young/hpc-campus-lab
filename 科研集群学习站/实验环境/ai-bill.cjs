'use strict'
const fs=require('node:fs'),p=require('node:path'),cp=require('node:child_process')
const {distro,checkedWSL}=require('../../tools/instance.cjs')
function main(){
 const month=process.argv[2]||new Date().toISOString().slice(0,7)
 if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw Error('请用 YYYY-MM')
 const target=p.resolve(__dirname,'../../HPC-Lab/AI账单',month)
 function read(type,group=''){
  const input='lab-ai '+type+' '+month+' '+group+'\n'
  const r=cp.spawnSync(checkedWSL(),['-d',distro,'-u','root','--cd','/','--exec','/usr/local/sbin/hpc-lab','run'],{input,encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:16000000})
  const csv=(r.stdout||'').trim().replaceAll('\r','')
  if(r.status!==0||!csv.startsWith(type==='bill'?'month,project,user,':'id,created_utc,project,user,'))throw Error('请检查 lab-ai status 和本月数据。')
  return csv.split('\n').map(row=>row.split(','))
 }
 function totals(rows,who=''){
  const names=rows[0], val=(r,k)=>r[names.indexOf(k)], sums=[0,0,0,0]
  for(const r of rows.slice(1)){
   if(r.length!==names.length||val(r,'month')&&val(r,'month')!==month||!['brain','signal'].includes(val(r,'project'))||!/^((brain|signal)0[1-9])$/.test(val(r,'user'))||!val(r,'user').startsWith(val(r,'project'))||(who&&val(r,'project')!==who)||r.some(c=>/^[+=@]/.test(c)))throw Error('数据范围异常')
   let a=+val(r,'input_tokens'),b=+val(r,'output_tokens'),c=+val(r,'amount_micros')
   if(![a,b,c].every(x=>Number.isSafeInteger(x)&&x>=0)||a*2+b*6!==c||a+b!==+val(r,'tokens'))throw Error('金额复核失败')
   sums[0]+=a;sums[1]+=b;sums[2]+=c;sums[3]+=names.includes('requests')?+val(r,'requests'):Number(val(r,'status')==='ok')
  }
  return sums
 }
 const all=read('bill'),detail=read('detail'),brain=read('bill','brain'),signal=read('bill','signal')
 const sum=totals(all),a=totals(brain,'brain'),b=totals(signal,'signal')
 if(String(sum)!==String(totals(detail))||sum.some((x,i)=>a[i]+b[i]!==x))throw Error('账单与明细不一致，请等待正在进行的调用结束后重试。')
 fs.mkdirSync(target,{recursive:true})
 const out=fs.mkdtempSync(p.join(target,'snapshot-'))
 for(const [name,rows] of Object.entries({all,brain,signal,detail}))fs.writeFileSync(p.join(out,name+'.csv'),'\ufeff'+rows.map(r=>r.join(',')).join('\r\n')+'\r\n',{flag:'wx'})
 console.log(month,'UTC 教学试算',sum[3],'次',sum[0]+sum[1],'tokens',(sum[2]/1e6).toFixed(6),'元')
 console.log('导出并核对成功',out)
}
if(require.main===module){
 try{main()}catch(e){console.error(e.message);process.exitCode=1}
}
