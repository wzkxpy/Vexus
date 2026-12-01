// 验证每日统计按本地午夜拆分跨日会话，且拆分后的总时长不变。
const assert = require('node:assert/strict')
const path = require('node:path')
const { buildSync } = require('esbuild')

const root = path.resolve(__dirname, '..')
const compiled = buildSync({
  entryPoints: [path.join(root, 'src/renderer/pages/Game/tabs/dailyPlaytime.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  tsconfig: path.join(root, 'tsconfig.json')
}).outputFiles[0].text

const moduleUnderTest = { exports: {} }
new Function('exports', 'module', 'require', compiled)(
  moduleUnderTest.exports,
  moduleUnderTest,
  require
)
const { splitSessionByLocalDay } = moduleUnderTest.exports

const start = new Date(2026, 0, 1, 23, 30, 0)
const end = new Date(2026, 0, 2, 0, 30, 0)
const crossMidnight = {
  id: 'cross-midnight',
  gameId: 'game',
  routeId: 'route',
  routeTag: null,
  playDate: '2026-01-01',
  startedAt: start.toISOString(),
  endedAt: end.toISOString(),
  duration: 3600,
  source: 'auto'
}

const parts = splitSessionByLocalDay(crossMidnight)
assert.deepEqual(parts.map(part => part.date), ['2026-01-01', '2026-01-02'])
assert.deepEqual(parts.map(part => part.seconds), [1800, 1800])
assert.equal(parts.reduce((sum, part) => sum + part.seconds, 0), crossMidnight.duration)
assert.ok(parts.every(part => part.routeId === 'route'))

assert.deepEqual(
  splitSessionByLocalDay({
    ...crossMidnight,
    startedAt: null,
    endedAt: null,
    playDate: '2026-01-03',
    duration: 90
  }),
  [{ date: '2026-01-03', seconds: 90, routeId: 'route' }]
)

const sameDayParts = splitSessionByLocalDay({
  ...crossMidnight,
  startedAt: new Date(2026, 0, 4, 10, 0, 0).toISOString(),
  endedAt: new Date(2026, 0, 4, 11, 30, 0).toISOString(),
  playDate: '2026-01-04',
  duration: 5400
})
assert.deepEqual(sameDayParts.map(part => part.date), ['2026-01-04'])
assert.deepEqual(sameDayParts.map(part => part.seconds), [5400])

console.log('daily playtime checks passed')
