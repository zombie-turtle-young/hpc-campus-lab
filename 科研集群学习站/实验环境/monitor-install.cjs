'use strict'
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const {artifacts, prepareSync} = require('../../tools/prepare-deps.cjs')
const {distro, assertInstance, checkedWSL} = require('../../tools/instance.cjs')

function install(coreOnly=false, prepared=false) {
  if (process.platform !== 'win32') throw Error('需要 Windows 和 WSL 2')
  assertInstance()
  const args = ['-d',distro,'-u','root','--cd','/','--exec','/bin/bash','-euc']
  if (!prepared) prepareSync({only:'monitor'})
  for (const item of artifacts('monitor')) {
    const name = path.basename(item.file).split(/[-.]/)[0]
    if (coreOnly && name === 'grafana') continue
    if (!['prometheus','alertmanager','grafana'].includes(name) || !/^[a-f0-9]{64}$/.test(item.sha256)) {
      throw Error('监控依赖定义无效')
    }
    const marker = '/opt/hpc-monitor/.' + item.sha256
    const current = cp.spawnSync(checkedWSL(), [...args, 'test -f ' + marker + ' && test -d /opt/hpc-monitor/' + name],
      {windowsHide:true})
    if (current.status === 0) continue
    console.log('HPC-Lab 安装 ' + name)
    // Only the pinned digest and an allowlisted component enter the shell script.
    const script = [
      'set -o pipefail',
      'test "$WSL_DISTRO_NAME" = '+distro,
      'install -d -m755 /opt/hpc-monitor',
      'cd /opt/hpc-monitor',
      'tmp=$(mktemp -d /opt/hpc-monitor/.stage-XXXXXXXX)',
      "trap 'test -n \"$tmp\" && find \"$tmp\" -depth -delete' EXIT",
      'cat > "$tmp/pkg"',
      'echo "' + item.sha256 + '  $tmp/pkg" | sha256sum -c -',
      'install -d -m755 ' + name,
      'tar -xzf "$tmp/pkg" --no-same-owner --strip-components=1 -C ' + name,
      'touch ' + marker
    ].join('\n')
    const fd = fs.openSync(item.file, 'r')
    try {
      const result = cp.spawnSync(checkedWSL(), [...args,script], {
        windowsHide:true, stdio:[fd, 'inherit','inherit'], timeout:360000
      })
      if (result.status !== 0) throw Error(name + ' 安装失败 ' + (result.error?.message || result.status))
    } finally { fs.closeSync(fd) }
  }
}
module.exports = install
if (require.main === module) {
  try { install(process.argv.includes('--core-only')) }
  catch (e) { console.error(e.message); process.exitCode = 1 }
}
