const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const load = require('./load-fixture.cjs')

const handlers = new Map()
const commands = new Map()
function register(map, name, handler) {
  assert.ok(!map.has(name), '重复注册 ' + name)
  map.set(name, handler)
}
const warnings = []
const { registerIPC } = load("export { registerIPC } from './src/main/ipc'", {
  electron: {
    ipcMain: {
      handle: (name, handler) => register(handlers, name, handler),
      on: (name, handler) => register(commands, name, handler)
    }
  },
  '../settings': { getSetting: key => key === 'theme' ? 'dark' : undefined },
  '../logger': { logger: { warn: (...args) => warnings.push(args), error: (...args) => warnings.push(args) } },
  '../services/launch': { isGameRunning: () => true },
  '../services/community': {},
  '../services/screenshot': {},
  '../services/autoLaunch': {},
  '../providers/manager': {},
  '../providers/erogame/officialSession': {}
})
const win = { webContents: {} }
registerIPC(win, { enter: () => {} }, {
  gameService: { updateGame: (id, patch) => ({ id, ...patch }) },
  sessionImportService: { import() { throw new Error('导入失败') } }
})

// 分别执行两个窗口的真实 preload，记录每个公开方法绑定的通道。
const ipcRenderer = new EventEmitter()
const requests = new Set()
const sent = new Set()
ipcRenderer.invoke = async channel => { requests.add(channel); return channel }
ipcRenderer.send = channel => sent.add(channel)
function expose(dock) {
  const bridge = {}
  if (dock) process.argv.push('--vexus-play-dock')
  try {
    load("import './src/preload/index'", {
      electron: {
        ipcRenderer,
        contextBridge: { exposeInMainWorld: (name, api) => { bridge[name] = api } },
        webUtils: { getPathForFile: file => file.path }
      }
    })
  } finally {
    if (dock) process.argv.pop()
  }
  return bridge
}

async function check() {
  const main = expose(false)
  const dock = expose(true)
  assert.deepEqual(Object.keys(dock), ['playDock'])
  assert.ok(!main.playDock)
  assert.deepEqual(Object.keys(dock.playDock).sort(),
    ['act', 'capture', 'onCaptured', 'resizeNote', 'snapshot', 'stopGame', 'writeNote'])
  assert.equal(main.fileAPI.getFilePath({ path: 'example' }), 'example')

  const aliases = {
    getPendingSessions: 'session:getPending', recoverSession: 'session:recover', discardSession: 'session:discard',
    enterDock: 'window:enterDock', exportBackup: 'backup:export', writeText: 'clipboard:writeText'
  }
  for (const [name, api] of Object.entries({ ...main, ...dock })) {
    for (const [method, call] of Object.entries(api)) {
      if (method.startsWith('on') || method === 'getFilePath') continue
      if (name === 'windowAPI' && method !== 'enterDock') {
        call()
        assert.ok(sent.has('window:' + method))
        continue
      }
      const prefix = { playDock: 'dock:', memoryAPI: 'memory:', logsAPI: 'logs:' }[name] ?? ''
      assert.equal(await call(), aliases[method] ?? prefix + method, name + '.' + method)
    }
  }
  assert.deepEqual(requests, new Set(handlers.keys()))
  assert.deepEqual(sent, new Set(commands.keys()))

  for (const [subscribe, channel, ...args] of [
    [main.callbackAPI.onGameStopped, 'game:stopped', { gameId: 'g' }],
    [main.databaseAPI.onCheckpointError, 'session:checkpointError', 'error'],
    [main.windowAPI.onDockError, 'dock:error'],
    [main.memoryAPI.onCapture, 'memory:captured', 'g'],
    [main.backupAPI.onProgress, 'backup:progress', { bytes: 42 }],
    [dock.playDock.onCaptured, 'dock:captured', { id: 'm' }]
  ]) {
    const received = []
    const off = subscribe((...items) => received.push(items))
    ipcRenderer.emit(channel, { sender: 'private' }, ...args)
    off()
    ipcRenderer.emit(channel, {}, ...args)
    assert.deepEqual(received, [args], channel)
  }

  // 走完整的调用链，核对传参、返回值、发送方限制及错误日志脱敏。
  ipcRenderer.invoke = (channel, ...args) => handlers.get(channel)({ sender: win.webContents }, ...args)
  assert.equal(await main.settingsAPI.getSetting('theme'), 'dark')
  assert.deepEqual(await main.databaseAPI.updateGame('g', { series: 'S' }), { id: 'g', series: 'S' })
  await main.windowAPI.enterDock()
  await assert.rejects(handlers.get('window:enterDock')({ sender: {} }))
  await assert.rejects(main.databaseAPI.deleteGame('g'), /请先停止游戏/)
  await assert.rejects(main.settingsAPI.setSetting('theme', 'invalid-value'), /无效的界面主题/)
  await assert.rejects(main.databaseAPI.importSessions('g', 'private-data'), /导入失败/)
  assert.equal(warnings.at(-1)[2].textLength, 12)
  assert.doesNotMatch(JSON.stringify(warnings), /private-data|invalid-value/)
  console.log('IPC', requests.size, 'requests,', sent.size, 'commands and 6 events')
}

check().catch(error => { console.error(error); process.exitCode = 1 })
