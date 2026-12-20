import { computed, type Ref } from 'vue'
import type { Game, PlaytimeRangeData } from '@/shared/types'
import { formatLocalDate } from '@/shared/utils'
import { useGameStore } from '@/renderer/stores/game.store'
import { useSettingsStore } from '@/renderer/stores/settings.store'
import { diffDays, type DashboardPeriod } from './useDashboardPeriod'

export interface YearMetrics {
  total: string
  average: string
  playedDays: number
  games: number
  comparison: { direction: 'up' | 'down'; text: string } | null
}

export interface GamePlaytime {
  game: Game
  seconds: number
}

export function useDashboardTime() {
  const settingsStore = useSettingsStore()
  // 时长格式跟随全局设置，与游戏页保持一致。
  const playtimeFormat = computed(() => settingsStore.settings?.playtimeFormat ?? 'detail')

  function formatSeconds(seconds: number): string {
    if (seconds <= 0) return '0m'
    if (seconds < 60) return '<1m'
    if (playtimeFormat.value === 'decimal') return `${(seconds / 3600).toFixed(1)}h`
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    return hours > 0 ? `${hours}h${minutes}m` : `${minutes}m`
  }
  return formatSeconds
}

export function useDashboardStats(period: DashboardPeriod, rangeData: Ref<PlaytimeRangeData | null>) {
  const { currentPeriod, activeGranularity, isCurrentPeriod, asOf } = period
  const gameStore = useGameStore()
  const formatSeconds = useDashboardTime()

  // 总排行
  const rankedGames = computed(() =>
    gameStore.games
      .map(game => ({ game, seconds: game.record.sessionPlaytime + game.record.extraPlaytime }))
      .filter(item => item.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds)
  )
  // 额外时长没有日期，只计入总览。周期统计使用主进程按本地日期拆分的记录。
  const totalPlaytimeSeconds = computed(() => rankedGames.value.reduce((sum, item) => sum + item.seconds, 0))
  const totals = computed(() => {
    const byDate = new Map<string, number>()
    const byGame = new Map<string, number>()
    let seconds = 0
    for (const row of rangeData.value?.days ?? []) {
      byDate.set(row.date, (byDate.get(row.date) ?? 0) + row.seconds)
      byGame.set(row.gameId, (byGame.get(row.gameId) ?? 0) + row.seconds)
      seconds += row.seconds
    }
    return { byDate, byGame, seconds }
  })

  const rangeTotalsByDate = computed(() => totals.value.byDate)
  const rangeTotalSeconds = computed(() => totals.value.seconds)
  const rangeGames = computed(() => {
    const items: GamePlaytime[] = []
    for (const [gameId, seconds] of totals.value.byGame) {
      const game = gameStore.getGameById(gameId)
      if (game && seconds > 0) items.push({ game, seconds })
    }
    return items.sort((a, b) => b.seconds - a.seconds)
  })

  const dailyAverageSeconds = computed(() => {
    const period = currentPeriod.value
    if (!period || rangeTotalSeconds.value <= 0) return 0
    let days: number
    if (isCurrentPeriod.value) {
      const today = formatLocalDate(asOf.value)
      days = diffDays(period.start, today < period.end ? today : period.end) + 1
    } else {
      days = diffDays(period.start, period.end) + 1
    }
    return days > 0 ? Math.round(rangeTotalSeconds.value / days) : 0
  })

  const comparisonPeriodName = computed(() => {
    if (!activeGranularity.value) return ''
    if (activeGranularity.value === 'week') return isCurrentPeriod.value ? '上周' : '前一周'
    if (activeGranularity.value === 'month') return isCurrentPeriod.value ? '上月' : '前一月'
    return isCurrentPeriod.value ? '去年' : '前一年'
  })

  const comparison = computed(() => {
    const previous = rangeData.value?.previousSeconds ?? 0
    const diff = rangeTotalSeconds.value - previous
    if (previous <= 0 || rangeTotalSeconds.value <= 0 || !diff) return null
    return {
      direction: diff > 0 ? 'up' as const : 'down' as const,
      text: `${diff > 0 ? '+' : '−'}${formatSeconds(Math.abs(diff))}`
    }
  })

  const rangeSummaryText = computed(() => {
    if (!rangeTotalSeconds.value || activeGranularity.value === 'year') return ''
    const parts = [formatSeconds(rangeTotalSeconds.value)]
    if (dailyAverageSeconds.value > 0) parts.push(`日均 ${formatSeconds(dailyAverageSeconds.value)}`)
    if (comparison.value) parts.push(`较${comparisonPeriodName.value} ${comparison.value.text}`)
    return parts.join(' · ')
  })

  const yearMetrics = computed<YearMetrics | null>(() => rangeData.value ? {
    total: formatSeconds(rangeTotalSeconds.value),
    average: formatSeconds(dailyAverageSeconds.value),
    playedDays: rangeTotalsByDate.value.size,
    games: rangeGames.value.length,
    comparison: comparison.value
  } : null)

  return { rankedGames, totalPlaytimeSeconds, rangeTotalsByDate, rangeGames, yearMetrics, rangeSummaryText }
}
