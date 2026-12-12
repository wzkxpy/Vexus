// 验证退出时“静默落库”和“正常停止通知”两种会话结束路径。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const loadFixture = require('./load-fixture.cjs')

const logRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vexus-monitor-'))
const originalNow = Date.now

async function main() {
  let now = Date.now()
  Date.now = () => now
  const windows = []
  let threshold = 0
  const { GameMonitor } = loadFixture(`
    export { GameMonitor } from './src/main/services/monitor'`, {
    electron: {
      app: { isPackaged: true, getPath: () => logRoot },
      BrowserWindow: { getAllWindows: () => windows }
    },
    '../settings': {
      getSetting(key) {
        assert.equal(key, 'ignoreShortSessionSeconds')
        return threshold
      }
    }
  })

  const sessions = []
  const sessionService = { saveCheckpoint() {}, ignoreCheckpoint() {}, commitAutomatic: session => sessions.push(session) }
  const routeRepo = { belongsToGame: () => true }
  const uiCalls = []
  windows.push({
    isDestroyed: () => false,
    show: () => uiCalls.push('show'),
    focus: () => uiCalls.push('focus'),
    webContents: { send: channel => uiCalls.push(channel) }
  })

  const finalized = new GameMonitor('finalized', 1000, 'route-a', sessionService, routeRepo)
  await finalized.start()
  assert.equal(finalized.isActive(), true)
  now += 90000
  finalized.finalize()
  assert.equal(finalized.isActive(), false)
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].duration, 90)
  assert.equal(sessions[0].gameId, 'finalized')
  assert.equal(sessions[0].routeId, 'route-a')
  assert.equal(sessions[0].startedAt, new Date(now - 90000).toISOString())
  assert.deepEqual(uiCalls, [], 'finalize 不应触发窗口通知')
  finalized.finalize()
  assert.equal(sessions.length, 1, 'finalize 应幂等')

  const stopped = new GameMonitor('stopped', 1001, null, sessionService, routeRepo)
  await stopped.start()
  stopped.stop()
  assert.equal(sessions.length, 2)
  assert.deepEqual(uiCalls, ['show', 'focus', 'game:stopped'], 'stop 应通知一次')
  stopped.stop()
  assert.equal(sessions.length, 2, 'stop 应幂等')

  const deletedRoute = new GameMonitor('deleted', 1002, 'gone', sessionService, {
    belongsToGame: () => false
  })
  await deletedRoute.start()
  deletedRoute.finalize()
  assert.equal(sessions[2].routeId, null, '线路被删除后应保留时长但清空归属')

  threshold = 60
  const short = new GameMonitor('short', 1003, null, sessionService, routeRepo)
  await short.start()
  now += 59000
  short.stop()
  assert.equal(sessions.length, 3, '短会话应跳过落库')
  assert.deepEqual(uiCalls, ['show', 'focus', 'game:stopped', 'show', 'focus', 'game:stopped'])
  console.log('session quit checks passed')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  Date.now = originalNow
  fs.rmSync(logRoot, { recursive: true, force: true })
})
