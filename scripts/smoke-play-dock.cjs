// npm run build 后通过 Electron 运行。隔离游戏库和快捷键，用短命子进程模拟游戏。
const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const { initDatabase } = require('./load-fixture.cjs')("export { initDatabase } from './src/main/database'")
const root = fs.mkdtempSync(path.join(app.getPath('temp'), 'vexus-dock-smoke-'))
app.setPath('userData', root)
app.getAppPath = () => path.resolve(__dirname, '..')
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ screenshotHotkey: '' }))
const db = new (require('better-sqlite3'))(path.join(root, 'vexus.db'))
initDatabase(db)
db.prepare('INSERT INTO games(id, original_title, exe_path) VALUES (?,?,?)')
  .run('demo', '潮汐来信与特别特别长的游戏标题', process.execPath)
const routeName = '夏澄线 · 海边的约定与两个人迟到了许多年的夏日祭典'
db.prepare("INSERT INTO routes(id,game_id,name,color,status) VALUES ('route','demo',?,'#5d82d8','Playing')").run(routeName)
const spawn = cp.spawn
let life = 35000
let shortcut
const { globalShortcut, nativeImage, shell } = require('electron')
globalShortcut.register = (_, callback) => { shortcut = callback; return true }
globalShortcut.unregister = () => { shortcut = undefined }
shell.beep = () => {}
// 用合成 PNG 代替系统捕获，保留实际图片编码、缩略图协议和数据库。
function worker() {
  const { PassThrough } = require('node:stream')
  const child = new (require('node:events').EventEmitter)()
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  const png = nativeImage.createFromBitmap(Buffer.alloc(640 * 360 * 4, 255), { width:640, height:360 }).toPNG()
  child.stdin.on('data', () => child.stdout.write(png.toString('base64') + '\n'))
  child.kill = () => child.stdout.end()
  return child
}
cp.spawn = (file, args, options) => file === process.execPath && !args.length
  ? spawn(file, ['-e', 'setTimeout(() => {},' + life + ')'], {
      ...options, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    })
  : args?.includes('-EncodedCommand') ? worker() : spawn(file, args, options)

async function until(condition, label) {
  for (let i = 0; i < 160; i++) {
    if (await condition()) return
    await wait(60)
  }
  throw new Error(label)
}
async function check(main) {
  const js = code => main.webContents.executeJavaScript(code)
  const click = selector => js("document.querySelector('" + selector + "').click()")
  const route = async (url, selector) => {
    await js("location.hash='#/" + url + "'")
    await until(() => js("!!document.querySelector('" + selector + "')"), selector)
  }
  const dock = () => BrowserWindow.getAllWindows().find(w => w !== main)
  const panel = code => dock().webContents.executeJavaScript(code)
  async function dragTo(side) {
    const { screen } = require('electron')
    const original = screen.getCursorScreenPoint
    const rect = dock().getBounds()
    const area = screen.getDisplayMatching(rect).workArea
    let point = { x: rect.x + 19, y: rect.y + 22 }
    screen.getCursorScreenPoint = () => point
    try {
      const send = (type, x) => dock().webContents.sendInputEvent({
        type, button:'left', x, y:22, globalX:point.x, globalY:point.y,
        modifiers:type === 'mouseMove' ? ['leftButtonDown'] : [], clickCount:1
      })
      send('mouseDown', 19)
      await wait(50)
      point = { x:area.x + (side === 'left' ? 19 : area.width - 245), y:point.y }
      send('mouseMove', 30)
      await wait(60)
      send('mouseUp', 19)
      await until(async () => (await panel('window.playDock.snapshot()')).side === side, 'drag to ' + side)
    } finally {
      screen.getCursorScreenPoint = original
    }
  }
  async function traceSlide() {
    await panel(`(() => {
      const frames = window.slide = []
      const start = performance.now()
      const sample = () => {
        const rect = document.querySelector('.surface').getBoundingClientRect()
        const visible = Math.min(innerWidth,rect.right) - Math.max(0,rect.left)
        frames.push([innerWidth,Math.round(visible)])
        if (performance.now()-start < 1100) requestAnimationFrame(sample)
      }
      sample()
    })()`)
  }
  async function verifySlide(opening) {
    const trace = await panel('window.slide')
    if (await panel("matchMedia('(prefers-reduced-motion:reduce)').matches")) return
    const middle = trace.filter(([w,x]) => w >= 263 && x > 13 && x < 263)
    console.log(opening ? 'opening' : 'closing',middle.length,'intermediate frames')
    assert(middle.length >= 2, 'missing intermediate frames')
    assert(middle.every(([,x],i) => !i || (opening ? x >= middle[i-1][1] : x <= middle[i-1][1])))
  }
  // 仅替换测试进程读取的坐标，不移动桌面鼠标。高 DPI 下多次移动不能累积尺寸误差。
  async function checkDrag(width, height) {
    const { screen } = require('electron')
    const original = screen.getCursorScreenPoint
    const area = screen.getDisplayMatching(dock().getBounds()).workArea
    let point = { x: area.x + area.width - 6, y: area.y + 200 }
    screen.getCursorScreenPoint = () => point
    try {
      await panel("window.playDock.act('dragStart')")
      let maxWidth = 0, maxHeight = 0
      const viewports = new Set()
      for (let i = 1; i <= 120; i++) {
        point = { x: area.x + area.width - 6 - i, y: area.y + 200 + i }
        await panel("window.playDock.act('dragMove')")
        const rect = dock().getBounds()
        maxWidth = Math.max(maxWidth, rect.width)
        maxHeight = Math.max(maxHeight, rect.height)
        if (i % 19 === 0) {
          await wait(40)
          viewports.add(await panel("innerWidth + 'x' + innerHeight"))
        }
      }
      console.log('Drag', width, height, 'max', maxWidth, maxHeight, viewports)
      assert(maxWidth <= width + 2 && maxHeight <= height + 2)
      assert.deepEqual([...viewports], [width + 'x' + height])
    } finally {
      screen.getCursorScreenPoint = original
      await panel("window.playDock.act('dragCancel')")
    }
  }
  const waitDock = async () => {
    await until(() => !main.isVisible() && dock()?.isVisible(), 'dock ready')
    // 隔离实例被其他窗口遮挡时仍需采集真实动画帧。
    dock().webContents.setBackgroundThrottling(false)
    assert(!dock().isFocusable())
    assert.equal(dock().getBounds().width,12)
    assert(await panel('!!window.playDock && !window.launchAPI && !window.settingsAPI && !window.windowAPI'))
  }
  await until(() => js("!!document.querySelector('.window-controls')"), 'main ready')
  // 原生捕获单独验证，只允许当前临时应用自己的窗口，图片不写入磁盘。
  const { createCaptureWorker } = require('./load-fixture.cjs')(
    "export { createCaptureWorker } from './src/main/services/captureWindow'",
    { 'node:child_process': { spawn } })
  const native = createCaptureWorker()
  let nativeCaptured = false
  try {
    main.focus()
    await until(() => main.isFocused(), 'isolated capture target')
    assert.equal(await native.read(new Map([[process.pid, 0]])), null)
    main.focus()
    await until(() => main.isFocused(), 'restore native target after worker startup')
    await wait(120)
    const png = await native.read(new Map([[process.pid, Date.now()]]))
    // 原生截图独立于小窗用例，最后断言以便同时报告标题和交互结果。
    nativeCaptured = !!png && !nativeImage.createFromBuffer(png).isEmpty()
  } finally { native.close() }
  await route('settings','.settings-tabs')
  await js("[...document.querySelectorAll('.settings-tabs button')].find(b=>b.textContent==='游戏').click()")
  const setting = 'input[aria-label="启动游戏后自动贴边"]'
  for (const width of [770,1160]) {
    main.setSize(width,730)
    await wait(180)
    assert(await js("document.querySelector('" + setting + "').closest('.setting-row').scrollWidth <= document.querySelector('.setting-card').clientWidth"))
  }
  assert.equal(await js("window.settingsAPI.getSetting('autoDockOnLaunch')"),false)
  await click(setting)
  await until(() => js("window.settingsAPI.getSetting('autoDockOnLaunch')"), 'option persisted')
  await route('library','.quick-launch')
  await click('.quick-launch')
  await waitDock()
  const opened = await panel('window.playDock.snapshot()')
  await checkDrag(12,64)
  assert.equal(opened.title,'潮汐来信与特别特别长的游戏标题')
  assert(!dock().isFocused())
  await traceSlide()
  const enter = "document.querySelector('.dock').dispatchEvent(new PointerEvent('pointerenter', {pointerType:'mouse'}))"
  const leave = "document.querySelector('.dock').dispatchEvent(new PointerEvent('pointerleave'))"
  const expanded = "document.querySelector('.dock').classList.contains('expanded')"
  assert(await panel(enter + "; Promise.resolve().then(() => " + expanded + ")"), 'hover starts immediately')
  await until(() => dock().getBounds().width === 264,'hover expand')
  await wait(250)
  await verifySlide(true)
  await checkDrag(264,88)
  assert(await panel("document.querySelector('strong').scrollWidth>document.querySelector('strong').clientWidth && document.querySelector('.panel').scrollWidth<=innerWidth"))
  for (const theme of ['dark','sage','parchment','white']) {
    await panel("document.documentElement.dataset.theme = '" + theme + "'")
    assert(await panel("[...document.querySelectorAll('button,.game-timer')].every(e => {const r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight})"))
  }
  await panel(leave)
  await wait(30)
  await panel(enter)
  await wait(120)
  assert(await panel(expanded), 'brief departure cancels collapse')
  await panel("document.querySelector('[aria-pressed]').click()")
  await panel(leave)
  await wait(800)
  assert.equal(dock().getBounds().width,264)
  await panel("document.querySelector('.grip').click()")
  assert.equal((await panel('window.playDock.snapshot()')).side,'right','click keeps current edge')
  await dragTo('left')
  await panel("document.querySelector('[aria-pressed]').click()")
  await traceSlide()
  await panel(leave)
  await until(() => dock().getBounds().width === 12,'auto collapse')
  await verifySlide(false)
  await wait(350)
  await traceSlide()
  // 真实 Chromium 指针事件应经过捕获和释放，短按不能被误判为拖动。
  for (const type of ['mouseDown', 'mouseUp']) {
    dock().webContents.sendInputEvent({ type, button:'left', x:6, y:32, clickCount:1 })
  }
  await until(() => dock().getBounds().width === 264,'handle click')
  await wait(300)
  await verifySlide(true)
  if (!await panel("matchMedia('(prefers-reduced-motion:reduce)').matches")) {
    await panel(leave)
    await wait(135)
    assert(!await panel(expanded), 'collapse begins after short delay')
    assert.equal(dock().getBounds().width,264,'native window retained during slide')
    await panel(enter)
    await wait(380)
    assert.equal(dock().getBounds().width,264,'re-enter reverses collapse')
  }
  await panel("document.querySelector('[aria-pressed]').click()")
  await dragTo('right')
  await traceSlide()
  await panel("document.querySelector('[aria-label=收起到屏幕边缘]').click()")
  await until(() => dock().getBounds().width === 12,'manual collapse')
  await verifySlide(false)
  await panel("document.querySelector('.handle').click()")
  await wait(300)
  await panel("document.querySelector('[aria-pressed]').click()")
  await dragTo('left')
  void panel("document.querySelector('.restore').click()").catch(() => {})
  await until(() => main.isVisible() && !dock(),'restore')
  await click('[aria-label="贴边"]')
  await waitDock()
  await panel(enter)
  await wait(300)
  assert(await panel("!document.querySelector('[aria-label=本次截图]')"))
  await panel("document.querySelector('.capture').click()")
  const previewReady = () => panel("!!document.querySelector('.preview img')?.naturalWidth && !!document.querySelector('textarea')")
  async function clickEditor() {
    await until(previewReady, 'preview visible')
    assert(await panel("!document.querySelector('.done') && innerHeight === 312"), 'compact preview without done button')
    assert(!dock().isFocusable(), 'preview should not enable keyboard focus')
    assert(!dock().isFocused(), 'preview leaves keyboard with game')
    await wait(260)
    const point = await panel(`(() => {
      const r = document.querySelector('textarea').getBoundingClientRect()
      return { x: Math.round(r.left + 30), y: Math.round(r.top + 20), height: r.height }
    })()`)
    assert.equal(point.height, 54)
    for (const type of ['mouseDown','mouseUp']) {
      dock().webContents.sendInputEvent({type, button:'left', clickCount:1, x:point.x, y:point.y})
    }
    await until(() => panel("document.activeElement.tagName === 'TEXTAREA' && document.hasFocus()"), 'single click focuses editor')
    await until(() => panel("document.querySelector('.done')?.getBoundingClientRect().bottom <= innerHeight && innerHeight === 348"), 'done button visible after input click')
  }
  await until(previewReady, 'preview with route')
  const captureTime = () => panel("document.querySelector('.capture-info time').textContent.trim()")
  const capturedAt = db.prepare('SELECT captured_at FROM memories').pluck().get()
  const expectedTime = new Date(capturedAt).toTimeString().slice(0,8)
  assert.equal(await captureTime(), expectedTime)
  assert(await panel("document.querySelectorAll('.panel time').length === 1 && !document.querySelector('.elapsed,.game-timer')"))
  assert.equal(await panel("document.querySelector('.capture-info .route-name').title"), routeName)
  assert(await panel(`(() => {
    const tag = document.querySelector('.capture-info .route-name')
    const row = tag.parentElement
    return tag.scrollWidth > tag.clientWidth && row.scrollWidth <= row.clientWidth &&
      getComputedStyle(tag, '::before').backgroundColor === 'rgb(93, 130, 216)' &&
      row.offsetTop >= document.querySelector('.preview').offsetTop + 170 &&
      row.offsetTop + row.offsetHeight <= document.querySelector('textarea').offsetTop
  })()`))
  await clickEditor()
  await panel(leave)
  await wait(4300)
  assert(dock().isFocused() && await previewReady(), 'empty focused input stays open')
  assert.equal(await captureTime(), expectedTime, 'capture time stays fixed while editing')
  await checkDrag(320,348)
  assert(await panel("document.querySelector('.panel').scrollHeight <= innerHeight && document.querySelector('.panel').scrollWidth <= innerWidth"))
  const type = text => panel("constInput = document.querySelector('textarea'); constInput.value = " + JSON.stringify(text) + "; constInput.dispatchEvent(new Event('input'))")
  const inputSize = () => panel(`(() => {
    const field = document.querySelector('textarea')
    return [field.offsetHeight, field.scrollHeight > field.clientHeight,
      getComputedStyle(field, '::-webkit-scrollbar').width,
      getComputedStyle(field, '::-webkit-scrollbar-button').display]
  })()`)
  async function verifyEditorHeight(height) {
    await until(() => Math.abs(dock().getBounds().height - height) <= 2, 'native height ' + height)
    await until(() => panel('Math.abs(innerHeight - ' + height + ') <= 1'), 'viewport height ' + height)
    assert.equal(await panel("document.querySelector('.preview').offsetHeight"), 170)
    assert(await panel("document.querySelector('.done').getBoundingClientRect().bottom <= innerHeight"))
  }
  await verifyEditorHeight(348)
  await type('第一行\n第二行\n第三行')
  await verifyEditorHeight(368)
  assert.deepEqual((await inputSize()).slice(0, 2), [74, false])
  await type('自动换行'.repeat(80))
  await verifyEditorHeight(375)
  assert.deepEqual(await inputSize(), [81, true, '4px', 'none'])
  assert(await panel("document.querySelector('.done').getBoundingClientRect().bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth"))
  await type('')
  await verifyEditorHeight(348)
  assert.deepEqual((await inputSize()).slice(0, 2), [54, false])
  const rows = () => db.prepare('SELECT * FROM memories ORDER BY rowid').all()
  await panel(`for (const text of ['第','第一','第一张','第一张感想']) {
    const field = document.querySelector('textarea')
    field.value = text
    field.dispatchEvent(new Event('input'))
  }`)
  await wait(200)
  assert.equal(rows()[0].note, '', 'typing should not save')
  await js("window.settingsAPI.setSetting('screenshotHotkey', 'F9')")
  await shortcut()
  await until(() => rows().length === 2, 'second capture')
  assert(await panel("!document.querySelector('.navigation,.new,.discard,.status,[aria-label=上一张],[aria-label=下一张]')"))
  assert.equal(await panel("document.querySelector('textarea').value"), '第一张感想')
  await panel("document.querySelector('.done').click()")
  const preview = () => panel("document.querySelector('.preview img')?.getAttribute('src')")
  await until(async () => await preview() === rows()[1].image_path + '?thumb', 'show latest after saving')
  assert.deepEqual(rows().map(r => r.note), ['第一张感想',''])
  await panel(enter)
  await wait(300)
  await panel(leave)
  await wait(2100)
  assert(await panel(expanded), 'early departure must not shorten the three-second preview')
  await wait(1100)
  assert.equal(dock().getBounds().width, 12, 'early departure closes at the original deadline')
  await shortcut()
  await until(previewReady, 'preview reopened from handle')
  await panel(enter)
  await until(async () => rows().length === 3 && await preview() === rows()[2].image_path + '?thumb', 'replace untouched screenshot')
  assert(!dock().isFocusable())
  await wait(4300)
  assert(await previewReady(), 'hover keeps preview open beyond timeout')
  await panel(leave)
  await wait(30)
  await panel(enter)
  await wait(350)
  assert(await previewReady(), 'quick re-entry cancels preview collapse')
  await panel(leave)
  await wait(35)
  assert(await panel(expanded), 'late departure still waits for the 80ms grace period')
  await wait(465)
  assert.equal(dock().getBounds().width, 12, 'preview collapses shortly after leaving')
  assert.equal(rows()[2].note, '')
  await shortcut()
  await clickEditor()
  await type('收起时保存')
  assert.equal(rows()[3].note, '')
  await panel("document.querySelector('[aria-label=收起到屏幕边缘]').click()")
  await until(() => dock().getBounds().width === 12, 'save and collapse without confirmation')
  assert.deepEqual(rows().map(r => r.note), ['第一张感想','','','收起时保存'])
  dock().webContents.sendInputEvent({ type: 'mouseMove', x: 420, y: 400 })
  await shortcut()
  await until(previewReady, 'unattended preview')
  await wait(2500)
  assert(await previewReady(), 'unattended preview stays visible briefly')
  await until(() => dock().getBounds().width === 12, 'unattended preview returns to edge')
  const second = await panel('window.playDock.snapshot()')
  assert.equal(second.startedAtMs,opened.startedAtMs)
  assert.equal(second.side,'left')
  app.emit('second-instance')
  await until(() => main.isVisible() && !dock(),'second instance restore')
  await click('[aria-label="贴边"]')
  await waitDock()
  dock().destroy()
  await until(() => main.isVisible() && !dock(),'unexpected close')
  await until(() => js("document.body.innerText.includes('小窗暂时不可用')"), 'error message')
  await js("document.querySelector('dialog button').click()")
  await click('[aria-label="贴边"]')
  await waitDock()
  await panel(enter)
  await wait(300)
  assert(await panel("document.querySelector('.stop').getBoundingClientRect().right < document.querySelector('.restore').getBoundingClientRect().left"))
  await panel("document.querySelector('.stop').click()")
  assert.equal(await panel("document.querySelector('.confirm > span').textContent"), '确认要停止游戏吗？')
  await panel("document.querySelector('.cancel').click()")
  assert.equal((await panel('window.playDock.snapshot()')).startedAtMs, opened.startedAtMs)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n,0)
  await panel("document.querySelector('.stop').click()")
  void panel("document.querySelector('.confirm-stop').click()").catch(() => {})
  await until(() => main.isVisible() && !dock(),'forced stop')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n,1)
  db.exec("UPDATE games SET nsfw=1; UPDATE routes SET status='Completed'")
  life = 2400
  await route('game/demo','.launch-btn')
  await click('.launch-control .launch-btn')
  await waitDock()
  assert.equal((await panel('window.playDock.snapshot()')).title, opened.title)
  await panel(enter)
  await until(() => panel("document.querySelector('.panel strong')?.textContent").then(title => title === opened.title), 'NSFW game title')
  assert(await panel("!window.playDock.recent && !document.querySelector('textarea')"))
  await shortcut()
  await clickEditor()
  assert(await panel("document.querySelector('.capture-info').textContent.includes('未关联线路')"))
  await type('退出时未确认')
  await until(() => main.isVisible() && !dock(),'natural stop')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n,2)
  assert.equal(rows()[5].note,'')
  await js("[...document.querySelectorAll('.tabs button')].find(b => b.textContent==='回忆').click()")
  await until(() => js("document.querySelectorAll('.memories .card').length === 6"), 'all screenshots saved')
  assert.deepEqual(await js("[...document.querySelectorAll('.memories .card .note')].map(el => el.textContent)"), ['收起时保存','第一张感想'])
  assert.equal(rows().length,6)
  console.log('PASS: instant editing, single screenshot, save on collapse and main window handoff')
  console.log('PASS: settings, library, bounds, hover, pin, return, re-entry, game titles and both exit paths')
  assert(nativeCaptured, 'native window capture')
}
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', () => check(win).then(() => app.exit(0), error => {
    console.error(error)
    for (const w of BrowserWindow.getAllWindows()) console.error(w.webContents.getURL(), w.getBounds(),w.isVisible())
    app.exit(1)
  }))
})
setTimeout(() => app.exit(2), 45000)
require('../dist/main/main.js')
