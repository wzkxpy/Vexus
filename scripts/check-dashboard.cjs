const assert = require('node:assert/strict')
const { test } = require('node:test')
const vue = require('vue')
const loadFixture = require('./load-fixture.cjs')

const games = [
  { id: 'a', record: { sessionPlaytime: 3600, extraPlaytime: 7200 } },
  { id: 'b', record: { sessionPlaytime: 7200, extraPlaytime: 0 } }
]
const settings = vue.reactive({ playtimeFormat: 'detail' })
const sessions = vue.reactive({ statsRevision: 0 })
let activate, deactivate
const { useDashboardPeriod, useDashboardData, useDashboardStats, useDashboardCharts } = loadFixture(`
  export * from './src/renderer/pages/Dashboard/useDashboardPeriod'
  export * from './src/renderer/pages/Dashboard/useDashboardData'
  export * from './src/renderer/pages/Dashboard/useDashboardStats'
  export * from './src/renderer/pages/Dashboard/useDashboardCharts'
`, {
  vue: { ...vue, onActivated(fn) { activate = fn }, onDeactivated(fn) { deactivate = fn } },
  '@/renderer/stores/session.store': { useSessionStore: () => sessions },
  '@/renderer/stores/game.store': { useGameStore: () => ({ games, getGameById: id => games.find(g => g.id === id) }) },
  '@/renderer/stores/settings.store': { useSettingsStore: () => ({ settings }) },
  '@/renderer/composables/useChartTheme': { useChartTheme: () => vue.ref({ accent: '#123456' }) }
})

test('跨年周、闰月、当期边界和各报表独立记忆', () => {
  const period = useDashboardPeriod(new Date(2024, 11, 31))
  period.activeTab.value = 'week'
  assert.equal(period.rangeLabel.value, '2024.12.30 – 2025.1.5')
  period.shiftPeriod(1)
  assert.equal(period.currentPeriod.value.start, '2024-12-30')
  period.shiftPeriod(-1)
  period.activeTab.value = 'year'
  period.openMonth(1)
  assert.equal(period.currentPeriod.value.end, '2024-02-29')
  assert.equal(period.previousPeriod.value.end, '2024-01-31')
  period.activeTab.value = 'week'
  assert.equal(period.currentPeriod.value.start, '2024-12-23')
})

test('排行含额外时长，周期按日期和游戏分别合并，年报小时可跳转到月报分钟', () => {
  const period = useDashboardPeriod(new Date(2024, 0, 2))
  period.activeTab.value = 'year'
  const data = vue.ref({ previousSeconds: 14400, days: [
    { date: '2024-01-01', gameId: 'a', seconds: 3600 },
    { date: '2024-01-01', gameId: 'b', seconds: 5400 },
    { date: '2024-01-02', gameId: 'b', seconds: 1800 }
  ] })
  const stats = useDashboardStats(period, data)
  assert.equal(stats.totalPlaytimeSeconds.value, 18000)
  assert.equal(stats.rankedGames.value[0].game.id, 'a')
  assert.equal(stats.rangeGames.value[0].game.id, 'b')
  assert.deepEqual(stats.yearMetrics.value, {
    total: '3h0m', average: '1h30m', playedDays: 2, games: 2,
    comparison: { direction: 'down', text: '−1h0m' }
  })
  const charts = useDashboardCharts(period, vue.ref(null), stats.rangeTotalsByDate)
  const values = () => charts.rangeChartData.value.datasets[0].data
  assert.equal(values().length, 12)
  assert.equal(values()[0], 3)
  charts.rangeChartOptions.value.onClick(null, [{ index: 1 }])
  assert.equal(period.activeTab.value, 'year')
  charts.rangeChartOptions.value.onClick(null, [{ index: 0 }])
  assert.equal(period.activeTab.value, 'month')
  assert.deepEqual(values().slice(0, 3), [150, 30, 0])
  settings.playtimeFormat = 'decimal'
  assert.equal(stats.rangeSummaryText.value, '3.0h · 日均 1.5h · 较上月 −1.0h')
})

test('切换周期后忽略迟到的查询，保活后台暂停查询，返回后重新加载', async t => {
  t.after(() => { delete global.window })
  const requests = []
  global.window = { databaseAPI: {
    async getPlaytimeGlobals() { return {} },
    getPlaytimeRange(...dates) {
      const request = Promise.withResolvers()
      requests.push({ ...request, dates })
      return request.promise
    }
  } }
  const period = useDashboardPeriod(new Date(2024, 2, 31))
  const data = useDashboardData(period)
  period.activeTab.value = 'month'
  activate()
  await vue.nextTick()
  assert.deepEqual(requests[0].dates, ['2024-03-01', '2024-03-31', '2024-02-01', '2024-02-29'])
  period.shiftPeriod(-1)
  await vue.nextTick()
  const result = { days: [], previousSeconds: 60 }
  requests[1].resolve(result)
  await vue.nextTick()
  requests[0].resolve({ days: [], previousSeconds: 1 })
  await vue.nextTick()
  assert.equal(data.rangeData.value, result)
  period.shiftPeriod(-1)
  await vue.nextTick()
  assert.equal(data.rangeData.value, null)
  assert.equal(data.rangePending.value, true)
  deactivate()
  await vue.nextTick()
  requests[2].resolve(result)
  sessions.statsRevision++
  await vue.nextTick()
  assert.equal(data.rangeData.value, null)
  assert.equal(requests.length, 3)
  activate()
  await vue.nextTick()
  assert.equal(requests.length, 4)
  const log = t.mock.method(console, 'error', () => {})
  requests[3].reject(new Error('模拟加载失败'))
  await vue.nextTick()
  assert.equal(log.mock.callCount(), 1)
  assert.equal(data.rangePending.value, false)
  assert.equal(data.rangeError.value, '统计加载失败')
  assert.equal(data.rangeData.value, null)
  sessions.statsRevision++
  await vue.nextTick()
  requests[4].resolve(result)
  await vue.nextTick()
  assert.equal(data.rangeError.value, '')
  assert.equal(data.rangePending.value, false)
  assert.equal(data.rangeData.value, result)
})
