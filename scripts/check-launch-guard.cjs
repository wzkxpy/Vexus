// 验证主进程的单游戏启动兜底，包括并发启动请求。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const loadFixture = require('./load-fixture.cjs')
const { EventEmitter } = require('node:events')

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vexus-launch-guard-'))
const originalKill = process.kill
let spawnCount = 0

async function main() {
  process.kill = () => true
  const { launchGame, quitActiveGame, isGameRunning, container } = loadFixture(`
    export { launchGame, quitActiveGame, isGameRunning } from './src/main/services/launch'
    export { container } from './src/main/container'`, {
    electron: { app: { isPackaged: true, getPath: () => tempRoot } },
    '../settings': { getSetting: () => 0 },
    child_process: {
      spawn() {
        spawnCount++
        const child = new EventEmitter()
        child.pid = 424242
        child.unref = () => {}
        setImmediate(() => child.emit('spawn'))
        return child
      }
    }
  })

  const sessions = []
  container.register('sessionService', { addSession: session => sessions.push(session) })
  container.register('routeRepo', {
    getPlayingRouteId: () => null,
    belongsToGame: () => true
  })
  container.register('gameService', {
    getGame: () => null
  })

  const first = await launchGame('game-a', process.execPath)
  assert.equal(first.success, true)
  assert.equal(first.pid, 424242)
  assert.equal(isGameRunning(), true)
  assert.equal(isGameRunning('game-a'), true)
  assert.equal(isGameRunning('game-b'), false)
  assert.equal(spawnCount, 1)

  await assert.rejects(
    () => launchGame('game-b', process.execPath),
    /已有游戏在运行中/
  )
  assert.equal(spawnCount, 1, '运行中不应再 spawn')

  await quitActiveGame()
  assert.equal(isGameRunning(), false)
  assert.equal(isGameRunning('game-a'), false)
  assert.equal(sessions.length, 1)

  const results = await Promise.allSettled([
    launchGame('game-c', process.execPath),
    launchGame('game-d', process.execPath)
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.filter(result => result.status === 'rejected').length, 1)
  assert.equal(spawnCount, 2, '并发启动只应 spawn 一次')

  await quitActiveGame()
  assert.equal(sessions.length, 2)

  await launchGame('game-e', process.execPath)
  await quitActiveGame()
  assert.equal(sessions.length, 3)

  console.log('launch guard checks passed')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  process.kill = originalKill
  fs.rmSync(tempRoot, { recursive: true, force: true })
})
