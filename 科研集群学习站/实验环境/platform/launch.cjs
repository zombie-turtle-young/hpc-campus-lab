'use strict'
const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path')
const {distro,portalPort,assertInstance,checkedWSL}=require('../../../tools/instance.cjs')
const url='http://127.0.0.1:'+portalPort+'/'
const settings=['-d',distro,'-u','root','--cd','/','--exec']
function run(args,input=null,privateOutput=false){
 const r=cp.spawnSync(checkedWSL(),settings.concat(args),{encoding:'utf8',windowsHide:true,timeout:115000,input,maxBuffer:8000000})
 if(r.status!==0&&privateOutput)throw Error('无法读取本机初始账号。请先确认管理平台已经启动。')
 if(r.status!==0)throw Error((r.stderr||'').replace(/w\0s\0l\0:[^\n]*\n\0?/g,'').slice(-500)+' '+(r.stdout||'').slice(-250))
 return (r.stdout||'').trim()
}
const install=String.raw`
set -eu
test "$WSL_DISTRO_NAME" = ${distro}
test -x /usr/local/sbin/hpc-lab
test -f /etc/hpc-ai/enabled || { echo "请先安装完整的 HPC-Lab 和 AI 实训环境。";exit 3; }
grep -q hpc-portal/members /usr/local/sbin/hpc-broker || { echo "请先部署管理平台版实验环境。";exit 3; }
base=/var/lib/hpc-portal
lib=/usr/local/lib/hpc-portal
install -d -m755 /run/hpc-portal
exec 8>/run/hpc-portal/launcher.lock
flock -w 60 8
file=/run/hpc-portal/service.pid
receipt=/run/hpc-portal/launch.id
report(){
 local owner stamp
 if [[ -f "$receipt" && ! -L "$receipt" ]] && [[ "$(stat -c %u:%a:%h "$receipt")" == 0:600:1 ]] &&
    read -r owner stamp < "$receipt" && [[ "$owner" =~ ^[1-9][0-9]*$ && "$stamp" =~ ^[0-9a-f]{32}$ ]] &&
    [[ "$owner" == "$(cat "$file")" ]] && grep -azFxq "$lib/enroll.py" "/proc/$owner/cmdline";then
   printf '%s %s\n' "$1" "$stamp"
 else
   echo PORTAL_UNVERIFIED
 fi
}
if test -s "$file";then
 id=$(cat "$file")
 if [[ "$id" =~ ^[0-9]+$ ]] && test -e "/proc/$id/cmdline" && grep -azFxq "$lib/enroll.py" /proc/$id/cmdline;then
   if [[ "$1" = --refresh || "$1" = --stop ]];then
     kill -TERM "$id"
     for n in {1..60};do if ! kill -0 "$id" 2>/dev/null || test "$(ps -o state= -p "$id")" = Z;then break;fi;sleep .3;done
   else
     report PORTAL_ALIVE;exit 0
   fi
 fi
fi
if [[ "$1" = --stop ]];then echo PORTAL_STOPPED;exit 0;fi
/usr/local/sbin/hpc-lab start 8>&- </dev/null
pid=$(cat /run/hpc-lab/keeper)
[[ "$pid" =~ ^[1-9][0-9]*$ ]] && grep -azFxq '_inside' /proc/$pid/cmdline && grep -azFxq '/usr/local/sbin/hpc-lab' /proc/$pid/cmdline || exit 3
install -d -m755 "$lib" "$base" /etc/hpc-portal /etc/hpc-portal/members
install -d -m700 /etc/hpc-portal/plans /var/log/hpc-portal
getent passwd hpcportal >/dev/null || useradd -r -U -d "$base/private" -s /usr/sbin/nologin hpcportal
test "$(getent passwd hpcportal|cut -d: -f6)" = "$base/private"
install -d -m700 -o hpcportal -g hpcportal "$base/private"
install -d -m700 -o trainee -g trainee "$base/usage"
umask 022
tar --no-same-owner --no-same-permissions -xf - -C "$lib"
cd "$lib"
if [[ "$WSL_DISTRO_NAME" = HPC-Lab-ReleaseTest ]];then
 sed -i 's/18746/28746/g' enroll.py server.py guide.html
fi
chmod 755 public
chmod 644 *.py public/* guide.html
for x in *.py;do python3 -I -B -c 'import sys;compile(open(sys.argv[1]).read(),sys.argv[1],"exec")' "$x";done
umask 077
setsid nsenter -t "$pid" -n -m -u -- /usr/bin/python3 -I -B -u "$lib/enroll.py" 8>&- </dev/null >>/var/log/hpc-portal/service.log 2>&1 &
svc=$!
for n in {1..40}; do
 if ! kill -0 "$svc" 2>/dev/null;then echo "管理进程未就绪，请检查 service.log";exit 1;fi
 if [ -S /run/hpc-portal/worker.sock ] && [ -f "$base/private/portal.db" ] && [ -s "$receipt" ];then break;fi
 sleep .2
done
sleep 1
report PORTAL_STARTED
`
function unverified(){
 const node=fs.existsSync(path.resolve(__dirname,'../../../runtime/node.exe'))?'.\\runtime\\node.exe':'node.exe'
 return Error('无法确认本机端口 '+portalPort+' 对应当前副本，未打开浏览器。请核对端口占用，勿输入账号或口令。'+
  '如本实例仍在运行旧版平台，请在确认无人使用后，在项目根目录的 PowerShell 主动刷新平台，再重新打开入口。\n'+
  node+' ".\\科研集群学习站\\实验环境\\platform\\launch.cjs" --refresh')
}
async function main(){
 const mode=process.argv[2]||'--open'
 if(!['--open','--start','--refresh','--accounts','--stop'].includes(mode))throw Error('unknown option')
 assertInstance()
 if(mode==='--accounts'){
   console.log(run(['python3','-I','-c',String.raw`import json,pathlib
f=pathlib.Path('/var/lib/hpc-portal/private/bootstrap.json')
if not f.is_file():raise SystemExit('请先启动集群管理平台。')
d=json.loads(f.read_text())
for u in ('admin','brain01','brain02','signal01','signal02',*sorted(set(d)-{'admin','brain01','brain02','signal01','signal02'})):
 print(('管理员  ' if u=='admin' else '负责人  ' if u.endswith('01') else '普通成员')+'  '+u.ljust(10)+'  '+d.get(u,'（已自行修改）'))`],null,true))
   return
 }
 const input=cp.execFileSync('tar.exe',['-cf','-','-C',__dirname,'enroll.py','server.py','resources.py','billing.py','public','guide.html'],{windowsHide:true,maxBuffer:5000000})
 const result=run(['bash','-ec',install,'hpc-portal',mode],input)
 if(mode==='--stop'){console.log(result);return}
 const receipt=result.split(/\r?\n/).at(-1).match(/^(PORTAL_ALIVE|PORTAL_STARTED) ([0-9a-f]{32})$/)
 if(!receipt)throw unverified()
 for(let i=0;i<60;i++){
   let response
   try{
    response=await fetch(url+'api/health',{signal:AbortSignal.timeout(1300),redirect:'error',credentials:'omit',cache:'no-store'})
   }catch{}
   if(response?.ok){
     const data=await response.json().catch(()=>null)
     if(data?.ok!==true||data.launch_id!==receipt[2])throw unverified()
     assertInstance()
     console.log(receipt[1])
     console.log('HPC-Lab 统一管理平台已启动  '+url)
     console.log('首次登录请双击「管理平台账号.cmd」。新用户可在登录页申请。')
     if(mode==='--open'){
      cp.spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Start-Process -FilePath '"+url+"'"],{windowsHide:true,stdio:'ignore'}).unref()
      cp.spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Start-Process -FilePath $env:HPC_NODE -WorkingDirectory $env:HPC_WATCH -ArgumentList 'ai-watch.cjs','--parent',$env:HPC_PARENT -WindowStyle Normal"],{windowsHide:true,env:{...process.env,HPC_NODE:process.execPath,HPC_WATCH:path.dirname(__dirname),HPC_PARENT:String(process.pid)},stdio:'ignore'}).unref()
      console.log('窗口保留期间可观察集群。关闭此窗口会关闭观察窗。停止网页请运行「关闭管理平台.cmd」。')
      setInterval(()=>{},60000)
     }
     return
   }
   await new Promise(ok=>setTimeout(ok,500))
 }
 throw Error('入口启动失败，请检查端口和 /var/log/hpc-portal/service.log。')
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
