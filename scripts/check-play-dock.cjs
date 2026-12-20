const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./load-fixture.cjs')

const primary = { id: 1, workArea: { x: 0, y: 30, width: 1280, height: 690 } }
const secondary = { id: 2, workArea: { x: -1600, y: -250, width: 1600, height: 1000 } }
let displays = [primary, secondary]
let cursor = { x: 1279, y: 290 }
let auto = false
let failStop = false
let saved
let dock
const screen = Object.assign(new EventEmitter(), {
  getAllDisplays: () => displays,
  getDisplayMatching: () => primary,
  getDisplayNearestPoint: p => p.x < 0 ? secondary : primary,
  getCursorScreenPoint: () => cursor
})
const calls = []
let visible = true
const main = Object.assign(new EventEmitter(), {
  getBounds: () => primary.workArea, isVisible: () => visible,
  isMinimized: () => false, isDestroyed: () => false,
  hide() { visible = false },
  show() { visible = true; calls.push('show') },
  showInactive() { visible = true; calls.push('inactive') },
  focus() { calls.push('focus') },
  webContents: { send(channel) { calls.push(channel) } }
})
const { PlayDock, dockBounds } = load("export { PlayDock, dockBounds } from './src/main/services/playDock'", {
  electron: { screen },
  './launch': { stopGame: async id => {
    calls.push(id)
    if (failStop) throw new Error('termination failed')
  } },
  'electron-store': class {
    get() { return saved && { ...saved } }
    set(_, value) { saved = { ...value } }
  },
  '../settings': { getSetting: key => ({ autoDockOnLaunch: auto, theme: 'sage', gameTitle: 'Local', subTitle: true })[key] },
  '../logger': { logger: { warn() {} } },
  '../window': {
    createDockWindow() {
      dock = Object.assign(new EventEmitter(), {
        webContents: new EventEmitter(),
        setBounds(rect) { this.rect = rect },
        // 模拟高 DPI 下原生窗口回读的舍入偏差。
        getBounds() { return { ...this.rect, width: this.rect.width + 1, height: this.rect.height + 1 } },
        isDestroyed() { return this.closed },
        destroy() { this.closed = true; this.emit('closed') },
        showInactive() { this.shown = true }
      })
      return dock
    },
    async loadDockWindow() {}
  }
})

const games = { getGame: () => ({ localizedTitle: '中文名 副标题', titleSplit: [null,null,3,4], settings: {} }) }
const control = new PlayDock(main, games, true)
const bottom = { displayId: 1, side: 'right', ratio: 1 }
assert.deepEqual(dockBounds(primary, bottom, true, 'editor', 81), { x:960, y:345, width:320, height:375 })
assert.deepEqual(dockBounds(primary, bottom, true, 'editor', 54), { x:960, y:372, width:320, height:348 })
const act = action => control.act(dock.webContents, action)
control.start('game', 100)
assert.equal(dock, undefined)
control.stop('game')
assert.deepEqual(calls.splice(0), ['show','focus'])
auto = true
control.start('game', 101)
assert(visible)
const stale = dock.webContents
control.stop('game')
assert(dock.closed && visible)
control.start('game', 102)
assert.throws(() => control.act(stale, 'ready'))
assert.throws(() => control.snapshot(main.webContents))
assert.deepEqual(control.snapshot(dock.webContents), { title:'中文名', startedAtMs:102, theme:'sage', side:'right' })
act('ready')
assert(!visible && dock.shown)
assert.equal(dock.rect.x,1268)
act('expand')
assert.equal(dock.rect.x,1016)
act('dragStart')
cursor = { x:-1590, y:-249 }
act('dragMove')
assert.deepEqual(dock.rect, {x:-1853,y:-291,width:264,height:88})
act('dragEnd')
assert.equal(saved.displayId,2)
assert.deepEqual(dock.rect,{ x:-1600, y:-250, width:264, height:88 })
act('collapse')
assert.deepEqual(dock.rect,{ x:-1600, y:-238, width:12, height:64 })
act('dragStart')
for (let i = 0; i < 120; i++) {
  cursor = { x:-1590+i, y:-249+i }
  act('dragMove')
  assert.deepEqual(dock.rect, {x:-1600+i, y:-238+i, width:12, height:64})
}
act('dragCancel')
displays = [primary]
screen.emit('display-removed')
assert.equal(dock.rect.x,0)
control.stop('game')
control.stop('game')
assert.deepEqual(calls.splice(0), ['inactive'])
control.start('game', 103)
act('ready')
act('restore')
visible = false
control.stop('game')
assert.deepEqual(calls.splice(0), ['show','focus'])
assert(!visible)
visible = true
control.start('game',104)
main.emit('minimize')
control.stop('game')
assert(dock.closed)
assert.deepEqual(calls, [])
control.start('game',105)
act('ready')
dock.destroy()
assert(visible)
assert.deepEqual(calls.splice(0), ['inactive','dock:error'])
control.stop('game')
const unavailable = new PlayDock(main, games, false)
unavailable.start('game',106)
assert.deepEqual(calls,['dock:error'])
assert(visible)
async function checkStop() {
  calls.length = 0
  control.start('current-game', 107)
  const sender = dock.webContents
  act('ready')
  await assert.rejects(control.requestStop(sender), /无法停止/)
  act('expand')
  await assert.rejects(control.requestStop(stale), /已失效/)
  assert.deepEqual(calls, [])
  failStop = true
  await assert.rejects(control.requestStop(sender), /termination failed/)
  assert(!visible && !dock.closed)
  failStop = false
  const pending = control.requestStop(sender)
  await assert.rejects(control.requestStop(sender), /无法停止/)
  await pending
  assert.deepEqual(calls, ['current-game', 'current-game'])
  control.stop('current-game')
  assert(visible && dock.closed)
  console.log('play dock lifecycle, geometry and stop checks passed')
}
checkStop().catch(error => { console.error(error); process.exitCode = 1 })
