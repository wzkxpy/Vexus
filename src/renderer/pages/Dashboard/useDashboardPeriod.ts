import { computed, reactive, ref } from 'vue'
import { formatLocalDate } from '@/shared/utils'
import { parseLocalDate } from '@/shared/utils/playtime'

type RangeGranularity = 'week' | 'month' | 'year'
export type TabValue = 'overview' | RangeGranularity
interface DateRange { start: string; end: string }

export function periodRange(value: RangeGranularity, anchor: Date): DateRange {
  const year = anchor.getFullYear()
  const month = anchor.getMonth()
  if (value === 'week') {
    const monday = new Date(year, month, anchor.getDate())
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    return { start: formatLocalDate(monday), end: formatLocalDate(sunday) }
  }
  if (value === 'month') {
    return {
      start: formatLocalDate(new Date(year, month, 1)),
      end: formatLocalDate(new Date(year, month + 1, 0))
    }
  }
  return { start: `${year}-01-01`, end: `${year}-12-31` }
}

export function shiftRange(value: RangeGranularity, range: DateRange, delta: number): DateRange {
  // 从周期首日移动，避免 31 日切换到短月时跳过整个月。
  const start = parseLocalDate(range.start)
  if (value === 'week') start.setDate(start.getDate() + 7 * delta)
  else if (value === 'month') start.setMonth(start.getMonth() + delta)
  else start.setFullYear(start.getFullYear() + delta)
  return periodRange(value, start)
}

export function diffDays(start: string, end: string): number {
  const startDate = parseLocalDate(start)
  const endDate = parseLocalDate(end)
  return Math.round(
    (Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) /
      86400000
  )
}

export function useDashboardPeriod(today = new Date()) {
  const activeTab = ref<TabValue>('overview')
  // 各范围页独立记住浏览位置，切换 tab 不重置。
  const anchors = reactive<Record<RangeGranularity, Date>>({
    week: today,
    month: today,
    year: today
  })

  const activeGranularity = computed<RangeGranularity | null>(() =>
    activeTab.value === 'overview' ? null : activeTab.value
  )

  const currentPeriod = computed<DateRange | null>(() => {
    const value = activeGranularity.value
    return value ? periodRange(value, anchors[value]) : null
  })

  const previousPeriod = computed<DateRange | null>(() => {
    const value = activeGranularity.value
    const period = currentPeriod.value
    return value && period ? shiftRange(value, period, -1) : null
  })

  const asOf = ref(today)
  const isCurrentPeriod = computed(() => {
    const value = activeGranularity.value
    const period = currentPeriod.value
    if (!value || !period) return false
    return period.start === periodRange(value, asOf.value).start
  })

  function shiftPeriod(delta: -1 | 1) {
    const value = activeGranularity.value
    const period = currentPeriod.value
    if (!value || !period) return
    if (delta > 0 && isCurrentPeriod.value) return
    const shifted = shiftRange(value, period, delta)
    anchors[value] = parseLocalDate(shifted.start)
  }

  const rangeLabel = computed(() => {
    const value = activeGranularity.value
    const period = currentPeriod.value
    if (!value || !period) return ''
    const startDate = parseLocalDate(period.start)
    const endDate = parseLocalDate(period.end)
    if (value === 'year') return String(startDate.getFullYear())
    if (value === 'month') return `${startDate.getFullYear()}.${startDate.getMonth() + 1}`
    // 周视图显示周一至周日的起止范围；跨年时带上年份避免歧义。
    const startMonth = startDate.getMonth() + 1
    const startDay = startDate.getDate()
    const endMonth = endDate.getMonth() + 1
    const endDay = endDate.getDate()
    if (startDate.getFullYear() !== endDate.getFullYear()) {
      return `${startDate.getFullYear()}.${startMonth}.${startDay} – ${endDate.getFullYear()}.${endMonth}.${endDay}`
    }
    return `${startMonth}.${startDay} – ${endMonth}.${endDay}`
  })

  function openMonth(month: number) {
    if (activeTab.value !== 'year') return
    anchors.month = new Date(anchors.year.getFullYear(), month, 1)
    activeTab.value = 'month'
  }

  return {
    activeTab, activeGranularity, currentPeriod, previousPeriod, isCurrentPeriod,
    rangeLabel, shiftPeriod, openMonth, asOf
  }
}

export type DashboardPeriod = ReturnType<typeof useDashboardPeriod>
