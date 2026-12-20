import { computed, ref, shallowRef } from 'vue'
import type { CommunityUpdate, Route, RouteTree } from '@/shared/types'
import { getRouteLockState } from '@/shared/routeLocks'
import { cloneTree, removeRouteFromTree } from './routeEditorModel'

export interface RouteEditorSource {
  gameId: string
  routes: Route[]
  tree: RouteTree
}

// 嵌套条件也必须复制，取消编辑不能修改 store 中的原始数据。
export const copyRoute = (route: Route): Route => ({
  ...route,
  lockCondition: route.type !== 'common' && route.lockCondition?.preRouteIds.length ? {
    mode: route.lockCondition.mode,
    unlocked: route.lockCondition.unlocked,
    preRouteIds: [...route.lockCondition.preRouteIds]
  } : null
})

export function useRouteDraft(props: RouteEditorSource) {
  const draftRoutes = ref<Route[]>(props.routes.map(copyRoute))
  const draftTree = ref<RouteTree>(cloneTree(props.tree))
  const applied = shallowRef<Pick<CommunityUpdate, 'source' | 'revision'> | null>(null)
  const saving = ref(false)
  const resetLockIds = ref<string[]>([])
  const errorMessage = ref('')
  const routesById = computed(() => new Map(draftRoutes.value.map(route => [route.id, route])))
  const removedCount = computed(() => props.routes.filter(route => !routesById.value.has(route.id)).length)
  const selectedId = ref('')
  const selected = computed(() => routesById.value.get(selectedId.value))
  const prerequisiteTags = computed(() => (selected.value?.lockCondition?.preRouteIds ?? []).map(id => ({
    id, name: routesById.value.get(id)?.name.trim() || '未命名线路'
  })))
  const hasCandidates = computed(() => draftRoutes.value.some(route => route.id !== selectedId.value && route.type !== 'common'))

  // 从目标沿反向依赖查找，所有间接依赖目标的线路都不能作为它的前置。
  const blocked = computed(() => {
    const dependents = new Map<string, string[]>()
    const ids = new Set([selectedId.value])
    for (const route of draftRoutes.value) {
      if (route.type === 'common') ids.add(route.id)
      for (const id of route.lockCondition?.preRouteIds ?? []) {
        if (!dependents.has(id)) dependents.set(id, [])
        dependents.get(id)!.push(route.id)
      }
    }
    for (const id of ids) {
      for (const child of dependents.get(id) ?? []) ids.add(child)
    }
    return ids
  })

  const prerequisiteStates = computed(() => {
    const latest = new Map(props.routes.map(route => [route.id, route.status]))
    return new Map(draftRoutes.value.map(route => [route.id, { ...route, status: latest.get(route.id) ?? route.status }]))
  })
  // 已解锁与当前满足条件是两件事；只有条件不满足时重锁才有意义。
  const canResetLock = (route: Route) => Boolean(!resetLockIds.value.includes(route.id) && route.lockCondition?.unlocked &&
    !getRouteLockState(route, prerequisiteStates.value)?.conditionsMet)
  const resetLock = (route: Route) => {
    if (!canResetLock(route)) return
    resetLockIds.value.push(route.id)
  }
  // 模式属于未保存草稿；未选前置时更改模式不应创建剧情锁。
  const lockModes = ref<Record<string, 'all' | 'any'>>({})
  const lockOptions = [{ value: 'all', label: '全部满足' }, { value: 'any', label: '任一满足' }] as const
  const setLockMode = (route: Route, mode: 'all' | 'any') => {
    lockModes.value[route.id] = mode
    if (route.lockCondition) route.lockCondition.mode = mode
    errorMessage.value = ''
  }
  const togglePrerequisite = (route: Route, id: string) => {
    if (blocked.value.has(id)) return
    const mode = route.lockCondition?.mode ?? lockModes.value[route.id] ?? 'all'
    const ids = new Set(route.lockCondition?.preRouteIds ?? [])
    if (!ids.has(id)) ids.add(id)
    else ids.delete(id)
    lockModes.value[route.id] = mode
    route.lockCondition = ids.size ? { mode, preRouteIds: [...ids], unlocked: route.lockCondition?.unlocked ?? false } : null
    errorMessage.value = ''
  }
  const handleTypeChange = (route: Route) => {
    if (route.type === 'common') route.lockCondition = null
    cleanPrerequisites()
    errorMessage.value = ''
  }
  const cleanPrerequisites = () => {
    draftRoutes.value.forEach(route => {
      const condition = route.lockCondition
      if (!condition) return
      const valid = condition.preRouteIds.filter(id => {
        const prerequisite = routesById.value.get(id)
        return prerequisite && id !== route.id && prerequisite.type !== 'common'
      })
      if (valid.length !== condition.preRouteIds.length) condition.preRouteIds = valid
      if (!condition.preRouteIds.length) {
        lockModes.value[route.id] = condition.mode
        route.lockCondition = null
      }
    })
    resetLockIds.value = resetLockIds.value.filter(id => {
      const route = routesById.value.get(id)
      return route?.lockCondition && !getRouteLockState(route, prerequisiteStates.value)?.conditionsMet
    })
  }

  function deleteRoute(route: Route) {
    const dependents = draftRoutes.value.filter(item => item.lockCondition?.preRouteIds.includes(route.id))
    if (dependents.length) {
      errorMessage.value = `无法删除：${dependents.map(item => `「${item.name || '未命名线路'}」`).join('、')}仍依赖此线路，请先修改剧情锁条件。`
      return false
    }
    removeRouteFromTree(draftTree.value, route.id)
    draftRoutes.value = draftRoutes.value.filter(item => item.id !== route.id)
    // 已排除被引用的线路，只需清理当前线路的临时设置。
    resetLockIds.value = resetLockIds.value.filter(id => id !== route.id)
    delete lockModes.value[route.id]
    errorMessage.value = ''
    return true
  }

  // 历史只包含可保存的草稿和临时锁设置，不回放选区、缩放或请求状态。
  function snapshot() {
    return {
      routes: draftRoutes.value, tree: draftTree.value, reset: resetLockIds.value,
      modes: lockModes.value, applied: applied.value
    }
  }

  function replace(state: ReturnType<typeof snapshot>) {
    draftRoutes.value = state.routes
    draftTree.value = state.tree
    resetLockIds.value = state.reset
    lockModes.value = state.modes
    applied.value = state.applied
    errorMessage.value = ''
  }

  return {
    draftRoutes, draftTree, routesById, removedCount, selectedId, selected, applied, saving, errorMessage,
    prerequisiteTags, hasCandidates, blocked, canResetLock, resetLock, lockOptions, lockModes,
    setLockMode, togglePrerequisite, handleTypeChange, cleanPrerequisites, resetLockIds,
    deleteRoute, snapshot, replace
  }
}

export type RouteDraft = ReturnType<typeof useRouteDraft>
