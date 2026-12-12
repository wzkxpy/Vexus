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
let missingOnSpawn = false

async function main() {
  process.kill = () => true
  const { launchGame, stopGame, quitActiveGame, isGameRunning, container } = loadFixture(`
    export { launchGame, stopGame, quitActiveGame, isGameRunning } from './src/main/services/launch'
    export { container } from './src/main/container'`, {
    electron: { app: { isPackaged: true, getPath: () => tempRoot } },
    '../settings': { getSetting: () => 0 },
    child_process: {
      spawn() {
        spawnCount++
        const child = new EventEmitter()
        child.pid = 424242
        child.unref = () => {}
        setImmediate(() => {
          if (missingOnSpawn) child.emit('error', Object.assign(new Error('missing'), { code: 'ENOENT' }))
          else child.emit('spawn')
        })
        return child
      }
    }
  })

  const sessions = []
  container.register('sessionService', { saveCheckpoint() {}, ignoreCheckpoint() {}, commitAutomatic: session => sessions.push(session) })
  container.register('routeRepo', {
    getPlayingRouteId: () => null,
    belongsToGame: () => true
  })
  container.register('gameService', {
    getGame: () => null
  })

  const beforeLaunch = Date.now()
  const first = await launchGame('game-a', process.execPath)
  assert.ok(first.startedAtMs >= beforeLaunch && first.startedAtMs <= Date.now())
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

  process.kill = () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }) }
  await assert.rejects(() => stopGame('game-a', process.execPath), /无法结束游戏/)
  await assert.rejects(() => quitActiveGame(), /无法结束游戏/)
  assert.equal(isGameRunning(), true)
  assert.equal(sessions.length, 0)
  process.kill = () => true
  await quitActiveGame()
  assert.equal(isGameRunning(), false)
  assert.equal(isGameRunning('game-a'), false)
  assert.equal(sessions.length, 1)
  assert.equal(Date.parse(sessions[0].startedAt), first.startedAtMs)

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

  // 文件被移动、被同名目录替换，以及检查后才消失，都只记录一条简短警告。
  const exe = path.join(tempRoot, '测试游戏.exe')
  fs.writeFileSync(exe, '')
  fs.renameSync(exe, exe + '.moved')
  for (const source of [exe, tempRoot, process.execPath]) {
    missingOnSpawn = source === process.execPath
    const countBefore = spawnCount
    assert.deepEqual(await launchGame('lost-game', source), { success: false, reason: 'missing-executable' })
    assert.equal(spawnCount, countBefore + Number(missingOnSpawn))
    assert.equal(isGameRunning(), false)
    assert.equal(sessions.length, 3)
  }
  const logs = path.join(tempRoot, 'logs')
  const lines = fs.readdirSync(logs).flatMap(name => fs.readFileSync(path.join(logs, name), 'utf8').split(/\r?\n/))
    .filter(line => line.includes('lost-game'))
  assert.equal(lines.length, 3)
  for (const line of lines) {
    assert.match(line, /\[WARN\] \[launch\] 找不到游戏启动程序/)
    assert.doesNotMatch(line, /stack|Error:/)
  }

  console.log('launch guard checks passed')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  process.kill = originalKill
  fs.rmSync(tempRoot, { recursive: true, force: true })
})
