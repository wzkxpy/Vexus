const { spawnSync } = require('node:child_process')
const { readdirSync } = require('node:fs')
const path = require('node:path')

// better-sqlite3 按 Electron 的 ABI 构建，统一使用项目自带的 Electron 作为 Node 运行。
const electron = require('electron')
const checks = readdirSync(__dirname).filter(name => /^check-.*\.cjs$/.test(name)).sort()
if (!checks.length) throw new Error('未找到检查脚本')

const failed = []
for (const name of checks) {
  const result = spawnSync(electron, [path.join(__dirname, name)], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30000
  })
  if (result.status === 0) {
    console.log('通过', name)
  } else {
    failed.push(name)
    console.error('失败', name, result.error ?? result.signal ?? result.status)
    console.error(result.stdout, result.stderr)
  }
}

console.log(`\n通过 ${checks.length - failed.length}/${checks.length}`)
if (failed.length) process.exitCode = 1
