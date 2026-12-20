const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createPinia, setActivePinia } = require('pinia')
const loadFixture = require('./load-fixture.cjs')

const { useGameStore } = loadFixture(`
  export { useGameStore } from './src/renderer/stores/game.store'
`)

async function createStore() {
  global.window = {
    databaseAPI: {
      async updateGame(id, patch) {
        const game = store.getGameById(id)
        return { ...game, ...patch, record: { ...game.record, ...patch.record } }
      }
    },
    settingsAPI: { async setSetting() {} }
  }
  setActivePinia(createPinia())
  const store = useGameStore()
  store.games = [1, 2].map(score => ({
    id: String(score), originalTitle: String(score), record: { personalScore: score },
    media: {}, characters: [], externalIds: {}
  }))
  await store.setSortType('score')
  return store
}

test('保存失败时恢复原值，区分缺失字段与显式 undefined', async () => {
  const store = await createStore()
  const game = store.getGameById('1')
  game.localizedTitle = undefined
  window.databaseAPI.updateGame = async () => {
    // 模拟保存期间独立完成的封面更新。
    game.media.coverPath = 'new.webp'
    throw new Error('保存失败')
  }
  await assert.rejects(store.updateGame('1', {
    series: '新系列', localizedTitle: '译名', record: { personalScore: 9 }
  }), /保存失败/)
  assert.equal(store.getGameById('1'), game)
  assert.equal(Object.hasOwn(game, 'series'), false)
  assert.equal(Object.hasOwn(game, 'localizedTitle'), true)
  assert.equal(game.localizedTitle, undefined)
  assert.equal(game.record.personalScore, 1)
  assert.equal(game.media.coverPath, 'new.webp')
  assert.deepEqual(store.games.map(g => g.id), ['2', '1'])
})

test('修改评分后按当前排序方式和方向重排', async () => {
  const store = await createStore()
  await store.updateGame('1', { record: { personalScore: 9 } })
  assert.deepEqual(store.games.map(g => g.id), ['1', '2'])
  await store.setSortOrder()
  assert.deepEqual(store.games.map(g => g.id), ['2', '1'])
  await store.updateGame('1', { record: { personalScore: 1 } })
  assert.deepEqual(store.games.map(g => g.id), ['1', '2'])
})

test('旧表单只提交变化字段，显式清空不会丢失，保存后采用主进程返回值', async () => {
  const store = await createStore()
  const original = store.getGameById('1')
  original.series = '旧系列'
  original.externalIds = { bgmId: '1', steamId: '2' }
  let writes = 0
  window.databaseAPI.updateGame = async (id, patch) => {
    writes++
    assert.equal(id, '1')
    assert.deepEqual(structuredClone(patch), { series: undefined, externalIds: { steamId: undefined } })
    return { ...original, series: undefined, externalIds: { bgmId: '3' } }
  }
  await store.updateGame('1', { originalTitle: '1', externalIds: original.externalIds }, original)
  await store.updateGame('1', {
    originalTitle: '1', series: undefined, externalIds: { bgmId: '1', steamId: undefined }
  }, original)
  assert.equal(writes, 1)
  assert.equal(store.getGameById('1').externalIds.bgmId, '3')
  assert.deepEqual([...store.bangumiIds], ['3'])
})

test('同一游戏串行刷新和编辑，失败后继续，其他游戏可并行', async () => {
  const store = await createStore()
  const gate = Promise.withResolvers()
  window.databaseAPI.getGame = () => gate.promise
  const first = store.refreshGame('1')
  const patch = { record: { personalScore: 7 } }
  const second = store.updateGame('1', patch)
  patch.record.personalScore = 8
  await store.updateGame('2', { series: '独立' })
  assert.equal(store.getGameById('2').series, '独立')
  assert.equal(store.getGameById('1').record.personalScore, 1)
  gate.reject(new Error('读取失败'))
  await assert.rejects(first, /读取失败/)
  await second
  assert.equal(store.getGameById('1').record.personalScore, 7)
})

test('媒体、角色、系列和删除按顺序同步，过期读取不会恢复已删除游戏', async () => {
  const store = await createStore()
  const api = window.databaseAPI
  api.updateMedia = async () => 'cover.webp'
  api.updateCharacters = async id => ({ ...store.getGameById(id), characters: [{ name: 'A' }], series: '旧' })
  api.renameSeries = async () => {}
  api.deleteGame = async () => true
  api.getGame = async id => store.getGameById(id)
  await Promise.all([
    store.updateMedia('1', 'cover', 'source'),
    store.updateCharacters('1', []),
    store.renameSeries('旧', '新'),
    store.updateGame('1', { isFanDisc: true })
  ])
  const saved = store.getGameById('1')
  assert.equal(saved.media.coverPath, 'cover.webp')
  assert.equal(saved.characters[0].name, 'A')
  assert.equal(saved.series, '新')
  await Promise.all([store.refreshGame('1'), store.deleteGame('1')])
  assert.equal(store.getGameById('1'), null)
  api.getGame = async () => null
  await store.refreshGame('2')
  assert.equal(store.games.length, 0)
})

for (const key of ['gameSortType', 'gameSortOrder']) {
  test(`${key} 保存失败时保留原排序标识和列表顺序`, async () => {
    const store = await createStore()
    window.settingsAPI.setSetting = async (name, value) => {
      assert.equal(name, key)
      assert.equal(value, key === 'gameSortType' ? 'title' : 'asc')
      throw new Error('设置失败')
    }
    await assert.rejects(key === 'gameSortType' ? store.setSortType('title') : store.setSortOrder(), /设置失败/)
    assert.equal(store.sortType, 'score')
    assert.equal(store.sortOrder, 'desc')
    assert.deepEqual(store.games.map(g => g.id), ['2', '1'])
  })
}
