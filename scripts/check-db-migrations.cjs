// Run with ELECTRON_RUN_AS_NODE=1 using the project's Electron executable.
// 验证 schema 版本管理：新库建表、触发器维护时长、重复启动幂等、高版本库拒绝打开。
const assert = require('node:assert/strict')
const loadFixture = require('./load-fixture.cjs')
const Database = require('better-sqlite3')

const { initDatabase, GameRepository } = loadFixture(`
  export { GameRepository } from './src/main/database/game.repo';
  export { initDatabase } from './src/main/database';`)

const userVersion = db => db.pragma('user_version', { simple: true })

// 1. 新库：建表、触发器维护时长与最后运行时间、重复启动幂等。
{
  const db = new Database(':memory:')
  try {
    initDatabase(db)
    assert.equal(userVersion(db), 4)
    db.prepare(`INSERT INTO games (id, original_title) VALUES ('g', 'G')`).run()
    db.prepare(`INSERT INTO sessions (id, game_id, local_date, started_at, ended_at, duration, source)
      VALUES ('s', 'g', '2026-01-01', '2026-01-01T10:00:00.000Z', '2026-01-01T11:00:00.000Z', 3600, 'auto')`).run()
    const game = db.prepare(`SELECT session_playtime, session_count, last_run_at FROM games WHERE id = 'g'`).get()
    assert.equal(game.session_playtime, 3600)
    assert.equal(game.session_count, 1)
    assert.equal(game.last_run_at, '2026-01-01T11:00:00.000Z')
    db.exec('DROP TABLE memories; DROP TABLE session_checkpoints; PRAGMA user_version = 1')
    initDatabase(db)
    initDatabase(db)
    assert.equal(userVersion(db), 4)
    assert.equal(db.prepare('SELECT COUNT(*) FROM session_checkpoints').pluck().get(), 0)
    assert.equal(db.prepare(`SELECT session_playtime FROM games WHERE id = 'g'`).get().session_playtime, 3600)
    console.log('Passed: fresh database, triggers, repeated startup')
  } finally {
    db.close()
  }
}

// 2. 模拟尚未记录画面比例的旧库，验证升级与普通编辑都保留每款游戏的选择。
{
  const db = new Database(':memory:')
  try {
    initDatabase(db)
    db.exec(`ALTER TABLE games DROP COLUMN aspect_ratio;
      PRAGMA user_version = 3;
      INSERT INTO games(id, original_title) VALUES ('old', 'Old')`)
    initDatabase(db)
    const repo = new GameRepository(db)
    assert.equal(repo.get('old').aspectRatio, '16:9')
    repo.update({ ...repo.get('old'), aspectRatio: '4:3' })
    initDatabase(db)
    repo.update({ ...repo.get('old'), originalTitle: 'Edited' })
    db.exec("INSERT INTO games(id, original_title) VALUES ('new', 'New')")
    assert.equal(repo.get('new').aspectRatio, '16:9')
    assert.throws(() => repo.update({ ...repo.get('old'), aspectRatio: '1:1' }), /CHECK/)
    assert.equal(repo.get('old').aspectRatio, '4:3')
  } finally {
    db.close()
  }
}

// 3. 来自更新应用的数据库：拒绝打开而不是降级写入。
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
