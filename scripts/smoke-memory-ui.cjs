// npm run build 后用 Electron 运行此检查。真实鼠标悬停和滚动条需要 Chromium 布局引擎。
const { app } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { initDatabase } = require('./load-fixture.cjs')("export { initDatabase } from './src/main/database'")
const root = fs.mkdtempSync(path.join(app.getPath('temp'), 'vexus-memory-smoke-'))
app.setPath('userData', root)
app.setLoginItemSettings = () => {}
app.getLoginItemSettings = () => ({ openAtLogin: false })
const db = new (require('better-sqlite3'))(path.join(root, 'vexus.db'))
initDatabase(db)
db.exec("INSERT INTO games(id, original_title) VALUES ('demo','回忆测试')")
db.exec("INSERT INTO routes(id,game_id,name,type,color) VALUES ('r','demo','共通线','common','#5d82d8')")
db.close()

async function check(win) {
  const js = code => win.webContents.executeJavaScript(code)
  // 窗口缩放后系统可能重新派发光标位置，等待悬停状态稳定。
  async function hover(point, selector) {
    win.focus()
    win.webContents.focus()
    for (let i = 0; i < 8; i++) {
      win.webContents.sendInputEvent({ type: 'mouseMove', ...point, x: point.x + i })
      await wait(60)
      if (await js(`document.querySelector('${selector}').matches(':hover')`)) return
    }
    console.log(point, win.getSize(), await js(`[document.hasFocus(),document.elementFromPoint(${point.x},${point.y})?.className,document.querySelector(':hover')?.tagName]`))
    throw new Error('无法悬停 ' + selector)
  }
  const until = async condition => {
    for (let i = 0; i < 80; i++) {
      if (await js(condition)) return
      await wait(50)
    }
    throw new Error(condition)
  }
  await until("document.querySelector('#app')?.innerText.length > 0")
  await js("location.hash='#/game/demo'")
  await until("!!document.querySelector('.tabs')")
  await js("[...document.querySelectorAll('.tabs button')].find(b => b.textContent==='回忆').click()")
  await until("!!document.querySelector('.memories .add')")
  await js("document.querySelector('.memories .add').click()")
  await until("document.activeElement.matches('.choose')")
  const clickBackdrop = () => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 8, y: 320 })
    for (const type of ['mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: 8, y: 320 })
    }
  }
  await until("document.querySelectorAll('dialog option').length === 2")
  assert.ok(await js(`['select', 'option:first-child'].every(selector => {
    const dot = getComputedStyle(document.querySelector('dialog ' + selector), '::before')
    return dot.width === '9px' && dot.borderTopStyle === 'solid' && dot.backgroundColor === 'rgba(0, 0, 0, 0)'
  })`))
  clickBackdrop()
  await wait(100)
  assert.ok(await js("document.querySelector('dialog.editing')?.open"))
  for (const action of ['.close', 'footer button:first-child', 'Escape']) {
    await js(`(() => {
      const field = document.querySelector('textarea')
      field.value = '草稿'
      field.dispatchEvent(new Event('input'))
    })()`)
    if (action === 'Escape') await js("document.querySelector('dialog').requestClose()")
    else await js(`document.querySelector('dialog ${action}').click()`)
    await until("!document.querySelector('dialog[open]')")
    await js("document.querySelector('.memories .add').click()")
    await until("document.activeElement.matches('.choose')")
  }
  // 模拟系统文件选择器取消，空表单不能被关闭，已有草稿也不能弹出放弃提示。
  const cancelPicker = async () => {
    await js("document.querySelector('.picker input[type=file]').dispatchEvent(new Event('cancel', { bubbles: true }))")
    await wait(80)
    assert.ok(await js("document.querySelector('dialog.editing')?.open && !document.querySelector('.error-dialog')"))
  }
  await cancelPicker()
  const initialHeight = await js("document.querySelector('textarea').clientHeight")
  // 直接派发浏览器粘贴事件，避免修改用户系统剪贴板。
  const paste = () => js(`(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    const png = await new Promise(resolve => canvas.toBlob(resolve))
    const transfer = new DataTransfer()
    transfer.items.add(new File([png], 'image', { type: 'image/png' }))
    return document.activeElement.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: transfer, bubbles: true, cancelable: true }))
  })()`)
  assert.equal(await paste(), false)
  await until("document.querySelector('.picker img')?.naturalWidth === 640")
  assert.equal(await js(`(() => {
    const text = new DataTransfer()
    text.setData('text/plain', '感想')
    return document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: text, bubbles: true, cancelable: true }))
  })()`), true)
  await js(`(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 600
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#4586b2'
    ctx.fillRect(0, 0, 800, 600)
    ctx.fillStyle = 'white'
    ctx.fillText('4:3', 12, 590)
    const select = document.querySelector('dialog select')
    select.selectedIndex = 1
    select.dispatchEvent(new Event('change'))
    const png = await new Promise(resolve => canvas.toBlob(resolve))
    const transfer = new DataTransfer()
    transfer.items.add(new File([png], 'test.png', { type: 'image/png', lastModified: 1700000123456 }))
    document.querySelector('.picker').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }))
    const note = document.querySelector('textarea')
    note.value = '感想\\n'.repeat(100)
    note.dispatchEvent(new Event('input'))
  })()`)
  await until("document.querySelector('.picker img')?.naturalWidth > 0")
  await cancelPicker()
  assert.ok(await js("document.querySelector('.picker img').naturalWidth === 800 && document.querySelector('textarea').value.length > 0"))
  const checkFields = async () => {
    assert.deepEqual(await js(`(() => {
      const close = document.querySelector('dialog.editing .close')
      return [close.offsetWidth, close.offsetHeight, getComputedStyle(close).borderRadius]
    })()`), [36, 36, '8px'])
    const fields = await js(`[...document.querySelectorAll('dialog .fields input, dialog .fields select')].map(el => {
      const rect = el.getBoundingClientRect()
      return { top: rect.top, left: rect.left, right: rect.right }
    })`)
    assert.equal(fields.length, 3)
    assert.ok(fields.every(field => field.top === fields[0].top))
    assert.ok(fields[0].right < fields[1].left && fields[1].right < fields[2].left)
    assert.equal(await js("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth"), true)
  }
  assert.equal(await js("document.querySelector('input[type=time]').value"), new Date(1700000123456).toTimeString().slice(0, 8))
  const scroll = selector => js(`(() => {
    const el = document.querySelector('${selector}')
    return [el.scrollHeight > el.clientHeight, getComputedStyle(el, '::-webkit-scrollbar').width]
  })()`)
  for (const width of [710, 1360]) {
    win.setSize(width, 740)
    win.focus()
    await wait(200)
    await checkFields()
    assert.ok(await js("document.querySelector('textarea').clientHeight") > initialHeight)
    assert.equal(await js("getComputedStyle(document.querySelector('dialog select'),'::before').backgroundColor"), 'rgb(93, 130, 216)')
    assert.equal(await js("getComputedStyle(document.querySelector('.picker')).borderStyle"), 'none')
    const point = await js(`(() => {
      const r = document.querySelector('.choose').getBoundingClientRect()
      return { x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2) }
    })()`)
    await hover(point, '.choose')
    assert.equal(await js("getComputedStyle(document.querySelector('.choose')).backgroundColor"), 'rgba(0, 0, 0, 0)')
    assert.deepEqual(await scroll('textarea'), [true, '5px'])
  }
  await js("document.querySelector('dialog .primary').click()")
  await until("!!document.querySelector('.memories .card img')")
  await until("document.querySelector('.card img').naturalWidth === 480")
  assert.equal(await js("document.querySelector('.card img').naturalHeight"), 360)
  assert.equal(await js("getComputedStyle(document.querySelector('.card .route-name'), '::before').backgroundColor"), 'rgb(93, 130, 216)')
  assert.equal(await js("document.querySelector('.card img').draggable"), false)
  assert.equal(await js("window.memoryAPI.list('demo').then(rows => rows[0].capturedAt)"), 1700000123456)
  async function selectRatio(ratio) {
    await js(`(() => {
      const select = document.querySelector('.memories header select')
      select.value = '${ratio}'
      select.dispatchEvent(new Event('change'))
    })()`)
    await until(`document.querySelector('.memories header select:enabled')?.value === '${ratio}'`)
    assert.equal(await js("document.querySelector('.memories header select').selectedOptions[0].text"), ratio.replace(':', ' : '))
  }
  // 一张卡片的两行感想应能在默认窗口完整显示，底部留白不应撑出滚动条。
  for (const width of [710, 1160, 1360]) {
    win.setSize(width, 730)
    await wait(180)
    const layout = await js(`(() => {
      const page = document.querySelector('.game-page')
      const note = document.querySelector('.memories .note')
      const original = note.textContent
      note.textContent = '一行感想'
      const oneLine = page.scrollHeight - page.clientHeight
      note.textContent = original
      return { oneLine, twoLines: page.scrollHeight - page.clientHeight,
        bottomGap: page.clientHeight - document.querySelector('.memories .caption').getBoundingClientRect().bottom,
        lines: note.clientHeight / parseFloat(getComputedStyle(note).lineHeight) }
    })()`)
    assert.equal(layout.lines, 2)
    assert.equal(layout.oneLine, 0)
    assert.equal(layout.twoLines, 0, `${width}px 窗口下仍有 ${layout.bottomGap}px 留白却出现滚动条`)
    for (const [ratio, value] of [['4:3', 4/3], ['16:9', 16/9]]) {
      await selectRatio(ratio)
      await until(`(() => {
        const frame = document.querySelector('.memories .image').getBoundingClientRect()
        return Math.abs(frame.width - frame.height * ${value}) < 1
      })()`)
      assert.equal(await js("window.databaseAPI.getGame('demo').then(game => game.aspectRatio)"), ratio)
      assert.equal(await js("document.querySelector('.memories header').scrollWidth <= document.querySelector('.memories header').clientWidth"), true)
    }
  }
  await js(`(async () => {
    const canvas = document.createElement('canvas')
    for (const [width,height] of [[300,700],[1280,720],[1600,450]]) {
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#568e84'
      ctx.fillRect(0,0,width,height)
      const blob = await new Promise(resolve => canvas.toBlob(resolve))
      await window.memoryAPI.create('demo', { capturedAt: 1700000000000-width, note: width === 1280 ? '一行感想' : '', routeId: null },
        new Uint8Array(await blob.arrayBuffer()))
    }
    document.querySelector('.tabs button').click()
  })()`)
  await until("!document.querySelector('.memories')")
  // 在临时库中模拟一张只有原图的旧回忆。
  const legacyName = path.basename(await js("window.memoryAPI.list('demo').then(rows => rows[1].imagePath)"))
  const legacyThumb = path.join(root, 'media', 'demo', '.thumb-' + legacyName)
  fs.unlinkSync(legacyThumb)
  await js("[...document.querySelectorAll('.tabs button')].find(b => b.textContent==='回忆').click()")
  await until("document.querySelectorAll('.card img').length === 4")
  win.setSize(1160, 730)
  await until('window.innerWidth === 1160')
  for (const [ratio, count] of [['4:3', 4], ['16:9', 3]]) {
    await selectRatio(ratio)
    const positions = await js(`[...document.querySelectorAll('.memories .image')].map(el => el.getBoundingClientRect().top)`)
    assert.equal(positions.filter(top => top === positions[0]).length, count)
    await js("document.querySelector('.memories .card').click()")
    await until("!!document.querySelector('dialog .note')")
    const dimensions = await js(`['dialog', 'dialog .frame'].map(selector => {
      const el = document.querySelector(selector)
      return [el.offsetWidth, el.offsetHeight]
    })`)
    assert.equal(dimensions[0][0], ratio === '4:3' ? 670 : 878)
    assert.deepEqual(dimensions[1], [ratio === '4:3' ? 624 : 832, 468])
    await js("document.querySelector('dialog .close').click()")
    await until("!document.querySelector('dialog[open]')")
  }
  await until("document.querySelectorAll('.card img')[1]?.naturalHeight === 700")
  assert.ok(!fs.existsSync(legacyThumb))
  assert.ok(await js("[...document.querySelectorAll('.card img')].every(img => getComputedStyle(img).objectFit==='contain')"))
  for (const width of [710, 1360]) {
    win.setSize(width, 740)
    await wait(180)
    await selectRatio('4:3')
    await wait(250)
    if (width === 710) assert.equal((await scroll('.game-page'))[0], true)
    const point = await js(`(() => {
      const frame = document.querySelector('.card .image')
      frame.scrollIntoView({ block: 'center', behavior: 'instant' })
      const r = frame.getBoundingClientRect()
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }
    })()`)
    await hover(point, '.card')
    await until("document.querySelector('.card img').getBoundingClientRect().width > document.querySelector('.card .image').getBoundingClientRect().width * 1.03")
    assert.equal(await js("getComputedStyle(document.querySelector('.card .image')).overflow"), 'hidden')
    assert.equal(await js("getComputedStyle(document.querySelector('.memories .edit')).opacity"), '1')
    // 真实点击让卡片获得焦点，直接调用 click() 无法复现弹窗关闭后的焦点恢复。
    for (const type of ['mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, ...point })
    }
    await until("!!document.querySelector('dialog .note')")
    assert.equal((await scroll('dialog'))[0], false)
    assert.deepEqual(await scroll('dialog .viewer'), [true, '4px'])
    assert.ok(await js("document.querySelector('dialog').offsetWidth <= Math.ceil(innerWidth * .94)"))
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 })
    if (width === 710) clickBackdrop()
    else await js("document.querySelector('dialog .close').click()")
    await until("document.activeElement.matches('.memories .card')")
    await until("getComputedStyle(document.querySelector('.card img')).transform === 'none'")
    assert.equal(await js("getComputedStyle(document.querySelector('.memories .edit')).opacity"), '0')
    for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: 'Tab' })
    await until("document.activeElement.matches('.memories .edit:focus-visible')")
    assert.equal(await js("getComputedStyle(document.activeElement).opacity"), '1')
  }
  await selectRatio('16:9')
  await js("document.querySelector('.card').click()")
  await until("!!document.querySelector('dialog .note')")
  await until("document.querySelector('dialog img')?.naturalWidth === 800")
  assert.equal(await js("getComputedStyle(document.querySelector('dialog .route-name'), '::before').backgroundColor"), 'rgb(93, 130, 216)')
  assert.equal(await js("document.querySelector('dialog img').draggable"), false)
  assert.equal((await scroll('dialog .note'))[0], false)
  assert.equal(await js("document.querySelector('dialog footer button').textContent.trim()"), '编辑')
  assert.equal(await js("document.activeElement.tagName"), 'DIALOG')
  assert.match(await js("document.querySelector('dialog time').textContent"), /^\d{4}\.\d\d\.\d\d \d\d:\d\d:\d\d$/)
  for (const [width, height] of [[1360,740], [710,600], [470,520]]) {
    win.setSize(width,height)
    await wait(180)
    const close = await js(`(() => {
      const button = document.querySelector('dialog header button')
      return [button.offsetWidth, button.offsetHeight, button.matches(':hover'), getComputedStyle(button).backgroundColor]
    })()`)
    assert.equal(close[0], close[1])
    assert.equal(close[2], false)
    assert.notEqual(close[3], 'rgba(0, 0, 0, 0)')
    assert.equal((await scroll('dialog'))[0], false)
    assert.deepEqual(await scroll('dialog .viewer'), [true, '4px'])
    const viewerSize = () => js("['dialog', 'dialog .stage'].map(s => document.querySelector(s).offsetHeight)")
    const size = await viewerSize()
    const arrowTop = () => js("document.querySelector('dialog .next').getBoundingClientRect().top")
    const bars = () => js("['dialog header','dialog footer'].map(s => document.querySelector(s).getBoundingClientRect().top)")
    const fixed = await bars()
    const top = await arrowTop()
    assert.ok(await js("document.querySelector('dialog .note').clientHeight > parseFloat(getComputedStyle(document.querySelector('dialog .note')).lineHeight)"))
    await js("document.querySelector('dialog .viewer').scrollTop = 96")
    assert.ok(await arrowTop() < top)
    assert.deepEqual(await bars(), fixed)
    await js("document.querySelector('dialog .viewer').scrollTop = document.querySelector('dialog .viewer').scrollHeight")
    assert.deepEqual(await bars(), fixed)
    assert.ok(await js("document.querySelector('dialog .note').getBoundingClientRect().bottom <= document.querySelector('dialog footer').getBoundingClientRect().top"))
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft']) {
      await js(`document.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown', {key:'${key}'}))`)
      assert.equal(await arrowTop(), top)
      assert.equal(await js("document.querySelector('dialog .viewer').scrollTop"), 0)
      assert.deepEqual(await viewerSize(), size)
      if (key === 'ArrowRight') assert.equal((await scroll('dialog .viewer'))[0], false)
    }
  }
  await js("document.querySelector('dialog .viewer').scrollTop = document.querySelector('dialog .viewer').scrollHeight")
  await js("document.querySelector('dialog footer button').click()")
  await until("document.activeElement.matches('textarea')")
  assert.equal(await js("document.querySelector('dialog').scrollTop"), 0)
  await checkFields()
  await cancelPicker()
  assert.equal((await scroll('dialog'))[0], false)
  await js(`for (const [type,value] of [['date','2030-01-02'],['time','00:00']]) {
    const el = document.querySelector('input[type=' + type + ']')
    el.value = value
    el.dispatchEvent(new Event('input'))
  }`)
  await js("document.querySelector('dialog .primary').click()")
  await until("document.querySelector('dialog time')?.textContent === '2030.01.02 00:00:00'")
  assert.equal(await js("window.memoryAPI.list('demo').then(rows => rows[0].capturedAt)"), new Date(2030,0,2).getTime())
  await js("document.querySelector('dialog footer button').click()")
  await until("document.activeElement.matches('textarea')")
  assert.equal(await paste(), false)
  await until("document.querySelector('.picker img')?.naturalWidth === 640")
  await js("document.querySelector('dialog form footer button:nth-child(2)').click()")
  await until("document.activeElement.matches('dialog')")
  await js("document.querySelector('.stage').dispatchEvent(new PointerEvent('pointermove'))")
  await until("getComputedStyle(document.querySelector('.next')).opacity === '1'")
  const arrowCenter = await js(`(() => {
    const rect = document.querySelector('dialog .next').getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  await hover(arrowCenter, 'dialog .next')
  await wait(2000)
  assert.ok(await js("document.querySelector('dialog .next:hover') && getComputedStyle(document.querySelector('dialog .next')).opacity === '1'"))
  await hover({ ...arrowCenter, x: arrowCenter.x - 60 }, 'dialog .stage')
  await until("getComputedStyle(document.querySelector('.next')).opacity === '0'")
  win.setSize(1160,730)
  await wait(200)
  const viewerWidth = await js("document.querySelector('dialog').offsetWidth")
  for (const width of [300,1280,1600]) {
    await js("document.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight'}))")
    await until("document.querySelector('dialog img')?.naturalWidth === " + width)
    assert.equal(await js("document.querySelector('dialog .note').textContent.trim()"), width === 1280 ? '一行感想' : '•')
    assert.equal(await js("document.querySelector('dialog footer button').textContent.trim()"), '编辑')
    assert.equal(await js("document.querySelector('dialog').offsetWidth"), viewerWidth)
    if (width === 1280) {
      const [w, h] = await js("Array.from(document.querySelectorAll('dialog .frame'), el => [el.clientWidth, el.clientHeight])[0]")
      assert.ok(w > 0 && w * 9 === h * 16, `画面比例错误 ${w} × ${h}`)
    }
    assert.equal(await js("getComputedStyle(document.querySelector('dialog img')).objectFit"), 'contain')
  }
  await js(`for (const key of ['ArrowLeft','ArrowLeft','ArrowLeft','ArrowRight']) {
    document.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown', {key}))
  }`)
  await until("document.querySelector('dialog img')?.naturalWidth === 300 && document.querySelectorAll('dialog img').length === 1")
  // 回到第一张后按钮消失，后续连击仍落在原位置。
  const prev = await js(`(() => {
    const rect = document.querySelector('dialog .prev').getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  await hover(prev, 'dialog .prev')
  for (const clickCount of [1, 2, 3]) {
    for (const type of ['mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, button: 'left', clickCount, ...prev })
    }
    await wait(50)
  }
  await until("!document.querySelector('dialog .prev')")
  assert.equal(await js("getSelection().isCollapsed"), true, '连击切图不应产生选区')
  const next = await js(`(() => {
    const rect = document.querySelector('dialog .next').getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })()`)
  await hover(next, 'dialog .next')
  for (const clickCount of [1, 2, 3]) {
    for (const type of ['mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, button: 'left', clickCount, ...next })
    }
    await wait(50)
    assert.equal(await js("getSelection().isCollapsed"), true, '连击下一张不应产生选区')
  }
  console.log('PASS: preview, focus, route color, scrollbars, timestamp, navigation and image proportions')
}

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', () => check(win).then(() => app.exit(0), error => {
    console.error(error)
    app.exit(1)
  }))
})
setTimeout(() => app.exit(2), 30000)
require('../dist/main/main.js')
