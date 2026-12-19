const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const loadFixture = require('./load-fixture.cjs')
const { parseVrt, serializeVrt } = loadFixture("export * from './src/shared/vrt'")

const text = readFileSync('docs/formats/example.vrt', 'utf8')
const example = JSON.parse(text)
assert.deepEqual(parseVrt(text), example)

const game = { ...example.game, id: 'private-game', exePath: 'private-path' }
const local = JSON.parse(text.replace(/"([rn]\d+)"/g, '"private-$1"'))
for (const route of local.routes) {
  Object.assign(route, { gameId: game.id, status: 'Completed', playtime: 3600 })
  if (route.lockCondition) route.lockCondition.unlocked = true
}
const before = structuredClone(local)
const output = serializeVrt(game, local.routes, local.tree)
assert.deepEqual(JSON.parse(output), example)
assert.deepEqual(parseVrt(output), example)
assert.deepEqual(local, before)
assert.throws(() => serializeVrt({ ...game, id: 'other' }, local.routes, local.tree))

const changed = edit => {
  const data = structuredClone(example)
  edit(data)
  return parseVrt(JSON.stringify(data))
}
assert.equal(changed(d => { d.tree.roots = [] }).routes.length, 4)
assert.equal(changed(d => { d.game.externalIds.vndbId = '123' }).game.externalIds.vndbId, 'v123')
for (const edit of [
  d => { d.format = 'other' },
  d => { d.schemaVersion++ },
  d => { d.tree.version++ },
  d => { d.tree.roots[0].routeId = 'missing' },
  d => { d.tree.roots[0].routeId = 'r4' },
  d => { d.routes[1].id = 'r1' },
  d => { d.routes[1].color = 'red' },
  d => { d.routes[1].lockCondition = { mode: 'any', preRouteIds: ['r4'] } },
  d => { d.routes[3].lockCondition.preRouteIds.push('missing') }
]) assert.throws(() => changed(edit))
