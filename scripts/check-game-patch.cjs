const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const { createPinia, setActivePinia } = require('pinia')
const loadFixture = require('./load-fixture.cjs')

const handlers = new Map()
const { initDatabase, GameRepository, GameService, registerGameIPC, useGameStore } = loadFixture(`
  export { initDatabase } from './src/main/database'
  export { GameRepository } from './src/main/database/game.repo'
  export { GameService } from './src/main/database/game.service'
  export { registerGameIPC } from './src/main/ipc/games'
  export { useGameStore } from './src/renderer/stores/game.store'
`, {
  electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
  '../logger': { logger: { warn() {}, error() {} } },
  '../settings': {},
  '../services/launch': {},
  '../providers/manager': {}
})

async function check(db) {
  initDatabase(db)
  db.exec(`INSERT INTO games(id, original_title, series, personal_score, magpie, cover_path)
           VALUES ('g', 'Test', '旧系列', 8, 1, 'cover.webp')`)
  const repo = new GameRepository(db)
  registerGameIPC(new GameService(repo))
  global.window = { databaseAPI: Object.fromEntries(['getGame', 'updateGame'].map(name =>
    [name, (...args) => handlers.get(name)(null, ...structuredClone(args))]
  )) }
  setActivePinia(createPinia())
  const store = useGameStore()
  await store.refreshGame('g')
  // 模拟编辑期间其他业务写入。即使值相同也不允许 UPDATE 触及这些列。
  db.exec(`UPDATE games SET last_run_at = '2026-12-01', play_status = 'Playing', publisher = 'New';
    CREATE TRIGGER forbid_unrelated BEFORE UPDATE OF last_run_at, play_status, publisher, magpie,
      session_playtime, cover_path, characters, original_title ON games
    BEGIN SELECT RAISE(ABORT, 'unrelated column'); END`)
  await store.updateGame('g', {
    record: { personalScore: undefined, extraPlaytime: 0 }, settings: { nsfw: true },
    basicInfo: { developer: 'Dev' }, series: undefined, tags: ['A'], titleSplit: [1, 2, null, null]
  })
  const saved = store.getGameById('g')
  assert.deepEqual(saved, repo.get('g'))
  assert.equal(saved.record.lastRunAt, '2026-12-01')
  assert.equal(saved.record.playStatus, 'Playing')
  assert.equal(saved.record.personalScore, null)
  assert.equal(saved.series, undefined)
  assert.equal(saved.basicInfo.publisher, 'New')
  assert.equal(saved.basicInfo.developer, 'Dev')
  assert.deepEqual(saved.settings, { magpie: true, nsfw: true })
  assert.deepEqual(saved.tags, ['A'])
  assert.deepEqual(saved.titleSplit, [1, 2, null, null])
  for (const invalid of [{ id: 'other' }, { record: { sessionPlaytime: 99 } }, { media: {} },
    { characters: [] }, { record: { extraPlaytime: -1 } }, { record: { playStatus: 'bad' } },
    { tags: [1] }, { constructor: 'invalid' }, { aspectRatio: '1:1' }]) {
    await assert.rejects(window.databaseAPI.updateGame('g', { series: '错误', ...invalid }))
    assert.deepEqual(repo.get('g'), saved)
  }
  await assert.rejects(window.databaseAPI.updateGame('missing', { series: 'X' }), /游戏不存在/)
}

const db = new Database(':memory:')
check(db).catch(error => { console.error(error); process.exitCode = 1 }).finally(() => db.close())
