const assert = require('node:assert/strict')
const loadFixture = require('./load-fixture.cjs')

const { parseGameMedian, gamePageUrl } = loadFixture(`
  export { parseGameMedian, gamePageUrl } from './src/main/providers/erogame/client';`)
assert.throws(() => gamePageUrl('123&game=456'))
assert.equal(parseGameMedian([['中央値', '85.5 点']]), 85.5)
assert.equal(parseGameMedian([['平均値', '中央値', 'データ数'], ['70','77','53']]), 77)
assert.equal(parseGameMedian([['平均値', '77']]), undefined)
assert.equal(parseGameMedian([['中央値', '101']]), undefined)

assert.equal(gamePageUrl('123'), 'https://erogamescape.org/~ap2/ero/toukei_kaiseki/game.php?game=123')

const { EventEmitter } = require('node:events')
async function checkImport(mode, expected, verify = false) {
  let shown = 0
  let destroyed = false
  class Window extends EventEmitter {
    constructor(options) {
      super()
      if (options.show) shown++
      this.webContents = Object.assign(new EventEmitter(), {
        setAudioMuted() {}, setWindowOpenHandler() {},
        getURL: () => gamePageUrl('123'), isDestroyed: () => destroyed,
        executeJavaScriptInIsolatedWorld: async () => ({
          rows: verify && !shown ? [] : [['中央値', '83']], verification: verify && !shown, loaded: true
        })
      })
    }
    isDestroyed() { return destroyed }
    show() { shown++ }
    async loadURL(url) {
      assert.equal(url, gamePageUrl('123'))
      this.webContents.emit('dom-ready')
    }
    destroy() { destroyed = true; this.emit('closed') }
  }
  const site = {
    setProxy() {}, closeAllConnections() {}, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}
  }
  const { importGameMedian } = loadFixture(`
    export { importGameMedian } from './src/main/providers/erogame/officialSession';`, {
    electron: { BrowserWindow: Window, session: { fromPartition: () => site } }
  })
  const parent = { isDestroyed: () => false }
  assert.equal(await importGameMedian(parent, '123', { enabled: false }, mode), 83)
  assert.equal(shown, expected)
  assert.equal(destroyed, true)
}

Promise.all([checkImport('background', 0), checkImport('manual', 1), checkImport('background', 1, true)]).then(() => {
  console.log('ErogameScape detail page import checks passed')
}).catch(error => { console.error(error); process.exitCode = 1 })
