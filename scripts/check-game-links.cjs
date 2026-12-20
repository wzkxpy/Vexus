const assert = require('node:assert/strict')
const loadFixture = require('./load-fixture.cjs')

const handlers = new Map()
const opened = []
const { registerProviderIPC } = loadFixture(
  "export { registerProviderIPC } from './src/main/ipc/providers'",
  {
    electron: {
      ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
      shell: { openExternal: async url => opened.push(url) }
    },
    '../logger': { logger: { warn() {}, error() {} } },
    '../providers/manager': {},
    '../database/session.service': {},
    '../services/launch': {},
    '../settings': {},
    '../services/autoLaunch': {}
  }
)

async function checkLinks() {
  const externalIds = { bgmId: '123', vndbId: '456' }
  registerProviderIPC({ getGame: id => id === 'game' ? { externalIds } : null })
  const open = handlers.get('openGameEntry')
  await open(null, 'game', 'bangumi')
  await open(null, 'game', 'vndb')
  externalIds.vndbId = 'v789'
  await open(null, 'game', 'vndb')
  await assert.rejects(open(null, 'game', 'steam'))
  externalIds.steamId = ' 488392 '
  await open(null, 'game', 'steam')
  externalIds.steamId = '488392/redirect'
  await assert.rejects(open(null, 'game', 'steam'))
  await assert.rejects(open(null, 'missing', 'bangumi'))
  await assert.rejects(open(null, 'game', 'https://example.com'))
  externalIds.bgmId = '123/redirect'
  externalIds.vndbId = 'v789?query'
  await assert.rejects(open(null, 'game', 'bangumi'))
  await assert.rejects(open(null, 'game', 'vndb'))
  assert.deepEqual(opened, [
    'https://bgm.tv/subject/123',
    'https://vndb.org/v456',
    'https://vndb.org/v789',
    'https://store.steampowered.com/app/488392/'
  ])
}

checkLinks().catch(error => {
  console.error(error)
  process.exitCode = 1
})
