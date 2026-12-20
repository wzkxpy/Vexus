// npm run build 后在隔离的 Electron 用户目录中验证真实表单、preload 和 SQLite。
const { app } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { initDatabase } = require('./load-fixture.cjs')("export { initDatabase } from './src/main/database'")
const root = fs.mkdtempSync(path.join(app.getPath('temp'), 'vexus-edit-smoke-'))
app.setPath('userData', root)
app.setLoginItemSettings = () => {}
app.getLoginItemSettings = () => ({ openAtLogin: false })
const db = new (require('better-sqlite3'))(path.join(root, 'vexus.db'))
initDatabase(db)
db.exec("INSERT INTO games(id, original_title, extra_playtime) VALUES ('demo', '编辑测试', 123)")
db.close()

async function check(win) {
  const js = code => win.webContents.executeJavaScript(code)
  async function until(condition) {
    for (let i = 0; i < 100; i++) {
      if (await js(condition)) return
      await wait(50)
    }
    throw new Error(condition)
  }
  await js("location.hash='#/game/demo'")
  await until("!!document.querySelector('.my-score-btn')")
  const fits = selector => js(`(() => {
    const node = document.querySelector('${selector}')
    const box = node.getBoundingClientRect()
    return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth + 1
  })()`)
  for (const [width, score] of [[710, 8], [1360, null]]) {
    win.setSize(width, 740)
    await js("document.querySelector('.my-score-btn').click()")
    await until("!!document.querySelector('.modal input[type=number]')")
    assert.ok(await fits('.modal'))
    await js(`(() => {
      const input = document.querySelector('.modal input[type=number]')
      input.value = '${score ?? ''}'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      document.querySelector('.footer-actions .primary').click()
    })()`)
    await until("!document.querySelector('.modal input[type=number]')")
    const game = await js("window.databaseAPI.getGame('demo')")
    assert.equal(game.record.personalScore, score)
    assert.equal(game.record.extraPlaytime, 123)
    assert.equal(await js("document.querySelector('.my-score-btn').classList.contains('unset')"), score === null)
  }
  console.log('PASS: edit and clear score through preload and SQLite')
  const fill = (selector, value) => js(`(() => {
    const input = document.querySelector('${selector}')
    input.value = '${value}'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await js("document.querySelector('.playtime').click()")
  await until("!!document.querySelector('.record-actions .primary')")
  for (const width of [710, 1360]) {
    win.setSize(width, 740)
    await js(width === 710
      ? "document.querySelector('.record-actions .primary').click()"
      : "document.querySelector('.modal button[title=编辑]').click()")
    await until("!!document.querySelector('.editor')")
    if (width === 710) {
      await fill('.editor [type=date]', '2025-01-31')
      await fill('.editor [type=time]', '23:59:30')
      await fill('.editor label:nth-child(3) input', '00:01:00')
      await until("!!document.querySelector('.overnight')")
    } else {
      await js("document.querySelector('.editor .mode button:last-child').click()")
      await fill('.editor [type=number]', '7')
    }
    assert.ok(await fits('.editor'))
    assert.ok(await fits('.editor .fields'))
    await js("document.querySelector('.editor [type=submit]').click()")
    await until("!document.querySelector('.editor')")
    const rows = await js("window.databaseAPI.getGameSessions('demo')")
    assert.equal(rows.length, 1)
    assert.equal(rows[0].duration, width === 710 ? 90 : 420)
    assert.equal(rows[0].endedAt, width === 710 ? new Date(2025, 1, 1, 0, 1).toISOString() : null)
  }
  console.log('PASS: create overnight session and switch to duration through preload and SQLite')
  // 模拟带秒数的导入记录，重新打开编辑器只修改日期。
  const result = await js(`(async () => {
    const [row] = await window.databaseAPI.getGameSessions('demo')
    return window.databaseAPI.updateSession({ ...row, duration: 3755, source: 'import' })
  })()`)
  assert.ok(result.success)
  await new Promise(resolve => {
    win.webContents.once('did-finish-load', resolve)
    win.webContents.reload()
  })
  await js("location.hash='#/game/demo'")
  await until("!!document.querySelector('.playtime')")
  await js("document.querySelector('.playtime').click()")
  await until("!!document.querySelector('.modal button[title=编辑]')")
  await js("document.querySelector('.modal button[title=编辑]').click()")
  await until("document.querySelector('.editor [type=number]')?.value === '63'")
  await fill('.editor [type=date]', '2025-02-01')
  await js("document.querySelector('.editor [type=submit]').click()")
  await until("!document.querySelector('.editor')")
  const [saved] = await js("window.databaseAPI.getGameSessions('demo')")
  assert.equal(saved.playDate, '2025-02-01')
  assert.equal(saved.duration, 3755)
  console.log('PASS: date-only edit preserves exact seconds')
}

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', () => check(win).then(() => app.exit(0), error => {
    console.error(error)
    app.exit(1)
  }))
})
setTimeout(() => app.exit(2), 30000)
require('../dist/main/main.js')
