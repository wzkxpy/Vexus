const assert = require('node:assert/strict')
const Database = require('better-sqlite3')
const loadFixture = require('./load-fixture.cjs')

const warnings = []
const { initDatabase, SessionRepository, SessionService, SessionImportService } = loadFixture(`
  export { initDatabase } from './src/main/database'
  export { SessionRepository } from './src/main/database/session.repo'
  export { SessionService } from './src/main/database/session.service'
  export { SessionImportService } from './src/main/services/sessionImport'
`, {
  '../../logger': { logger: { warn: (...args) => warnings.push(args), info() {} } }
})
const db = new Database(':memory:')
try {
  initDatabase(db)
  db.prepare("INSERT INTO games(id, original_title) VALUES ('game', 'Test')").run()
  const repo = new SessionRepository(db)
  const service = new SessionImportService(new SessionService(repo))
  const submit = value => service.import('game', JSON.stringify(value))
  const entry = { date: '2026-01-01', duration: 60, startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T00:01:00Z', tag: null }
  const vexus = { format: 'vexus-playtime', version: 2, sessions: [entry] }
  for (const data of [vexus, { timers: [], dailyPlayTimes: [{ date: entry.date, playTime: 60000 }] }, { PlayedTime: { '2026/1/1': 1 } }]) {
    assert.deepEqual(submit(data), { success: true })
    assert.equal(repo.getByGame('game').length, 1)
  }
  const before = repo.getByGame('game')
  for (const [text, reason] of [
    ['private-input', 'invalid_json'],
    ['[]', 'invalid_root'],
    ['{}', 'unknown_format'],
    [JSON.stringify({ ...vexus, version: 999 }), 'unsupported_version'],
    [JSON.stringify({ ...vexus, sessions: [entry, entry] }), 'invalid_records'],
    ['{"timers":{},"dailyPlayTimes":[]}', 'invalid_records'],
    ['{"PlayedTime":{"private-input":10}}', 'invalid_records']
  ]) {
    const count = warnings.length
    const result = service.import('game', text)
    assert.equal(result.success, false)
    assert.match(result.message, /[\u4e00-\u9fff]/)
    assert.doesNotMatch(result.message, /private-input|Error:|\n/)
    assert.deepEqual(warnings.slice(count), [['session-import', 'import rejected', { gameId: 'game', reason }]])
    assert.deepEqual(repo.getByGame('game'), before)
  }
  db.exec("CREATE TRIGGER reject_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT, 'write failed'); END")
  assert.throws(() => submit(vexus), /write failed/)
  assert.deepEqual(repo.getByGame('game'), before)
} finally {
  db.close()
}
