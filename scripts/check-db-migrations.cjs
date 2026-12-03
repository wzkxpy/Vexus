// Run with ELECTRON_RUN_AS_NODE=1 using the project's Electron executable.
// 验证 schema 版本管理：新库建表、触发器维护时长、重复启动幂等、高版本库拒绝打开。
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const { buildSync } = require('esbuild')
const Database = require('better-sqlite3')

const root = path.resolve(__dirname, '..')
const compiled = buildSync({
  stdin: { contents: `export { initDatabase } from './src/main/database';`, resolveDir: root },
  bundle: true, platform: 'node', format: 'cjs', write: false,
  external: ['better-sqlite3'], tsconfig: path.join(root, 'tsconfig.json')
}).outputFiles[0].text
const fixtureModule = new Module(path.join(root, 'db-migrations-fixture.cjs'), module)
fixtureModule.paths = module.paths
fixtureModule._compile(compiled, path.join(root, 'db-migrations-fixture.cjs'))
const { initDatabase } = fixtureModule.exports

const userVersion = db => db.pragma('user_version', { simple: true })

// 1. 新库：建表、版本号为 1、触发器维护时长与最后运行时间、重复启动幂等。
{
  const db = new Database(':memory:')
  try {
    initDatabase(db)
    assert.equal(userVersion(db), 1)
    db.prepare(`INSERT INTO games (id, original_title) VALUES ('g', 'G')`).run()
    db.prepare(`INSERT INTO sessions (id, game_id, local_date, started_at, ended_at, duration, source)
      VALUES ('s', 'g', '2026-01-01', '2026-01-01T10:00:00.000Z', '2026-01-01T11:00:00.000Z', 3600, 'auto')`).run()
    const game = db.prepare(`SELECT session_playtime, session_count, last_run_at FROM games WHERE id = 'g'`).get()
    assert.equal(game.session_playtime, 3600)
    assert.equal(game.session_count, 1)
    assert.equal(game.last_run_at, '2026-01-01T11:00:00.000Z')
    initDatabase(db)
    assert.equal(userVersion(db), 1)
    assert.equal(db.prepare(`SELECT session_playtime FROM games WHERE id = 'g'`).get().session_playtime, 3600)
    console.log('Passed: fresh database, triggers, repeated startup')
  } finally {
    db.close()
  }
}

// 2. 来自更新应用的数据库：拒绝打开而不是降级写入。
{
  const db = new Database(':memory:')
  try {
    initDatabase(db)
    db.pragma('user_version = 99')
    assert.throws(() => initDatabase(db), /高于当前应用/)
    assert.equal(userVersion(db), 99)
    console.log('Passed: newer schema rejected')
  } finally {
    db.close()
  }
}