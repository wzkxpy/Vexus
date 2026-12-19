// Run with system Node; the tree helpers are pure and do not touch native modules.
const assert = require('node:assert/strict')
const loadFixture = require('./load-fixture.cjs')

const { parseRouteTree, reconcileRouteTree, validateRouteTreeDraft, orderRoutesByTree, treeRouteIds } = loadFixture(`
  export { parseRouteTree, reconcileRouteTree, validateRouteTreeDraft } from './src/main/services/routeTree';
  export { orderRoutesByTree, treeRouteIds } from './src/shared/routeTree';`)

const route = id => ({ id, gameId: 'g', name: id, description: null, color: '#5d82d8',
  type: 'character', lockCondition: null, status: 'NotStarted', playtime: 0 })
const routePoint = (id, routeId, x, y, children = []) =>
  ({ id, type: 'route', routeId, x, y, children })
const forkPoint = (id, x, y, children = []) =>
  ({ id, type: 'fork', routeId: null, x, y, children })
const tree = roots => ({ version: 4, roots })

const { removePoint, disconnectPoint, removeRouteFromTree } = loadFixture(
  "export * from './src/renderer/pages/Game/routes/routeEditorModel'")
const branch = routePoint('b', 'b', 180, 20, [routePoint('c', 'c', 350, 20)])
const fork = forkPoint('f', 110, 20, [forkPoint('f2', 130, 20, [branch]), routePoint('d', 'd', 180, 180)])
const draft = () => tree([routePoint('a', 'a', 0, 10, [structuredClone(fork)])])
const deleted = draft()
assert.ok(removeRouteFromTree(deleted, 'a'))
assert.deepEqual(deleted.roots, [branch, fork.children[1]])
const detached = draft()
assert.ok(disconnectPoint(detached, 'f'))
assert.deepEqual(detached.roots.slice(1), deleted.roots)
assert.deepEqual(detached.roots[0].children, [])
const middle = draft()
assert.ok(removeRouteFromTree(middle, 'b'))
assert.deepEqual(middle.roots[1], branch.children[0])
assert.deepEqual([...treeRouteIds(middle)], ['a', 'd', 'c'])
const merged = draft()
assert.ok(removePoint(merged, 'f'))
assert.deepEqual(merged.roots[0].children, fork.children)

// 解析：多根、分叉点和 children。
const valid = tree([
  routePoint('n-a', 'a', 24, 24, [
    forkPoint('n-f', 180, 40, [routePoint('n-b', 'b', 420, 40), routePoint('n-c', 'c', 180, 160)])
  ]),
  routePoint('n-d', 'd', 24, 240)
])
const parsed = parseRouteTree(valid)
assert.equal(parsed.roots.length, 2)
assert.equal(parsed.roots[0].children[0].type, 'fork')
assert.deepEqual(parsed.roots[0].children[0].children.map(item => item.routeId), ['b', 'c'])
assert.throws(() => parseRouteTree({ version: 3, roots: [] }), /Unsupported/)
assert.throws(() => parseRouteTree(tree([forkPoint('n-f', 0, 0, [routePoint('n-a', 'a', 100, 0)])])), /root must be a route/)
assert.throws(() => parseRouteTree(tree([routePoint('n-a', 'a', 0, 0, [
  { ...forkPoint('n-f', 0, 0), routeId: 'a' }
])])), /cannot reference a route/)
assert.throws(() => parseRouteTree(tree([routePoint('n-a', 'a', -1, 0)])), /coordinates/)
assert.throws(() => parseRouteTree(tree([routePoint('n-a', 'a', 0, 0, [routePoint('n-a', 'b', 100, 0)])])), /Duplicate/)
assert.doesNotThrow(() => parseRouteTree(tree([])))

// 无文件：所有线路独立排列。
const defaultReconcile = reconcileRouteTree(null, [route('a'), route('b'), route('c')])
assert.equal(defaultReconcile.repaired, true)
assert.equal(defaultReconcile.tree.roots.length, 3)
assert.equal(defaultReconcile.tree.roots[0].routeId, 'a')
assert.deepEqual(defaultReconcile.tree.roots.map(item => item.routeId), ['a', 'b', 'c'])
assert.deepEqual(orderRoutesByTree([route('c'), route('b'), route('a')], defaultReconcile.tree).map(item => item.id), ['a', 'b', 'c'])

// 多根保持独立；悬空子线路移除后 children 提升。
const multi = reconcileRouteTree(tree([
  routePoint('n-a', 'a', 0, 0, [routePoint('n-gone', 'missing', 100, 0, [routePoint('n-b', 'b', 200, 0)])]),
  routePoint('n-c', 'c', 0, 200)
]), [route('a'), route('b'), route('c')])
assert.equal(multi.repaired, true)
assert.equal(multi.tree.roots.length, 2)
assert.equal(multi.tree.roots[0].routeId, 'a')
assert.deepEqual(multi.tree.roots[0].children.map(item => item.routeId), ['b'])
assert.equal(multi.tree.roots[1].routeId, 'c')

// 根线路缺失时保留下游线路。
const missingRoot = reconcileRouteTree(tree([
  routePoint('n-gone', 'missing', 0, 0, [routePoint('n-b', 'b', 100, 0)]),
  routePoint('n-c', 'c', 0, 200)
]), [route('b'), route('c')])
assert.equal(missingRoot.repaired, true)
assert.deepEqual(missingRoot.tree.roots.map(root => root.routeId), ['b', 'c'])

// 重复线路：跨根时保留第一个，后面的根提升其子线路。
const duplicateRoot = reconcileRouteTree(tree([
  routePoint('n-a1', 'a', 0, 0),
  routePoint('n-a2', 'a', 0, 200, [routePoint('n-b', 'b', 100, 200)])
]), [route('a'), route('b')])
assert.equal(duplicateRoot.repaired, true)
assert.deepEqual(duplicateRoot.tree.roots.map(root => root.routeId), ['a', 'b'])

// 空布局和部分布局都补足独立根，不改变已有节点。
const empty = reconcileRouteTree(tree([]), [route('a')])
assert.equal(empty.repaired, true)
assert.equal(empty.tree.roots.length, 1)
const subset = reconcileRouteTree(tree([routePoint('auto-b', 'a', 0, 90)]), [route('a'), route('b')])
assert.equal(subset.repaired, true)
assert.deepEqual([...treeRouteIds(subset.tree)], ['a', 'b'])
assert.ok(subset.tree.roots[1].y > 90)
assert.doesNotThrow(() => parseRouteTree(subset.tree))
assert.equal(reconcileRouteTree(subset.tree, [route('a'), route('b')]).repaired, false)

// 保存时严格校验。
validateRouteTreeDraft(tree([]), [], 'g')
assert.throws(() => validateRouteTreeDraft(tree([]), [route('a')], 'g'), /Missing route/)
assert.throws(() => validateRouteTreeDraft(tree([routePoint('a', 'a', 0, 0)]), [route('a'), route('b')], 'g'), /Missing route/)
validateRouteTreeDraft(tree([routePoint('n-a', 'a', 0, 0, [routePoint('n-b', 'b', 100, 100)]), routePoint('n-c', 'c', 0, 200)]),
  [route('a'), route('b'), route('c')], 'g')
validateRouteTreeDraft(tree([routePoint('n-a', 'a', 0, 0, [forkPoint('n-f', 100, 0)])]), [route('a')], 'g')
assert.throws(() => validateRouteTreeDraft(tree([forkPoint('n-f', 0, 0, [routePoint('n-a', 'a', 100, 0)])]), [route('a')], 'g'), /root must be a route/)
assert.throws(() => validateRouteTreeDraft(tree([routePoint('n-a', 'a', 0, 0, [routePoint('n-x', 'missing', 100, 0)])]), [route('a')], 'g'), /unknown route/)
assert.throws(() => validateRouteTreeDraft(tree([routePoint('n-a', 'a', 0, 0), routePoint('n-a2', 'a', 100, 0)]), [route('a')], 'g'), /more than once/)
assert.throws(() => validateRouteTreeDraft(tree([routePoint('n-a', 'a', 0, 0)]), [{ ...route('a'), gameId: 'other' }], 'g'), /game id mismatch/)

// 先序遍历：根按数组顺序展开。
assert.deepEqual(orderRoutesByTree([route('b'), route('c'), route('a'), route('d')],
  tree([
    routePoint('n-a', 'a', 0, 0, [routePoint('n-c', 'c', 200, 0), routePoint('n-b', 'b', 0, 100)]),
    routePoint('n-d', 'd', 0, 300)
  ])).map(item => item.id),
['a', 'c', 'b', 'd'])
console.log('Passed: v4 parse, multi-root validation, default forest, dangling repair, missing root, duplicate roots, empty/subset, save validation, pre-order')
