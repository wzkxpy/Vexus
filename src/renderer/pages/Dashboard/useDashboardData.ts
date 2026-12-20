import { onActivated, onDeactivated, ref, shallowRef, watch } from 'vue'
import type { PlaytimeGlobals, PlaytimeRangeData } from '@/shared/types'
import { useSessionStore } from '@/renderer/stores/session.store'
import type { DashboardPeriod } from './useDashboardPeriod'

export function useDashboardData(period: DashboardPeriod) {
  const sessionStore = useSessionStore()
  const active = ref(false)
  const globals = shallowRef<PlaytimeGlobals | null>(null)
  const rangeData = shallowRef<PlaytimeRangeData | null>(null)
  const globalsError = ref('')
  const rangeError = ref('')
  const rangePending = ref(false)

  // KeepAlive 隐藏页面时停止查询。重新进入时按当前日期刷新统计和日均时长。
  onActivated(() => { active.value = true })
  onDeactivated(() => { active.value = false })
  const revision = () => sessionStore.statsRevision

  watch([active, revision], async ([visible], _, onCleanup) => {
    if (!visible) return
    period.asOf.value = new Date()
    let current = true
    onCleanup(() => { current = false })
    globalsError.value = ''
    try {
      const result = await window.databaseAPI.getPlaytimeGlobals()
      if (current) globals.value = result
    } catch (error) {
      if (!current) return
      console.error('Failed to load playtime globals:', error)
      globalsError.value = '统计数据加载失败'
    }
  })

  watch([active, revision, period.currentPeriod], async ([visible, , range], [, , previousRange], onCleanup) => {
    // 同一周期刷新时保留已有结果。切换周期时不让旧数据配上新标题。
    if (range !== previousRange) rangeData.value = null
    const previous = period.previousPeriod.value
    if (!visible || !range || !previous) return
    let current = true
    onCleanup(() => {
      current = false
      rangePending.value = false
    })
    rangePending.value = true
    rangeError.value = ''
    try {
      const result = await window.databaseAPI.getPlaytimeRange(range.start, range.end, previous.start, previous.end)
      if (current) rangeData.value = result
    } catch (error) {
      if (!current) return
      console.error('Failed to load playtime range:', error)
      rangeError.value = '统计加载失败'
    } finally {
      if (current) rangePending.value = false
    }
  })

  return { globals, rangeData, globalsError, rangeError, rangePending }
}
