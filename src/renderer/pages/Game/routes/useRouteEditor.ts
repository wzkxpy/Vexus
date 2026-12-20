import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { CommunityUpdate, Route } from '@/shared/types'
import { communityError, useCommunityStore } from '@/renderer/stores/community.store'
import { useRuntimeStore } from '@/renderer/stores/runtime.store'
import { useRouteStore } from '@/renderer/stores/route.store'
import { useSessionStore } from '@/renderer/stores/session.store'
import { cloneTree } from './routeEditorModel'
import { copyRoute, useRouteDraft, type RouteEditorSource } from './useRouteDraft'
import { useRouteCanvas } from './useRouteCanvas'
import { useRouteHistory } from './useRouteHistory'

const saveErrors = [
  ['Missing route in route tree', '部分线路缺少画布节点，请重新打开编辑器。'],
  ['Circular route prerequisites', '剧情锁存在循环依赖，请检查前置线路，不能互相等待解锁。'],
  ['Prerequisite route must exist in the same game', '前置线路不存在，请重新选择剧情锁条件。'],
  ['Route color required', '请为每条线路选择颜色。'],
  ['Route appears more than once in the route tree', '同一条线路在树中出现多次。'],
  ['Route tree root must be a route point', '线路树的根必须是线路节点。'],
  ['Invalid route tree coordinates', '线路位置数据无效，请重试。'],
  ['Unsupported route tree version', '线路树版本不受支持，请重新创建线路树。'],
  ['Route tree references an unknown route', '线路树引用了不存在的线路。'],
] as const

function saveError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('游戏标识已变化') || message.includes('游戏不存在或正在运行')) return communityError(error)
  return saveErrors.find(([key]) => message.includes(key))?.[1] ?? '保存失败，原有线路未改变，请重试。'
}

export function useRouteEditor(props: RouteEditorSource, close: () => void) {
  const draft = useRouteDraft(props)
  const canvas = useRouteCanvas(props.gameId, draft)
  const { draftRoutes, draftTree, resetLockIds, applied, saving, errorMessage, cleanPrerequisites } = draft
  const { picking, edgeMenu, nameInput, clearSelection, choose, reveal } = canvas
  const routeStore = useRouteStore()
  const sessionStore = useSessionStore()
  const community = useCommunityStore()
  const runtime = useRuntimeStore()
  const running = computed(() => runtime.isGameRunning(props.gameId))
  const preview = shallowRef<CommunityUpdate | null>(null)
  const fetching = ref(false)
  const contributing = ref(false)

  type NoticeKind = 'delete-notice' | 'receipt' | 'fetch-error'
  const notice = ref<{ kind: NoticeKind; text: string } | null>(null)
  let noticeTimer: number | undefined
  function dismissNotice() {
    window.clearTimeout(noticeTimer)
    notice.value = null
  }
  function showNotice(kind: NoticeKind, text: string) {
    dismissNotice()
    notice.value = { kind, text }
    noticeTimer = window.setTimeout(dismissNotice, 5000)
  }
  onBeforeUnmount(dismissNotice)
  onMounted(() => community.sync())
  function dismissDeletion() {
    if (notice.value?.kind === 'delete-notice') dismissNotice()
  }

  const history = useRouteHistory(draft.snapshot, () => !!canvas.dragState.value, dismissDeletion)
  function restore(direction: -1 | 1) {
    picking.value = false
    draft.replace(history.step(direction))
    edgeMenu.value = undefined
    reveal()
  }

  async function removeRoute(route: Route) {
    dismissDeletion()
    if (!draft.deleteRoute(route)) return
    history.endInputGroup()
    clearSelection()
    // 等删除快照写入后再展示，后续编辑或撤销会立即使这条提示失效。
    await nextTick()
    showNotice('delete-notice', '已删除线路「' + (route.name.trim() || '未命名线路') + '」')
  }

  async function fetchOnline() {
    if (fetching.value || saving.value) return
    fetching.value = true
    dismissNotice()
    errorMessage.value = ''
    try {
      preview.value = await window.databaseAPI.previewCommunityRoutes(props.gameId)
    } catch (cause) {
      showNotice('fetch-error', communityError(cause))
    } finally {
      fetching.value = false
    }
  }

  function applyPreview() {
    if (!preview.value || running.value) return
    const { routes, tree, source, revision } = preview.value
    history.endInputGroup()
    clearSelection()
    draft.replace({ routes, tree, reset: [], modes: {}, applied: { source, revision } })
    preview.value = null
    canvas.resetViewport()
  }

  function validateNames(message: string) {
    const invalid = draftRoutes.value.find(route => !route.name.trim())
    if (!invalid) return true
    choose(invalid)
    reveal()
    errorMessage.value = message
    return false
  }

  function openContribution() {
    if (!community.account || !draftRoutes.value.length) return
    dismissNotice()
    errorMessage.value = ''
    if (!validateNames('投稿前请填写每条线路的名称。')) return
    contributing.value = true
  }

  function submitted(id: number) {
    contributing.value = false
    showNotice('receipt', '投稿 #' + id + ' 已提交，可在设置 → VexusDB 查看审核进度。')
  }

  const saveRoutes = async () => {
    if (saving.value) return
    picking.value = false
    if (!validateNames('请填写每条线路的名称。')) {
      nextTick(() => nameInput.value?.focus())
      return
    }
    cleanPrerequisites()
    saving.value = true
    errorMessage.value = ''
    try {
      await routeStore.saveGameRoutes(
        props.gameId,
        draftRoutes.value.map(copyRoute),
        cloneTree(draftTree.value),
        [...resetLockIds.value],
        applied.value?.source
      )
      // 删除线路会由外键清空记录的 routeId，同步缓存避免继续提交已失效的线路。
      try {
        await sessionStore.refreshGameSessions(props.gameId)
      } catch {
        window.alert('线路已保存，但游玩记录刷新失败，请重新打开游戏详情。')
      }
      close()
    } catch (error) {
      console.error('Failed to save routes:', error)
      errorMessage.value = saveError(error)
    } finally {
      saving.value = false
    }
  }

  return {
    draft, canvas, history, restore, removeRoute, saveRoutes, notice, dismissNotice,
    community, running, preview, fetching, contributing, fetchOnline, applyPreview, openContribution, submitted
  }
}
