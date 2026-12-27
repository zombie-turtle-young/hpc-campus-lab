'use strict'
// Optional online installation for a newly provisioned copy of this lab.
const cp=require('node:child_process')
const {distro,checkedWSL}=require('../../tools/instance.cjs')
function run(bin,argv,opts={}){
 const z=cp.spawnSync(bin,argv,{windowsHide:true,stdio:'inherit',...opts})
 if(z.status!==0)throw Error(bin+' 退出状态 '+z.status)
}
const exec=script=>run(checkedWSL(),['-d',distro,'-u','root','--cd','/','--exec','bash','-ec',script])
const base='test "$WSL_DISTRO_NAME" = '+distro+'; test -x /usr/local/sbin/hpc-lab; test -f /root/hpc-setup/ai/install.sh; '
const available=String.raw`
 if [[ -e /root/.hpc-campus-lab-installing || -L /root/.hpc-campus-lab-installing ]];then
   echo '基础环境尚未完成验收。请先在本目录运行 Install.cmd --base。';exit 2
 fi
 if [[ -e /etc/hpc-ai/enabled || -L /etc/hpc-ai/enabled ]];then
   echo 'HPC-Lab AI 已启用。请使用 集群管理平台.cmd。';exit 2
 fi
 if [[ -e /etc/hpc-ai/accounts.ready || -L /etc/hpc-ai/accounts.ready ]];then
   echo '检测到既有 AI 账号初始化记录，保留原状。请按 docs/one-click.md 核对。';exit 2
 fi
`
// Check the live queue before downloads and again just before stopping Slurm.
const idle=`
 /usr/local/sbin/hpc-lab start
 pid=$(cat /run/hpc-lab/keeper)
 [[ "$pid" =~ ^[1-9][0-9]*$ && -e /proc/$pid/ns/net ]] && grep -azFxq '_inside' /proc/$pid/cmdline && grep -azFxq '/usr/local/sbin/hpc-lab' /proc/$pid/cmdline || { echo '无法确认实验服务状态，已停止安装。'; exit 1; }
 state=$(nsenter -t "$pid" -n -m -u -- squeue -ah) || { echo '无法读取作业队列，已停止安装。'; exit 1; }
 if test -n "$state";then echo '请先等待作业结束并退出实验终端。';exit 1;fi
 if pgrep -x -u trainee bash >/dev/null;then
   echo '请先退出所有 Shell.cmd 实验终端。';exit 1
 else
   test "$?" = 1 || { echo '无法确认实验终端状态，已停止安装。';exit 1; }
 fi
`
async function main(args=[]){
 if(args.length)throw Error('Install-AI.cmd 不接受参数。仅查看安装计划请用 Install.cmd --gpu --dry-run。')
 exec(base+available+`
 test -c /dev/dxg && /usr/lib/wsl/lib/nvidia-smi -i 0 --query-gpu=name,memory.total --format=csv || { echo 'WSL NVIDIA GPU missing';exit 2; }
 grep -q 'Gres=gpu:1' /etc/slurm/slurm.conf
`+idle)
 // A resumed GPU install must use the scripts from the current checkout.
 // Refresh only the staging directory, without reprovisioning the running lab.
 require('./install.cjs').stageSetup()
 console.log('准备 Open WebUI 与 CPU 版 Python 依赖。首次解析和下载需要一些时间。')
 exec(base+'bash /root/hpc-setup/ai/web-install.sh')
 require('../../tools/prepare-deps.cjs').prepareSync({only:'ai'})
 await require('./ai-import.cjs')()
 exec(base+available+idle+available+`
 test "$(cat /run/hpc-lab/keeper)" = "$pid" || { echo '实验服务已变化，请核对状态后重试。';exit 1; }
 nsenter -t "$pid" -n -m -u -- scontrol shutdown
 for i in {1..120};do if ! kill -0 "$pid" 2>/dev/null;then break;fi;sleep .25;done
 if kill -0 "$pid" 2>/dev/null;then echo '原服务尚未退出，等待后再试。';exit 1;fi
 bash /root/hpc-setup/ai/install.sh
 test -f /etc/hpc-ai/enabled
 /usr/local/sbin/hpc-lab check
 for i in {1..80};do
   if echo 'lab-gpu status'| /usr/local/sbin/hpc-lab run 2>/dev/null|grep -q 'PASS gpu-status';then echo AI_READY;exit 0;fi
   sleep 3
 done
 echo '检查 lab-gpu status 与 Logs.cmd';exit 1`)
}
module.exports={run:main}
if(require.main===module){
 const fail=e=>{console.error(e.message);process.exitCode=1}
 try{require('../../tools/install-lock.cjs')(()=>main(process.argv.slice(2))).catch(fail)}
 catch(e){fail(e)}
}
