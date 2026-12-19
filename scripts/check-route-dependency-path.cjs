const assert = require('node:assert/strict')
const { buildDependencyBus } = require('./load-fixture.cjs')(`
  export { buildDependencyBus } from './src/renderer/pages/Game/routes/routeDependencyPath'
`)

const node = (x, y, width = 96, height = 47) => ({ x, y, width, height })
function route(to, sources, obstacles = []) {
  const nodes = [to, ...sources, ...obstacles]
  const edges = sources.map((from, i) => ({ from, to, completed: i === 0 }))
  const result = buildDependencyBus(edges, { nodes, width: 560, height: 328 }, false)
  const segments = []
  for (const { points, path, arrow } of result.paths) {
    assert.doesNotMatch(path, /NaN|undefined/)
    if (arrow) {
      const tip = points.at(-1)
      const dx = Math.max(to.x - tip.x, tip.x - to.x - to.width, 0)
      const dy = Math.max(to.y - tip.y, tip.y - to.y - to.height, 0)
      assert.ok(dx + dy > 0 && dx + dy <= 4)
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      assert.notDeepEqual(a, b)
      assert.ok(a.x === b.x || a.y === b.y)
      for (const n of nodes) {
        assert.ok(Math.max(a.x, b.x) <= n.x || Math.min(a.x, b.x) >= n.x + n.width ||
          Math.max(a.y, b.y) <= n.y || Math.min(a.y, b.y) >= n.y + n.height, path)
      }
      segments.push(JSON.stringify([a, b]))
    }
  }
  assert.equal(segments.length, result.obstacles.length)
  assert.equal(new Set(segments).size, segments.length)
  assert.ok(result.paths.some(p => p.arrow))
  assert.equal(result.paths.filter(p => !result.paths.some(q => q.points.at(-1).x === p.points[0].x &&
    q.points.at(-1).y === p.points[0].y)).length, sources.length)
  return result.paths
}

// 短缝不应只画一个箭头；横排、竖排都应沿外侧留出清晰的虚线。
for (const spacing of [12, 24, 40]) {
  const column = route(node(24, 100), [node(24, 147 + spacing)])[0].points
  assert.equal(column.length, 4)
  assert.ok(column[1].x >= 120 + 30)
  const row = route(node(24, 100), [node(120 + spacing, 100)])[0].points
  assert.equal(row.length, 4)
  assert.ok(row[1].y <= 70 || row[1].y >= 177)
}
assert.equal(route(node(24, 100), [node(400, 100)])[0].points.length, 2)
assert.match(route(node(400, 100), [node(24, 100)], [node(200, 100)])[0].path, / Q /)
route(node(24, 100), [node(200, 100), node(400, 100)])
route(node(24, 100), [node(24, 24), node(24, 180)])
route(node(430, 140), [node(24, 140)], [
  node(160, 16), node(160, 80), node(160, 144), node(290, 140), node(290, 200), node(290, 260)
])
route(node(400, 100), [node(24, 100)], [node(190, 112, 20, 20)])
const shared = route(node(400, 100), [node(24, 24), node(24, 100), node(24, 180)])
assert.equal(shared.filter(p => p.arrow).length, 1)
assert.equal(shared.filter(p => p.completed).length, 1)
console.log('Passed: obstacle avoidance, shared segments, tight gaps, reverse and vertical connections')
