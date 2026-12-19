// npm run build 后用 Electron 运行此检查。使用独立数据库验证线路编辑器的布局和保存。
const { app } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { initDatabase } = require('./load-fixture.cjs')("export { initDatabase } from './src/main/database'")
const root = fs.mkdtempSync(path.join(app.getPath('temp'), 'vexus-route-smoke-'))
app.setPath('userData', root)
app.setLoginItemSettings = () => {}
app.getLoginItemSettings = () => ({ openAtLogin: false })
const db = new (require('better-sqlite3'))(path.join(root, 'vexus.db'))
initDatabase(db)
db.exec("INSERT INTO games(id, original_title) VALUES ('demo','线路测试')")
db.close()

async function check(win) {
  const js = code => win.webContents.executeJavaScript(code)
  const until = async condition => {
    for (let i = 0; i < 80; i++) {
      if (await js(condition)) return
      await wait(50)
    }
    throw new Error(condition)
  }
  await until("document.querySelector('#app')?.innerText.length > 0")
  await js("location.hash='#/game/demo'")
  const open = async () => {
    await until("!!document.querySelector('[aria-label=编辑线路]:enabled')")
    await js("document.querySelector('[aria-label=编辑线路]').click()")
    await until("!!document.querySelector('#route-editor-title')")
  }
  const click = async label => {
    const clicked = await js(`(() => {
      const button = [...document.querySelectorAll('.modal button')].find(b => b.title === '${label}' || b.innerText.trim() === '${label}')
      button?.click()
      return !!button
    })()`)
    assert.ok(clicked, '未找到按钮 ' + label)
  }
  const addRoot = () => js(`{
    const canvas = document.querySelector('.modal .tree-scroll')
    const { left, bottom } = canvas.getBoundingClientRect()
    canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: left + 90, clientY: bottom - 65 }))
  }`)
  // 节点定位会触发滚动，等布局稳定后再打开连线菜单。
  const openEdge = async () => {
    await js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))")
    await js("document.querySelector('.edge-hit').dispatchEvent(new MouseEvent('click',{bubbles:true}))")
    await until("!!document.querySelector('.edge-menu')")
  }
  const name = value => js(`{
    const el = document.querySelector('.name-input')
    el.value = '${value}'
    el.dispatchEvent(new Event('input'))
    true
  }`)
  const selectNode = async index => {
    await js(`{
      const el = document.querySelectorAll('.editor-node')[${index}]
      el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))
      window.dispatchEvent(new PointerEvent('pointerup'))
      true
    }`)
  }
  win.setMinimumSize(560, 460)
  await open()
  assert.ok(await js("!document.querySelector('.tray')"))
  assert.ok(await js("!document.querySelector('.modal > header .summary, .toolbar [title=添加独立线路]')"))
  await addRoot()
  await name('个人线 A')
  await js("document.querySelector('aside select').value = 'character'; document.querySelector('aside select').dispatchEvent(new Event('change'))")
  await click('添加子线路')
  await name('结局 B')
  const lockHeaderHeight = () => js("document.querySelector('.fields section header').getBoundingClientRect().height")
  const emptyHeaderHeight = await lockHeaderHeight()
  const emptyLock = () => js(`!!document.querySelector('.fields .pick') &&
    !document.querySelector('.lock-mode, .prerequisite-tags, .fields section header button') &&
    !document.querySelector('.fields section').innerText.includes('尚未添加前置线路')`)
  assert.ok(await emptyLock())
  await click('从画布选择前置线路')
  await selectNode(0)
  assert.ok(await js("!!document.querySelector('.dependency')"))
  assert.ok(await js(`(() => {
    const button = document.querySelector('.editor-node.selected .finish-picking')
    const rect = button.getBoundingClientRect()
    const node = button.parentElement.getBoundingClientRect()
    return !!button.querySelector('.lucide-check') && rect.left >= node.right &&
      Math.abs(rect.top + rect.height / 2 - node.top - node.height / 2) < 1 &&
      button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)) &&
      !document.querySelector('.modal .child, .toolbar .primary')
  })()`), '完成对勾应位于当前线路右侧并可点击')
  await click('完成')
  assert.ok(await js("!!document.querySelector('.selected .child') && !document.querySelector('.finish-picking')"))
  assert.equal(await js("document.querySelector('.lock-mode input:checked').value"), 'all')
  await js("document.querySelector('.lock-mode input[value=any]').click()")
  assert.equal(await js("document.querySelector('.lock-mode input:checked').value"), 'any')
  await js("document.querySelector('.lock-mode input[value=all]').click()")
  assert.equal(await js("document.querySelector('.lock-mode input:checked').value"), 'all')
  assert.equal(await lockHeaderHeight(), emptyHeaderHeight, '选择前置线路不应撑高剧情锁标题行')
  await selectNode(0)
  await click('从画布选择前置线路')
  assert.ok(await js("document.querySelectorAll('.editor-node')[1].classList.contains('blocked')"))
  await click('完成')
  await addRoot()
  await name('第二条用于验证换行的前置线路')
  await selectNode(1)
  await js("document.querySelector('.pick').click()")
  await selectNode(2)
  await click('完成')
  for (const [width, height] of [[1280, 800], [1280, 680], [1280, 620], [1024, 560], [680, 520]]) {
    win.setSize(width, height)
    await until(`Math.abs(innerWidth - ${width}) <= 3 && Math.abs(innerHeight - ${height}) <= 4`)
    const overflow = await js(`[...document.querySelectorAll('.modal, .toolbar, .modal aside, .fields, .modal footer, .editor-node-copy')].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName)`)
    assert.deepEqual(overflow, [])
    assert.ok(await js(`(() => {
      const tags = document.querySelector('.prerequisite-tags').getBoundingClientRect()
      const mode = document.querySelector('[aria-label=解锁条件]').getBoundingClientRect()
      const [first, second] = document.querySelectorAll('.prerequisite-tags li')
      const pick = document.querySelector('.fields .pick').getBoundingClientRect()
      return mode.bottom <= pick.top && pick.bottom <= tags.top && first.offsetTop < second.offsetTop
    })()`), '两行前置标签应在解锁条件下方')
    assert.deepEqual(await js("[...document.querySelectorAll('.modal > header > button')].map(b => [b.offsetWidth, b.offsetHeight])"), [[32, 32], [32, 32]])
    assert.ok(await js(`(() => {
      const button = document.querySelector('aside .actions .danger')
      const fields = document.querySelector('.fields')
      const rect = button.getBoundingClientRect()
      return !fields.querySelector('input[type=checkbox]') && fields.scrollTop === 0 &&
        rect.top >= fields.getBoundingClientRect().bottom && rect.bottom <= document.querySelector('aside').getBoundingClientRect().bottom &&
        button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })()`), '删除按钮应无需滚动即可点击')
    if (width > 850) {
      assert.ok(await js("document.querySelector('.fields').scrollHeight <= document.querySelector('.fields').clientHeight"), '宽窗口两行标签应无需滚动')
    }
    console.log('Layout', await js("[innerWidth, innerHeight, document.querySelector('.modal .tree-scroll').clientHeight]"))
  }
  assert.equal(await js("document.querySelector('.pick').innerText.trim()"), '添加')
  await js("document.querySelectorAll('.prerequisite-tags button')[1].click()")
  assert.equal(await js("document.querySelector('.prerequisite-tags li span').innerText"), '个人线 A')
  assert.ok(await js("document.querySelector('.fields').scrollHeight <= document.querySelector('.fields').clientHeight + 1"), '窄窗口单行标签应完整显示')
  await selectNode(2)
  await click('删除线路')
  await selectNode(1)
  const selectedHeaderHeight = await lockHeaderHeight()
  await js("document.querySelector('.prerequisite-tags button').click()")
  assert.equal(await lockHeaderHeight(), selectedHeaderHeight, '移除最后一个标签不应改变剧情锁标题行高度')
  assert.ok(await emptyLock())
  await click('撤销')
  assert.equal(await js("document.querySelector('.prerequisite-tags li span').innerText"), '个人线 A')
  await click('清除')
  assert.ok(await emptyLock())
  await click('撤销')
  assert.ok(await js("!!document.querySelector('.lock-mode input:checked')"))
  await click('收起属性')
  await openEdge()
  await click('插入线路')
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 3)
  await click('撤销')
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 2)
  await openEdge()
  await click('断开连接')
  assert.equal(await js("document.querySelectorAll('.edge-hit').length"), 0)
  await click('撤销')
  await openEdge()
  await click('插入分叉点')
  await click('撤销')
  assert.equal(await js("document.querySelectorAll('.editor-fork').length"), 0)
  await click('重做')
  assert.equal(await js("document.querySelectorAll('.editor-fork').length"), 1)
  await click('保存')
  await until("!document.querySelector('#route-editor-title')")
  await until("document.querySelectorAll('.overview .route-node').length === 2")
  const progress = () => js(`(() => {
    const ring = document.querySelector('.routes-section h3 [role=progressbar]')
    return [ring.title, ring.querySelector('[stroke-dasharray]')?.getAttribute('stroke-dasharray') ?? null]
  })()`)
  assert.deepEqual(await progress(), ['已完成 0 条，共 2 条', null])
  for (const width of [1280, 680]) {
    win.setSize(width, 620)
    await until(`Math.abs(innerWidth - ${width}) <= 3`)
    assert.ok(await js(`(() => {
      const canvas = document.querySelector('.tree-canvas.overview')
      const box = canvas.getBoundingClientRect()
      const scroll = canvas.parentElement
      return Math.abs(box.left - scroll.getBoundingClientRect().left + scroll.scrollLeft) < 1 &&
        [...canvas.querySelectorAll('.route-node')].every(n => {
          const copy = n.querySelector('.route-copy')
          return Math.abs(copy.offsetLeft - parseFloat(getComputedStyle(n).paddingLeft)) <= 1 &&
            !n.title && !n.querySelector('svg') &&
            n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight
        })
    })()`))
    await js("document.querySelector('.overview .locked').click()")
    await until("!!document.querySelector('.lock-details:popover-open .details-heading .lock-icon.lucide-lock')")
    assert.ok(await js(`(() => {
      const panel = document.querySelector('.lock-details:popover-open')
      const heading = panel.querySelector('.details-heading')
      return panel.querySelector('.condition-count').innerText === '0 / 1' &&
        !panel.innerText.includes('未解锁') && !panel.querySelector('.details-footer, .status-select, .route-playtime') &&
        panel.querySelector('.condition-list li') && panel.scrollWidth <= panel.clientWidth &&
        heading.querySelector('strong').getBoundingClientRect().right < heading.querySelector('.lock-icon').getBoundingClientRect().left
    })()`))
    await js("document.querySelector('.lock-details').hidePopover()")
    await until("!document.querySelector('.overview .selected')")
  }
  await js("document.querySelector('.overview .locked').dispatchEvent(new MouseEvent('mouseenter'))")
  await js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))")
  assert.ok(await js("!document.querySelector('.overview.tracing, .overview .traced')"))
  await js("document.querySelector('.overview .locked').click()")
  await until("!!document.querySelector('.overview .prerequisite')")
  assert.ok(await js("!document.querySelector('.overview .dependency-edge, .overview .dependency-halo, .overview .traced') && getComputedStyle(document.querySelector('.overview .wire')).opacity === '1'"))
  await js("document.querySelector('.overview .locked').dispatchEvent(new MouseEvent('mouseleave')); document.querySelector('.overview .route-node').click()")
  await until("!!document.querySelector('.lock-details:popover-open select:enabled')")
  assert.ok(await js("!document.querySelector('.lock-details .lock-icon')"), '无解锁条件的线路不显示锁图标')
  const backgrounds = new Set()
  const selectedOutline = () => js("getComputedStyle(document.querySelector('.overview .route-node.selected')).outline")
  const defaultOutline = await selectedOutline()
  assert.match(defaultOutline, /solid/)
  for (const [status, icon] of [['NotStarted', 'circle'], ['Playing', 'circle-play'], ['OnHold', 'circle-pause'], ['Completed', 'circle-check']]) {
    if (status !== 'NotStarted') {
      assert.ok(await js(`(async () => {
        const select = document.querySelector('.status-select')
        select.value = '${status}'
        select.dispatchEvent(new Event('change'))
        await Promise.resolve()
        return select.disabled && !document.querySelector('.details-footer').textContent.includes('保存中')
      })()`), '保存时应禁用状态选择器且不显示保存中文字')
    }
    await until("!!document.querySelector('.overview .route-node[data-status=" + status + "]') && !!document.querySelector('.status-select:enabled') && !!document.querySelector('.status-icon.lucide-" + icon + "')")
    assert.ok(await js("!document.querySelector('.overview .route-node svg') && document.querySelector('.details-footer').scrollWidth <= document.querySelector('.details-footer').clientWidth"))
    // 等待状态切换的背景色过渡结束，避免读取动画起始色。
    await js("Promise.all(document.querySelector('.overview .route-node').getAnimations().map(a => a.finished)).then(() => true)")
    backgrounds.add(await js("getComputedStyle(document.querySelector('.overview .route-node')).backgroundColor"))
    if (status === 'Playing') {
      assert.ok(await js(`(() => {
        const node = document.querySelector('.overview .route-node[data-status=Playing]')
        const style = getComputedStyle(node)
        return style.boxShadow === 'none' &&
          style.borderTopColor === getComputedStyle(document.querySelector('.overview .locked')).borderTopColor
      })()`), '游玩中线路选中时应显示统一的选中轮廓，保留普通边框')
      await js("document.querySelector('.lock-details').hidePopover()")
      await until("getComputedStyle(document.querySelector('.overview .route-node[data-status=Playing]')).outlineStyle === 'none'")
      await js("document.querySelector('.overview .route-node[data-status=Playing]').click()")
      await until("!!document.querySelector('.overview .route-node.selected[data-status=Playing]') && !!document.querySelector('.lock-details:popover-open select:enabled')")
      assert.equal(await selectedOutline(), defaultOutline)
    }
  }
  assert.equal(backgrounds.size, 4)
  await until("!!document.querySelector('.overview .route-node[aria-label$=已解锁]')")
  assert.deepEqual(await progress(), ['已完成 1 条，共 2 条', '0.5 1'])
  await js("document.querySelector('.overview .route-node[aria-label$=已解锁]').click()")
  await until("!!document.querySelector('.lock-details:popover-open .details-heading .lock-icon.lucide-lock-open')")
  assert.ok(await js("document.querySelector('.condition-count').innerText === '1 / 1' && !!document.querySelector('.condition-list .completed svg') && !document.querySelector('.condition-list').innerText.includes('已完成')"))
  assert.ok(await js("!!document.querySelector('.lock-details .status-select:enabled') && !!document.querySelector('.lock-details .route-playtime') && !document.querySelector('.lock-details').innerText.includes('已解锁')"))
  await js("document.querySelector('.lock-details').hidePopover()")
  console.log('PASS: left alignment, detail status icons, no hover tracing, dependencies and unlock')
  await open()
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 2)
  assert.equal(await js("document.querySelectorAll('.editor-fork').length"), 1)
  await selectNode(1)
  await js("document.querySelector('.pick').click()")
  assert.ok(await js("document.querySelectorAll('.editor-node')[0].classList.contains('prerequisite')"))
  await click('完成')
  await openEdge()
  await click('断开连接')
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 2)
  await click('取消')
  await open()
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 2)
  await selectNode(1)
  const position = () => js("document.querySelector('.editor-node').style.top")
  const before = await position()
  const dragFirst = () => js(`{
    const el = document.querySelector('.editor-node')
    const { x, y } = el.getBoundingClientRect()
    for (const [type, dy] of [['pointerdown',0],['pointermove',20],['pointermove',60]]) {
      el.dispatchEvent(new PointerEvent(type, {bubbles:true,clientX:x+10,clientY:y+dy+10}))
    }
    true
  }`)
  const noSelection = () => js("!document.querySelector('.modal .selected, .modal .child, .modal aside')")
  const releaseFirst = () => js(`{
    const { x, y } = document.querySelector('.editor-node').getBoundingClientRect()
    window.dispatchEvent(new PointerEvent('pointerup', {clientX:x+10,clientY:y+10}))
  }`)
  await dragFirst()
  assert.ok(await noSelection(), '拖动其他线路时应清空选中并收起属性')
  await releaseFirst()
  assert.ok(await noSelection(), '拖动结束后不应自动选中')
  assert.notEqual(await position(), before)
  await selectNode(0)
  assert.ok(await js("document.querySelector('.editor-node').matches('.selected') && document.querySelector('.name-input').value === '个人线 A'"))
  assert.ok(await js("document.querySelector('.selected .child') && !document.querySelector('.editor-node:not(.selected) .child')"))
  await click('撤销')
  assert.equal(await position(), before)
  await selectNode(0)
  const firstSelected = () => js("!!document.querySelector('.editor-node.selected .child') && document.querySelector('.name-input')?.value === '个人线 A'")
  await dragFirst()
  assert.ok(await firstSelected(), '拖动已选线路时保留选中和属性')
  await releaseFirst()
  assert.ok(await firstSelected(), '松开后保留原选中线路')
  assert.notEqual(await position(), before)
  await click('撤销')
  assert.equal(await position(), before)
  // 删除独立根时，子线路和结局应能在概览及重开后的编辑器中继续显示。
  await addRoot()
  await name('番外篇')
  await js("document.querySelector('.selected .child').click()")
  await name('番外结局')
  await selectNode(2)
  await js("window.confirm = () => { throw Error('删除不应弹窗') }; void 0")
  await click('删除线路')
  assert.ok(await js("document.querySelector('.delete-notice')?.innerText.includes('番外篇')"))
  await js("document.querySelector('.delete-notice button').click()")
  assert.ok(await js("!document.querySelector('.delete-notice') && document.querySelectorAll('.editor-node').length === 4"))
  assert.equal(await js("document.querySelectorAll('.edge-hit').length"), 3)
  await selectNode(2)
  await click('删除线路')
  await addRoot()
  assert.ok(await js("!document.querySelector('.delete-notice')"))
  await click('撤销')
  await click('保存')
  await until("!document.querySelector('#route-editor-title')")
  await until("document.querySelectorAll('.routes-section .route-node').length === 3")
  assert.ok(await js("document.querySelector('.routes-section').innerText.includes('番外结局')"))
  await js("document.querySelector('.overview .route-node[aria-label$=已解锁]').click()")
  await until("!!document.querySelector('.overview.showing-prerequisites .prerequisite')")
  await until("Number(getComputedStyle(document.querySelector('.overview .route-node:not(.selected, .prerequisite)')).opacity) < 0.7")
  assert.ok(await js("['.selected', '.prerequisite'].every(cls => getComputedStyle(document.querySelector('.overview .route-node' + cls)).opacity === '1') && !document.querySelector('.overview .dependency-edge')"))
  await js("document.querySelector('.lock-details').hidePopover()")
  await until("!document.querySelector('.overview.showing-prerequisites, .overview .prerequisite')")
  await open()
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 3)
  assert.equal(await js("document.querySelectorAll('.edge-hit').length"), 2)
  await selectNode(0)
  await click('删除线路')
  assert.ok(await js("document.querySelector('.error-message')?.innerText.includes('仍依赖') && !document.querySelector('.delete-notice')"))
  await selectNode(1)
  await click('删除线路')
  assert.ok(await js("document.querySelector('.save-impact')?.innerText.includes('1 条线路')"))
  await selectNode(0)
  await click('删除线路')
  assert.ok(await js("document.querySelector('.delete-notice')?.innerText.includes('个人线 A')"))
  await js("document.querySelector('.delete-notice button').click()")
  assert.equal(await js("document.querySelectorAll('.editor-node').length"), 2)
  await click('撤销')
  assert.ok(await js("document.querySelectorAll('.editor-node').length === 3 && !document.querySelector('.save-impact')"))
  console.log('PASS: route editor, dependencies, undo/redo, save and cancel')
}

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', () => check(win).then(() => app.exit(0), error => {
    console.error(error)
    app.exit(1)
  }))
})
setTimeout(() => app.exit(2), 30000)
require('../dist/main/main.js')
