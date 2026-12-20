// 构建后用项目 Electron 运行，仅访问独立临时游戏库。
const { app } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { initDatabase, formatLocalDate } = require('./load-fixture.cjs')(`
  export { initDatabase } from './src/main/database'
  export { formatLocalDate } from './src/shared/utils'
`)
const root = fs.mkdtempSync(path.join(app.getPath('temp'), 'vexus-dashboard-'))
app.setPath('userData', root)
app.setLoginItemSettings = () => {}
app.getLoginItemSettings = () => ({ openAtLogin: false })
const db = new (require('better-sqlite3'))(path.join(root, 'vexus.db'))
initDatabase(db)
const today = new Date()
db.prepare('INSERT INTO games(id, original_title, extra_playtime) VALUES (?, ?, ?)')
  .run('demo', '统计测试'.repeat(20), 1800)
db.prepare('INSERT INTO sessions(id, game_id, local_date, duration) VALUES (?, ?, ?, ?)')
  .run('session', 'demo', formatLocalDate(today), 3600)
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
  const click = selector => js(`document.querySelector('${selector}').click()`)
  const tab = n => click('.page-tabs button:nth-child(' + n + ')')
  const fits = async () => {
    await wait(140)
    assert.ok(await js(`[...document.querySelectorAll('.main-content, .card, .range-nav, .game-rows li, .kpi-value')]
      .every(el => el.scrollWidth <= el.clientWidth + 1)`), '卡片或统计文本横向溢出')
    assert.ok(await js(`[...document.querySelectorAll('.chart-panel canvas')].every(c => c.width && c.height)`))
  }
  await js("location.hash='#/dashboard'")
  await until("!!document.querySelector('.heatmap-grid .level-2') && !!document.querySelector('.row-time')")
  assert.deepEqual(await js("[...document.querySelectorAll('.kpi-value')].map(el=>el.textContent)"),
    ['1h0m', '1天', '1h30m', '1部'])
  for (const width of [680, 1320]) {
    win.setSize(width, 670)
    await tab(1)
    await until("document.querySelector('.row-time')?.textContent === '1h30m'")
    await fits()
    assert.equal(await js("document.querySelectorAll('.overview-charts canvas').length"), 2)
    assert.equal(await js("getComputedStyle(document.querySelector('.kpi-row')).gridTemplateColumns.split(' ').length"),
      width === 680 ? 2 : 4)
    await js("document.querySelector('.heatmap-grid .level-2').dispatchEvent(new PointerEvent('pointerenter'))")
    await until("document.querySelector('.playtime-tooltip')?.innerText.includes('1h0m')")
    for (const n of [2, 3, 4]) {
      await tab(n)
      await until("document.querySelector('.row-time')?.textContent === '1h0m' && !!document.querySelector('.range-arrow:disabled')")
      await fits()
      await click('.range-arrow')
      await until("!!document.querySelector('.empty-hint')")
      await click('.range-arrow:last-child')
      await until("!!document.querySelector('.row-time')")
    }
  }
  await tab(1)
  await until("!!document.querySelector('.row-rank')")
  await js("document.querySelector('.main-content').scrollTop = 120")
  await wait(100)
  await click('.game-rows li')
  await until("location.hash.includes('from=dashboard') && !!document.querySelector('.back-btn')")
  await click('.back-btn')
  await until("document.querySelector('.dashboard-layout .main-content')?.scrollTop === 120")
  console.log('PASS: dashboard metrics, tooltip, responsive layout, navigation, empty periods and scroll restoration')
}

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', () => check(win).then(() => app.exit(0), error => {
    console.error(error)
    app.exit(1)
  }))
})
setTimeout(() => app.exit(2), 30000)
require('../dist/main/main.js')
