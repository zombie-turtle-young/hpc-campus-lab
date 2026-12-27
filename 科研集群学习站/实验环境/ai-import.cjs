'use strict'
// Import verified Linux runtime and model without enabling Windows automount in the lab.
const cp=require('node:child_process'),fs=require('node:fs'),p=require('node:path'),crypto=require('node:crypto')
const dir=p.resolve(__dirname,'../../HPC-Lab/ai-cache')
const {distro,assertInstance,checkedWSL}=require('../../tools/instance.cjs')
const args=['-d',distro,'-u','root','--cd','/','--exec','bash','-ec']
function run(cmd,src){
 const fd=src?fs.openSync(src,'r'):null
 try{
 const r=cp.spawnSync(checkedWSL(),[...args,'test "$WSL_DISTRO_NAME" = '+distro+'; umask 022; '+cmd],{windowsHide:true,stdio:[fd??'ignore','inherit','inherit'],timeout:900000})
 if(r.status!==0)throw Error('Import failed. Check logs and local disk.')
 }finally{if(fd!=null)fs.closeSync(fd)}
}
async function check(name,hash){
 const f=p.join(dir,name)
 const h=crypto.createHash('sha256')
 for await(const buf of fs.createReadStream(f))h.update(buf)
 if(h.digest('hex')!==hash)throw Error('SHA-256 mismatch for '+name)
 return f
}
async function install(){
 assertInstance()
 const file=await check('ollama-linux-amd64.tar.zst','af4d3fd9162092b20626fcf1c28903d45fffe4b32a58a10343121467122a802d')
 const spec=p.join(dir,'qwen.json')
 const manifest=JSON.parse(fs.readFileSync(spec))
 const expected=['161ddde4c9cd07c9f1ccb4e0167c434bce72caeb3fc1844262fa66bc877b0426','5ee4f07cdb9beadbbb293e85803c569b01bd37ed059d2715faa7bb405f31caa6','66b9ea09bd5b7099cbb4fc820f31b575c0366fa439b08245566692c6784e281e','eb4402837c7829a690fa845de4d7f3fd842c2adee476d5341da8a46ea9255175','b5c0e5cf74cf51af1ecbc4af597cfcd13fd9925611838884a681070838a14a50']
 if(JSON.stringify([manifest.config,...manifest.layers].map(m=>m.digest))!==JSON.stringify(expected.map(t=>'sha256:'+t)))throw Error('Unexpected model manifest')
 run('install -d -m755 /opt/hpc-ai/{dist,models/blobs,models/manifests/registry.ollama.ai/library/qwen2.5};cd /opt/hpc-ai/dist; if test ! -f .verified;then tar --zstd --no-same-owner -xf -;test -x bin/ollama; touch .verified;fi',file)
 for(const sha of expected){
 const name='sha256-'+sha
 const f=await check(name,sha)
 run('cd /opt/hpc-ai/models/blobs;cat > '+name+'.incoming; echo "'+sha+'  '+name+'.incoming" |sha256sum -c -;mv '+name+'.incoming '+name,f)
 }
 run('cd /opt/hpc-ai/models/manifests/registry.ollama.ai/library/qwen2.5;cat > 3b;chmod 644 3b; echo AI_MODEL_READY',spec)
}
module.exports=install
if(require.main===module)install().catch(e=>{console.error(e.message);process.exitCode=1})
