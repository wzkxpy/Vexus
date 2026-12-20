const assert = require('node:assert/strict')
const load = require('./load-fixture.cjs')
const keys = new Map()
const saved = []
let hotkey = 'Ctrl+Alt+S'
let frame = null
let closed = 0
const { captureForDock, bindScreenshots, setScreenshotHotkey, container, gameEvents } = load(`
  export { gameEvents } from './src/main/services/gameEvents'
  export { captureForDock, bindScreenshots, setScreenshotHotkey } from './src/main/services/screenshot'
  export { container } from './src/main/container'
`, {
  electron: {
    globalShortcut: {
      register(key, fn) {
        if (key === 'F8' || keys.has(key)) return false
        keys.set(key, fn)
        return true
      },
      unregister: key => keys.delete(key)
    },
    shell: { beep() {} }, Notification: { isSupported: () => false }
  },
  '../logger': { logger: { warn() {} } },
  '../settings': { getSetting: () => hotkey, setSetting: (_, value) => { hotkey = value } },
  './captureWindow': { createCaptureWorker: () => ({
    close() { closed++ },
    read(pids) { return pids.has(20) ? frame : null }
  }) }
})

async function check() {
  if (process.platform !== 'win32') return
  const notified = []
  gameEvents.on('captured', id => notified.push(id))
  container.register('memoryService', { capture: (...args) => saved.push(args) })
  const pids = new Map([[10, 100]])
  const stop = bindScreenshots('a', 'route', pids)
  assert.throws(() => setScreenshotHotkey('F8'))
  assert.equal(hotkey, 'Ctrl+Alt+S')
  frame = Buffer.from('image')
  await keys.get(hotkey)()
  assert.equal(saved.length, 0)
  pids.delete(10)
  pids.set(20, 200)
  await keys.get(hotkey)()
  assert.deepEqual(saved[0].slice(0, 2), ['a', 'route'])
  setScreenshotHotkey('F9')
  assert.deepEqual([...keys.keys()], ['F9'])
  setScreenshotHotkey('')
  assert.equal(keys.size, 0)
  await assert.rejects(captureForDock('other'))
  frame = null
  await assert.rejects(captureForDock('a'), /切回游戏/)
  frame = Buffer.from('image')
  const shot = captureForDock('a')
  await assert.rejects(captureForDock('a'), /截图中/)
  await shot
  assert.equal(saved.length, 2)
  setScreenshotHotkey('F10')
  const pending = keys.get('F10')()
  stop()
  await pending
  assert.equal(saved.length, 2)
  assert.deepEqual(notified, ['a', 'a'])
  assert.equal(keys.size, 0)
  assert.equal(closed, 4)
}
check().catch(error => { console.error(error); process.exitCode = 1 })
