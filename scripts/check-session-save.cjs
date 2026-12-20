const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const { createPinia, setActivePinia } = require('pinia')
const loadFixture = require('./load-fixture.cjs')

const handlers = new Map()
const warnings = []
const errors = []
const { initDatabase, SessionRepository, SessionService, registerGameIPC, registerSessionIPC, GameRepository, GameService, useGameStore, useUIStore, useSessionStore } = loadFixture(`
  export { initDatabase } from './src/main/database'
  export { GameRepository } from './src/main/database/game.repo'
  export { GameService } from './src/main/database/game.service'
  export { useGameStore } from './src/renderer/stores/game.store'
  export { SessionRepository } from './src/main/database/session.repo'
  export { SessionService } from './src/main/database/session.service'
  export { registerGameIPC } from './src/main/ipc/games'
  export { registerSessionIPC } from './src/main/ipc/sessions'
  export { useUIStore } from './src/renderer/stores/ui.store'
  export { useSessionStore } from './src/renderer/stores/session.store'
`, {
  electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
  '../logger': { logger: { info() {}, warn: (...args) => warnings.push(args), error: (...args) => errors.push(args) } },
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
    registerGameIPC(new GameService(new GameRepository(db)))
    registerSessionIPC(new SessionService(repo))
    global.window = { databaseAPI: Object.fromEntries(
      ['addSession', 'updateSession', 'getGame', 'getGameSessions', 'deleteSession'].map(name => [name, s => handlers.get(name)(null, s)])
    ) }
    setActivePinia(createPinia())
    const store = useSessionStore()
    await store.loadGameSessions('g')
    const games = useGameStore()
    const first = { id: 'a', gameId: 'g', source: 'manual', routeId: null, routeTag: null,
      playDate: '2026-12-11', startedAt: '2026-12-11T23:30:00+08:00',
      endedAt: '2026-12-12T00:30:00+08:00', duration: 3600 }
    const adjacent = { ...first, id: 'b', playDate: '2026-12-12', startedAt: first.endedAt,
      endedAt: '2026-12-12T01:30:00+08:00' }
    assert.equal((await store.addSession(first)).success, true)
    assert.equal((await store.addSession(adjacent)).success, true)
    assert.equal(games.getGameById('g').record.sessionPlaytime, 7200)
    assert.equal(store.statsRevision, 2)
    assert.equal(store.getGameSessions('g').length, 2)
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
    assert.equal(store.statsRevision, 3)
    await store.deleteSession('a', 'g')
    assert.equal(store.statsRevision, 4)
    assert.equal(games.getGameById('g').record.sessionPlaytime, 3600)
    assert.deepEqual(store.getGameSessions('g').map(s => s.id), ['b'])
    // 旧查询晚于新查询完成时，不应覆盖较新的明细。
    const api = window.databaseAPI
    const read = api.getGameSessions
    const slow = Promise.withResolvers()
    api.getGameSessions = () => slow.promise
    const pending = store.loadGameSessions('g', true)
    api.getGameSessions = read
    await store.refreshGameSessions('g')
    slow.resolve([])
    await pending
    assert.deepEqual(store.getGameSessions('g').map(s => s.id), ['b'])

    // 保存已提交但读取失败时提示刷新错误，不能鼓励用户重复提交。
    api.getGameSessions = async () => { throw new Error('读取失败') }
    assert.equal((await store.addSession(first)).success, true)
    assert.equal(useUIStore().dialogs.at(-1).title, '游玩记录已更新')
    api.getGameSessions = read
    await store.loadGameSessions('g')
    assert.equal(store.getGameSessions('g').length, 2)
    assert.equal(errors.length, 0)
  } finally {
    db.close()
  }
}

check().catch(error => { console.error(error); process.exitCode = 1 })
