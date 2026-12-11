const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const { createPinia, setActivePinia } = require('pinia')
const loadFixture = require('./load-fixture.cjs')

const handlers = new Map()
const warnings = []
const errors = []
const { initDatabase, SessionRepository, SessionService, registerDBIPC, useSessionStore } = loadFixture(`
  export { initDatabase } from './src/main/database'
  export { SessionRepository } from './src/main/database/session.repo'
  export { SessionService } from './src/main/database/session.service'
  export { registerDBIPC } from './src/main/ipc'
  export { useSessionStore } from './src/renderer/stores/session.store'
`, {
  electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
  '../logger': { logger: { warn: (...args) => warnings.push(args), error: (...args) => errors.push(args) } },
  '../settings': {},
  '../services/launch': {},
  '../providers/manager': {},
  './route.store': { useRouteStore: () => ({ refreshGameRoutes() {} }) }
})

async function check() {
  const db = new Database(':memory:')
  try {
    initDatabase(db)
    db.prepare("INSERT INTO games(id, original_title) VALUES ('g', 'Test')").run()
    const repo = new SessionRepository(db)
    registerDBIPC(null, new SessionService(repo))
    global.window = { databaseAPI: Object.fromEntries(
      ['addSession', 'updateSession'].map(name => [name, s => handlers.get(name)(null, s)])
    ) }
    setActivePinia(createPinia())
    const store = useSessionStore()
    const first = { id: 'a', gameId: 'g', source: 'manual', routeId: null, routeTag: null,
      playDate: '2026-12-11', startedAt: '2026-12-11T23:30:00+08:00',
      endedAt: '2026-12-12T00:30:00+08:00', duration: 3600 }
    const adjacent = { ...first, id: 'b', playDate: '2026-12-12', startedAt: first.endedAt,
      endedAt: '2026-12-12T01:30:00+08:00' }
    assert.equal((await store.addSession(first)).success, true)
    assert.equal((await store.addSession(adjacent)).success, true)
    const original = repo.getByGame('g')
    const cached = JSON.stringify(store.getGameSessions('g'))
    for (const channel of ['addSession', 'updateSession']) {
      const session = { ...adjacent, id: channel === 'addSession' ? 'c' : 'b',
        startedAt: '2026-12-12T00:15:00+08:00', duration: 4500 }
      const count = warnings.length
      const result = await store[channel](session)
      assert.equal(result.success, false)
      assert.match(result.message, /时间.*重叠/)
      assert.deepEqual(warnings.slice(count), [['ipc', '游玩记录时间重叠', { channel, gameId: 'g', sessionId: session.id }]])
      assert.deepEqual(repo.getByGame('g'), original)
      assert.equal(JSON.stringify(store.getGameSessions('g')), cached)
    }
    // 调整到相邻时间可以重试保存，修改本条记录不会与自身冲突。
    assert.equal((await store.updateSession(adjacent)).success, true)
    assert.equal(errors.length, 0)
  } finally {
    db.close()
  }
}

check().catch(error => { console.error(error); process.exitCode = 1 })
