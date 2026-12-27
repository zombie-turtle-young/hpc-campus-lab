'use strict'
const fs=require('node:fs'),p=require('node:path'),cp=require('node:child_process')
const input=`set -eu
umask 077
rc=0
check=$(lab-monitor inspect </dev/null) || rc=$?
printf '%s\\n' "$check"
file=$(printf '%s\\n' "$check" | tail -2 | head -1)
case "$file" in "$HOME"/hpc-labs/monitor/inspection-*.json) ;; *) exit 2;; esac
printf '\\n---JSON---\\n'
cat "$file"
exit "$rc"
`
const {distro,checkedWSL}=require('../../tools/instance.cjs')
function main(){
 const res=cp.spawnSync(checkedWSL(),['-d',distro,'-u','root','--cd','/','--exec','/usr/local/sbin/hpc-lab','run'],{input,encoding:'utf8',maxBuffer:8*1024*1024,windowsHide:true,timeout:105000})
 const [text,body]=(res.stdout||'').replaceAll('\r','').split('\n---JSON---\n')
 console.log(text)
 if(!body){console.error('无法保存本次巡检。请检查 Logs.cmd 和 lab-monitor status。');process.exit(2)}
 const obj=JSON.parse(body)
 if(!['PASS','WARN'].includes(obj.inspection))throw Error('Invalid report')
 const dir=p.resolve(__dirname,'../../HPC-Lab/巡检记录')
 fs.mkdirSync(dir,{recursive:true})
 const name='inspection-'+new Date().toISOString().replace(/[-:.]/g,'')+'-'+obj.inspection
 fs.writeFileSync(p.join(dir,name+'.json'),body,{flag:'wx'})
 fs.writeFileSync(p.join(dir,name+'.txt'),'\uFEFF'+text,{flag:'wx'})
 console.log('已保存巡检摘要和原始记录\n'+dir+'\n'+name)
 if(obj.inspection==='WARN')console.warn('请查看当前告警及采集状态。冷启动时建议等待 20 秒再复检。')
 process.exitCode=res.status??2
}
if(require.main===module){
 try{main()}catch(e){console.error(e.message);process.exitCode=1}
}
