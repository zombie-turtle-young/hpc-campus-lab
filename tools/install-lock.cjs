'use strict'

// Standalone installers share the checkout lock with Install.cmd. The one-click
// workflow already owns it and calls their module functions in the same process.
// Never ask a child to trust an environment variable, argument or PID as a lease.
module.exports = function installLock(task) {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !process.env.SystemRoot) {
    throw Error('安装需要 x64 Windows、WSL 2 和 x64 Node.js。')
  }
  return require('./one-click.cjs').exclusive(task)
}
