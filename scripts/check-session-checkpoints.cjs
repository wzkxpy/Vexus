const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Database = require('better-sqlite3')
const loadFixture = require('./load-fixture.cjs')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vexus-checkpoints-'))
const file = path.join(root, 'vexus.db')
const { initDatabase, SessionService, SessionRepository, RouteRepository, GameMonitor, BackupService } = loadFixture(`
  export { initDatabase } from './src/main/database'
  export { SessionRepository } from './src/main/database/session.repo'
  export { SessionService } from './src/main/database/session.service'
  export { RouteRepository } from './src/main/database/route.repo'
  export { GameMonitor } from './src/main/services/monitor'
  export { BackupService } from './src/main/services/backup'
`, {
  electron: { BrowserWindow: { getAllWindows: () => [] } },
  '../settings': { getSetting: () => 60 },
  '../logger': { logger: { info() {}, debug() {}, warn() {}, error() {} } },
  archiver: {}
})

const timers = new Map()
const original = { setInterval, clearInterval, now: Date.now }
let now = new Date(2025, 0, 1, 23, 59, 40).getTime()
let db, repo, routes, service
function open() {
  db = new Database(file)
  initDatabase(db)
  repo = new SessionRepository(db)
  repo.markInterrupted()
  routes = new RouteRepository(db)
  service = new SessionService(repo, routes)
}
const stats = () => db.prepare('SELECT session_playtime, session_count, last_run_at FROM games').get()
const points = () => db.prepare('SELECT * FROM session_checkpoints').all()
const tick = seconds => { now += seconds * 1000 }

async function main() {
  open()
  db.exec("INSERT INTO games(id, original_title) VALUES ('g','测试'); INSERT INTO routes(id,game_id,name) VALUES ('r','g','线路')")
  global.setInterval = (fn, delay) => { timers.set(delay, fn); return delay }
  global.clearInterval = delay => timers.delete(delay)
  Date.now = () => now
  const monitor = new GameMonitor('g', 1, 'r', service, routes)
  await monitor.start()
  const id = points()[0].id
  assert.throws(() => service.discardPending(id))
  assert.throws(() => service.recover(id))
  assert.equal(service.listPending(60).length, 0)
  tick(30)
  timers.get(30000)()
  assert.equal(points()[0].duration, 30)
  assert.equal(stats().session_count, 0)
  const copy = path.join(root, 'snapshot.db')
  await db.backup(copy)
  new BackupService(db, root, 'test').collectBackupData(copy)
  const snapshot = new Database(copy)
  assert.equal(snapshot.prepare('SELECT COUNT(*) FROM session_checkpoints').pluck().get(), 0)
  snapshot.close()
  assert.equal(points().length, 1)

  // 模拟上次进程没有执行 finalize，重启时间不应计入时长。
  timers.clear()
  db.close()
  tick(7200)
  open()
  assert.equal(service.listPending(60)[0].short, true)
  assert.equal(service.listPending(60)[0].routes[0].id, 'r')
  db.exec("DELETE FROM routes WHERE id='r'")
  assert.equal(service.listPending(60)[0].routeId, null)
  const normal = new GameMonitor('g', 1, null, service, routes)
  await normal.start()
  tick(83)
  normal.finalize()
  normal.finalize()
  assert.equal(timers.size, 0)
  const latest = stats().last_run_at
  service.recover(id)
  assert.throws(() => service.recover(id))
  assert.deepEqual(stats(), { session_count: 2, session_playtime: 113, last_run_at: latest })
  assert.equal(repo.getByGame('g').find(s => s.id === id).playDate, '2025-01-01')

  const short = new GameMonitor('g', 1, null, service, routes)
  await short.start()
  tick(45)
  short.finalize()
  assert.equal(points().length, 0)
  assert.equal(stats().session_playtime, 113)
  assert.ok(repo.getByGame('g').every(s => s.source === 'auto'))

  // 首次写入失败后下一轮应能补建，正式写入失败仍留下最终检查点。
  db.exec("CREATE TRIGGER fail_point BEFORE INSERT ON session_checkpoints BEGIN SELECT RAISE(ABORT, 'busy'); END")
  const retry = new GameMonitor('g', 1, null, service, routes)
  await retry.start()
  assert.equal(points().length, 0)
  db.exec('DROP TRIGGER fail_point')
  tick(30)
  timers.get(30000)()
  assert.equal(points()[0].duration, 30)
  tick(45)
  db.exec("CREATE TRIGGER fail_save BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT, 'busy'); END")
  retry.finalize()
  db.exec('DROP TRIGGER fail_save')
  const failed = service.listPending(60)[0]
  assert.equal(failed.duration, 75)
  assert.equal(stats().session_playtime, 113)
  service.discardPending(failed.id)

  // 第二段时间冲突时，第一段也必须回滚。
  const point = { id: 'conflict', gameId: 'g', routeId: null,
    startedAt: new Date(now - 86600000).toISOString(), endedAt: new Date(now).toISOString(), duration: 86600 }
  service.saveCheckpoint(point, true)
  assert.throws(() => service.recover(point.id), /重叠/)
  assert.equal(points().length, 1)
  assert.equal(stats().session_count, 2)
  const edit = { startedAt: '2024-02-01T00:00:00Z', endedAt: '2024-02-02T01:00:00Z', routeId: null }
  assert.throws(() => service.recover(point.id, { ...edit, routeId: 'missing' }))
  service.recover(point.id, edit)
  assert.equal(stats().session_playtime, 90113)
  assert.equal(points().length, 0)
  service.saveCheckpoint({ ...point, id: 'discard' }, true)
  service.discardPending('discard')
  assert.equal(points().length, 0)
  service.saveCheckpoint({ ...point, id: 'cascade' })
  db.exec("DELETE FROM games WHERE id='g'")
  assert.equal(points().length, 0)
  assert.equal(repo.getByGame('g').length, 0)
}

main().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => {
  Date.now = original.now
  global.setInterval = original.setInterval
  global.clearInterval = original.clearInterval
  if (db?.open) db.close()
  fs.rmSync(root, { recursive: true, force: true })
})
