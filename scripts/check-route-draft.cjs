const assert = require('node:assert/strict')
const { test } = require('node:test')
const { nextTick, reactive, ref } = require('vue')
const loadFixture = require('./load-fixture.cjs')

const { useRouteDraft, useRouteHistory } = loadFixture(`
  export { useRouteDraft } from './src/renderer/pages/Game/routes/useRouteDraft'
  export { useRouteHistory } from './src/renderer/pages/Game/routes/useRouteHistory'
`)

function source() {
  const routes = ['a', 'b', 'c'].map((id, i) => ({
    id, gameId: 'g', name: id, type: 'character', status: 'NotStarted',
    lockCondition: i ? { mode: 'all', preRouteIds: [i === 1 ? 'a' : 'b'], unlocked: true } : null
  }))
  const roots = routes.map(({ id }, i) => ({
    id: 'node-' + id, type: 'route', routeId: id, x: i * 200, y: 0, children: []
  }))
  return { gameId: 'g', routes, tree: { version: 4, roots } }
}

test('草稿隔离嵌套条件和坐标，阻止循环依赖及删除被引用线路', () => {
  const input = source()
  const draft = useRouteDraft(input)
  const [a, b, c] = draft.draftRoutes.value
  draft.selectedId.value = a.id
  draft.togglePrerequisite(a, c.id)
  assert.equal(a.lockCondition, null)
  assert.equal(draft.deleteRoute(b), false)
  assert.match(draft.errorMessage.value, /仍依赖/)
  draft.selectedId.value = c.id
  draft.setLockMode(c, 'any')
  draft.togglePrerequisite(c, a.id)
  draft.draftTree.value.roots[0].x = 33
  assert.deepEqual(c.lockCondition.preRouteIds, ['b', 'a'])
  assert.equal(draft.deleteRoute(c), true)
  assert.equal(draft.removedCount.value, 1)
  assert.equal(draft.draftTree.value.roots.length, 2)
  assert.deepEqual(input, source())
})

test('重锁参考最新通关状态，改为共通线会清除失效条件和重锁请求', () => {
  const props = reactive(source())
  const draft = useRouteDraft(props)
  const [a, b] = draft.draftRoutes.value
  assert.equal(draft.canResetLock(b), true)
  props.routes[0].status = 'Completed'
  assert.equal(draft.canResetLock(b), false)
  props.routes[0].status = 'NotStarted'
  draft.resetLock(b)
  assert.deepEqual(draft.resetLockIds.value, ['b'])
  a.type = 'common'
  draft.handleTypeChange(a)
  assert.equal(b.lockCondition, null)
  assert.deepEqual(draft.resetLockIds.value, [])
})

test('拖动合并为一步，撤销和重做在线替换时同时恢复锁模式、重锁请求和来源', async t => {
  t.after(() => { delete global.document })
  global.document = { activeElement: null }
  const draft = useRouteDraft(source())
  const dragging = ref(false)
  const history = useRouteHistory(draft.snapshot, () => dragging.value, () => {})
  dragging.value = true
  draft.draftTree.value.roots[0].x = 10
  await nextTick()
  draft.draftTree.value.roots[0].x = 20
  dragging.value = false
  await nextTick()
  draft.replace(history.step(-1))
  assert.equal(draft.draftTree.value.roots[0].x, 0)
  assert.equal(history.canUndo.value, false)
  await nextTick()
  const b = draft.draftRoutes.value[1]
  draft.setLockMode(b, 'any')
  draft.resetLock(b)
  await nextTick()
  assert.equal(history.canRedo.value, false)
  const applied = { revision: 2, source: { vndbId: 'v123' } }
  draft.replace({ routes: [], tree: { version: 4, roots: [] }, reset: [], modes: {}, applied })
  await nextTick()
  draft.replace(history.step(-1))
  assert.equal(draft.applied.value, null)
  assert.equal(draft.lockModes.value.b, 'any')
  assert.deepEqual(draft.resetLockIds.value, ['b'])
  assert.equal(draft.draftRoutes.value.length, 3)
  await nextTick()
  draft.replace(history.step(1))
  assert.deepEqual(draft.applied.value, applied)
  assert.deepEqual(draft.resetLockIds.value, [])
  assert.equal(draft.draftTree.value.roots.length, 0)
})
