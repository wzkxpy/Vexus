// Run with system Node; layout consumes only plain data.
const assert = require('node:assert/strict')
const loadFixture = require('./load-fixture.cjs')

const { buildRouteLayout, autoLayoutRouteTree, routeTreeEdgePath, measureRouteNode, findChildSlot, FORK_NODE_SIZE } = loadFixture(`
  export { buildRouteLayout, autoLayoutRouteTree, routeTreeEdgePath, measureRouteNode, findChildSlot, FORK_NODE_SIZE } from './src/renderer/pages/Game/routes/routeTree';`)

const route = id => ({ id, gameId: 'g', name: id, description: null, color: '#5d82d8',
  type: 'character', lockCondition: null, status: 'NotStarted', playtime: 0 })
const routePoint = (id, routeId, x, y, children = []) =>
  ({ id, type: 'route', routeId, x, y, children })
const forkPoint = (id, x, y, children = []) =>
  ({ id, type: 'fork', routeId: null, x, y, children })
const measure = (text, size) => Array.from(text).length * size

const routes = ['a', 'b', 'c', 'd', 'e'].map(route)
const routesById = new Map(routes.map(item => [item.id, item]))
const tree = {
  version: 4,
  roots: [
    routePoint('n-a', 'a', 24, 24, [
      forkPoint('n-f', 200, 40, [
        routePoint('n-b', 'b', 420, 40),
        routePoint('n-c', 'c', 200, 180)
      ])
    ]),
    routePoint('n-d', 'd', 24, 360, [
      routePoint('n-e', 'e', 320, 360)
    ])
  ]
}

const layout = buildRouteLayout(tree, routesById, measure)
assert.equal(layout.nodes.length, 6)
assert.equal(layout.nodes.filter(item => item.isFork).length, 1)
assert.equal(layout.edges.length, 4)
assert.equal(layout.nodes.find(item => item.id === 'n-f').width, FORK_NODE_SIZE)
assert.ok(layout.width > 420 && layout.height > 360)
const branch = layout.edges[0]
assert.match(routeTreeEdgePath(branch), /^M .* C /)
assert.match(routeTreeEdgePath({ ...branch, to: { ...branch.to, y: 120 } }), / H .* Q .* V .* Q .* H /)
assert.match(routeTreeEdgePath(layout.edges[1]), / C /)
assert.match(routeTreeEdgePath(layout.edges[3]), /^M [\d.]+ [\d.]+ H [\d.]+$/)

const wrapped = measureRouteNode({ ...route('long'), name: '一个很长很长很长很长很长很长的线路名称' }, measure)
assert.ok(wrapped.nameLines.length > 1)
assert.ok(wrapped.width <= 240)
const locked = { ...route('locked'), status: 'Playing', name: '通往最终结局的隐藏角色个人线路特别篇', lockCondition: {} }
const inline = measureRouteNode(locked, measure)
assert.equal(measureRouteNode(route('短'), measure).width, 84)
const label = route('普通线路名称')
assert.deepEqual(measureRouteNode({ ...label, status: 'Completed' }, measure), measureRouteNode(label, measure))
const plain = route('普通线路')
assert.deepEqual(measureRouteNode(plain, measure), measureRouteNode({ ...plain, lockCondition: {} }, measure))
// 相邻节点相差半行高度时，双行名称与单行名称的连线应在两个视图中保持水平。
const pair = { version: 4, roots: [routePoint('p', 'a', 587.600006, 300.600006, [
  routePoint('q', 'b', 849.999939, 309.099884)
])] }
for (const status of ['NotStarted', 'Playing', 'Completed', 'OnHold']) {
  const items = new Map([['a', { ...locked, status }], ['b', route('b')]])
  const editor = buildRouteLayout(pair, items, measure)
  const overview = buildRouteLayout(pair, items, measure, 0, true)
  assert.deepEqual(overview.nodes, editor.nodes.map(n => ({ ...n, y: n.y + 4, height: n.height - 8 })))
  assert.deepEqual(overview.edges.map(routeTreeEdgePath), editor.edges.map(routeTreeEdgePath))
  const { from, to } = overview.edges[0]
  assert.ok(Math.abs(from.y + from.height / 2 - to.y - to.height / 2) < 0.001)
}
assert.ok(inline.nameLines.length > 1)
assert.ok(inline.nameLines.every(line => measure(line, 13) + 2 * 12 + 5 <= inline.width))
assert.ok(inline.height >= inline.nameLines.length * 17 + 14)

autoLayoutRouteTree(tree, routesById, measure)
for (const rootPoint of tree.roots) {
  assert.ok(rootPoint.x >= 0 && rootPoint.y >= 0)
  assert.equal(rootPoint.x, 24)
}
assert.ok(tree.roots[1].y > tree.roots[0].y)
assert.ok(tree.roots[0].children[0].x > tree.roots[0].x)
assert.ok(tree.roots[0].children[0].children[0].x > tree.roots[0].children[0].x)

// 默认子节点位置：优先同高直线位，被占用时上下错开。
const targetNode = { id: 'target', x: 24, y: 24, width: 100, height: 44 }
const straight = findChildSlot(targetNode, 100, 44, [targetNode])
assert.deepEqual(straight, { x: 196, y: 24, straight: true })
const obstacle = { id: 'obstacle', x: 196, y: 24, width: 100, height: 44 }
const arc = findChildSlot(targetNode, 100, 44, [targetNode, obstacle])
assert.equal(arc.straight, false)
assert.notEqual(arc.y, 24)
const excluded = findChildSlot(targetNode, 100, 44, [targetNode, obstacle], new Set(['obstacle']))
assert.deepEqual(excluded, { x: 196, y: 24, straight: true })
console.log('Passed: multi-root manual layout, fork nodes, child edges, edge path, name wrapping, stacked auto layout, straight-first child slots')
