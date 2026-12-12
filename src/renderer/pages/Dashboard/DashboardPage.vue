<!-- src/renderer/pages/Dashboard/DashboardPage.vue -->
<template>
  <div class="dashboard-layout">
    <header class="drag-region">
      <h1>统计</h1>
    </header>

    <main ref="contentElement" class="main-content" @scroll.passive="handleContentScroll">
      <div class="dashboard-toolbar">
        <div class="page-tabs">
          <button
            v-for="tab in tabs"
            :key="tab.value"
            :class="{ active: activeTab === tab.value }"
            :aria-pressed="activeTab === tab.value"
            @click="switchTab(tab.value)"
          >
            {{ tab.label }}
          </button>
        </div>
      </div>

      <p v-if="globalsError" class="status-error" role="alert">{{ globalsError }}</p>

      <!-- 总览 -->
      <template v-if="activeTab === 'overview'">
        <div class="kpi-row">
          <section class="card kpi-card">
            <div class="kpi-header">
              <span class="kpi-label">今日游玩</span>
              <Clock class="kpi-icon" :size="16" :stroke-width="1.8" />
            </div>
            <span class="kpi-value"><KpiTime :text="todayText" /></span>
          </section>
          <section class="card kpi-card">
            <div class="kpi-header">
              <span class="kpi-label">连续游玩</span>
              <Flame class="kpi-icon" :size="16" :stroke-width="1.8" />
            </div>
            <span class="kpi-value">
              <template v-if="globals">{{ globals.streakDays }}<small>天</small></template>
              <template v-else>—</template>
            </span>
          </section>
          <section class="card kpi-card">
            <div class="kpi-header">
              <span class="kpi-label">累计游玩</span>
              <Hourglass class="kpi-icon" :size="16" :stroke-width="1.8" />
            </div>
            <span class="kpi-value"><KpiTime :text="totalText" /></span>
          </section>
          <section class="card kpi-card">
            <div class="kpi-header">
              <span class="kpi-label">游戏总数</span>
              <Gamepad2 class="kpi-icon" :size="16" :stroke-width="1.8" />
            </div>
            <span class="kpi-value">{{ gameCount }}<small>部</small></span>
          </section>
        </div>

        <section v-if="heatmapDays.length" class="card">
          <div class="card-header">
            <h2>游玩热力图</h2>
            <div class="heatmap-legend" aria-hidden="true">
              <span>少</span>
              <i class="heatmap-cell level-0" />
              <i class="heatmap-cell level-1" />
              <i class="heatmap-cell level-2" />
              <i class="heatmap-cell level-3" />
              <i class="heatmap-cell level-4" />
              <span>多</span>
            </div>
          </div>

          <div class="heatmap-scroll">
            <div class="heatmap-content">
              <div
                class="heatmap-months"
                :style="{ gridTemplateColumns: `repeat(${heatmapColumns}, minmax(0, 1fr))` }"
              >
                <span
                  v-for="month in heatmapMonths"
                  :key="month.column"
                  :style="{ gridColumn: month.column }"
                >
                  {{ month.label }}
                </span>
              </div>
              <div class="heatmap-body">
                <div class="heatmap-weekdays" aria-hidden="true">
                  <span>一</span><span>三</span><span>五</span>
                </div>
                <div
                  class="heatmap-grid"
                  :style="{ gridTemplateColumns: `repeat(${heatmapColumns}, minmax(0, 1fr))` }"
                >
                  <span
                    v-for="day in heatmapDays"
                    :key="day.date"
                    class="heatmap-cell"
                    :class="`level-${heatLevel(day.seconds)}`"
                    :aria-label="heatmapTitle(day)"
                    @pointerenter="showHeatmapTooltip($event, day)"
                    @pointerleave="playtimeTooltip.hide($event.currentTarget as HTMLElement)"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <div class="overview-charts">
          <section class="card">
            <div class="card-header"><h2>时段分布</h2></div>
            <div class="chart-panel small">
              <Bar :data="hourChartData" :options="hourChartOptions" :plugins="playtimeTooltip.chartPlugins" />
            </div>
          </section>
          <section class="card">
            <div class="card-header"><h2>星期分布</h2></div>
            <div class="chart-panel small">
              <Line :data="weekdayChartData" :options="weekdayChartOptions" :plugins="playtimeTooltip.chartPlugins" />
            </div>
          </section>
        </div>

        <section class="card">
          <div class="card-header">
            <h2>时长排行</h2>
          </div>

          <ul v-if="rankedGames.length" class="game-rows">
            <li v-for="(item, index) in rankedGames" :key="item.game.id" @click="openGame(item.game.id)">
              <span class="row-rank">{{ index + 1 }}</span>
              <img v-if="item.game.media.coverPath" class="row-thumb" :src="item.game.media.coverPath" alt="" />
              <span v-else class="row-thumb row-thumb-placeholder"><Gamepad2 :size="16" /></span>
              <span class="row-title">{{ displayTitle(item.game) }}</span>
              <span class="row-time">{{ formatSeconds(item.seconds) }}</span>
            </li>
          </ul>
          <p v-else class="empty-hint">还没有游玩记录</p>
        </section>
      </template>

      <!-- 周 / 月 / 年 -->
      <template v-else>
        <!-- 年报：本期核心指标 -->
        <div v-if="activeGranularity === 'year'" class="kpi-row">
          <section class="card kpi-card">
            <span class="kpi-label">总时长</span>
            <div class="kpi-value-line">
              <span class="kpi-value"><KpiTime :text="formatSeconds(rangeTotalSeconds)" /></span>
              <span v-if="yearComparison" class="kpi-delta" :class="yearComparison.direction">
                <TrendingUp v-if="yearComparison.direction === 'up'" :size="13" :stroke-width="2" />
                <TrendingDown v-else :size="13" :stroke-width="2" />
                <span><KpiTime :text="yearComparison.text" /></span>
              </span>
            </div>
          </section>
          <section class="card kpi-card">
            <span class="kpi-label">游戏天数</span>
            <span class="kpi-value">{{ playedDayCount }}<small>天</small></span>
          </section>
          <section class="card kpi-card">
            <span class="kpi-label">日均时长</span>
            <span class="kpi-value"><KpiTime :text="formatSeconds(dailyAverageSeconds)" /></span>
          </section>
          <section class="card kpi-card">
            <span class="kpi-label">游玩游戏数</span>
            <span class="kpi-value">{{ rangeGames.length }}<small>部</small></span>
          </section>
        </div>

        <section class="card">
          <div class="card-header">
            <div class="range-nav">
              <button class="range-arrow" aria-label="上一个周期" @click="shiftPeriod(-1)">
                <ChevronLeft :size="17" />
              </button>
              <span class="range-label">{{ rangeLabel }}</span>
              <button
                class="range-arrow"
                :disabled="isCurrentPeriod"
                :aria-label="isCurrentPeriod ? '已是当前周期' : '下一个周期'"
                @click="shiftPeriod(1)"
              >
                <ChevronRight :size="17" />
              </button>
            </div>
          </div>

          <div
            class="chart-panel"
            :class="{ 'month-link-hovered': activeGranularity === 'year' && yearBarHovered }"
            @pointerleave="yearBarHovered = false"
          >
            <Bar :data="rangeChartData" :options="rangeChartOptions" :plugins="playtimeTooltip.chartPlugins" />
          </div>
          <p v-if="rangeError" class="status-error" role="alert">{{ rangeError }}</p>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>游玩记录</h2>
            <span v-if="rangeTotalSeconds > 0 && activeGranularity !== 'year'" class="list-meta">
              {{ rangeSummaryText }}
            </span>
          </div>

          <ul v-if="rangeGames.length" class="game-rows">
            <li v-for="item in rangeGames" :key="item.game.id" @click="openGame(item.game.id)">
              <img v-if="item.game.media.coverPath" class="row-thumb" :src="item.game.media.coverPath" alt="" />
              <span v-else class="row-thumb row-thumb-placeholder"><Gamepad2 :size="16" /></span>
              <span class="row-title">{{ displayTitle(item.game) }}</span>
              <span class="row-time">{{ formatSeconds(item.seconds) }}</span>
            </li>
          </ul>
          <p v-else class="empty-hint">该范围还没有游玩记录</p>
        </section>
      </template>
    </main>
    <PlaytimeTooltip :content="tooltipContent" @dismiss="playtimeTooltip.hide()" />
  </div>
</template>

<script setup lang="ts">
import { useChartTheme } from '@/renderer/composables/useChartTheme'
import { usePlaytimeTooltip } from '@/renderer/composables/usePlaytimeTooltip'
import PlaytimeTooltip from '@/renderer/components/PlaytimeTooltip.vue'
import { computed, h, onActivated, onDeactivated, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Bar, Line } from 'vue-chartjs'
import {
  Chart,
  BarElement,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  type ChartData,
  type ChartOptions
} from 'chart.js'
import { ChevronLeft, ChevronRight, Clock, Flame, Gamepad2, Hourglass, TrendingDown, TrendingUp } from '@lucide/vue'
import type { Game, PlaytimeGlobals, PlaytimeHeatmapDay, PlaytimeRangeData } from '@/shared/types'
import { formatLocalDate } from '@/shared/utils'
import { parseLocalDate, weekdayIndex } from '@/shared/utils/playtime'
import { useGameStore } from '@/renderer/stores/game.store'
import { useSessionStore } from '@/renderer/stores/session.store'
import { useSettingsStore } from '@/renderer/stores/settings.store'

Chart.register(BarElement, LineElement, PointElement, CategoryScale, LinearScale, Tooltip)

type RangeGranularity = 'week' | 'month' | 'year'
type TabValue = 'overview' | RangeGranularity
interface DateRange { start: string; end: string }

const chartTheme = useChartTheme()
const playtimeTooltip = usePlaytimeTooltip()
const { content: tooltipContent } = playtimeTooltip
const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

const router = useRouter()
const gameStore = useGameStore()
const sessionStore = useSessionStore()
const settingsStore = useSettingsStore()

const tabs: { label: string; value: TabValue }[] = [
  { label: '总览', value: 'overview' },
  { label: '年报', value: 'year' },
  { label: '月报', value: 'month' },
  { label: '周报', value: 'week' }
]
const activeTab = ref<TabValue>('overview')
const contentElement = ref<HTMLElement | null>(null)
const yearBarHovered = ref(false)

// 各范围页独立记住浏览位置，切换 tab 不重置。
const anchors = reactive<Record<RangeGranularity, Date>>({
  week: new Date(),
  month: new Date(),
  year: new Date()
})

const activeGranularity = computed<RangeGranularity | null>(() =>
  activeTab.value === 'overview' ? null : activeTab.value
)

function periodRange(value: RangeGranularity, anchor: Date): DateRange {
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

function shiftRange(value: RangeGranularity, range: DateRange, delta: number): DateRange {
  const start = parseLocalDate(range.start)
  if (value === 'week') {
    const nextStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7 * delta)
    const nextEnd = new Date(nextStart)
    nextEnd.setDate(nextStart.getDate() + 6)
    return { start: formatLocalDate(nextStart), end: formatLocalDate(nextEnd) }
  }
  if (value === 'month') {
    return {
      start: formatLocalDate(new Date(start.getFullYear(), start.getMonth() + delta, 1)),
      end: formatLocalDate(new Date(start.getFullYear(), start.getMonth() + delta + 1, 0))
    }
  }
  const year = start.getFullYear() + delta
  return { start: `${year}-01-01`, end: `${year}-12-31` }
}

const currentPeriod = computed<DateRange | null>(() => {
  const value = activeGranularity.value
  return value ? periodRange(value, anchors[value]) : null
})

const previousPeriod = computed<DateRange | null>(() => {
  const value = activeGranularity.value
  const period = currentPeriod.value
  return value && period ? shiftRange(value, period, -1) : null
})

const asOf = ref(new Date())
const isCurrentPeriod = computed(() => {
  const value = activeGranularity.value
  const period = currentPeriod.value
  if (!value || !period) return false
  return period.start === periodRange(value, asOf.value).start
})

function shiftPeriod(delta: number) {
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

// 数据
const globals = ref<PlaytimeGlobals | null>(null)
const rangeData = ref<PlaytimeRangeData | null>(null)
const globalsError = ref('')
const rangeError = ref('')
let rangeRequestId = 0
let globalsRequestId = 0

async function loadGlobals() {
  const requestId = ++globalsRequestId
  globalsError.value = ''
  try {
    const result = await window.databaseAPI.getPlaytimeGlobals()
    if (requestId === globalsRequestId) globals.value = result
  } catch (error) {
    console.error('Failed to load playtime globals:', error)
    if (requestId === globalsRequestId) globalsError.value = '统计数据加载失败'
  }
}

async function loadRange() {
  const period = currentPeriod.value
  const previous = previousPeriod.value
  if (!period || !previous) return
  const requestId = ++rangeRequestId
  rangeError.value = ''
  try {
    const result = await window.databaseAPI.getPlaytimeRange(
      period.start,
      period.end,
      previous.start,
      previous.end
    )
    if (requestId === rangeRequestId) rangeData.value = result
  } catch (error) {
    console.error('Failed to load playtime range:', error)
    if (requestId === rangeRequestId) rangeError.value = '统计加载失败'
  }
}

// 保活期间不在后台查询，返回时再刷新当前选中的统计周期。
let savedScrollTop = 0
let active = false

function handleContentScroll() {
  if (contentElement.value) savedScrollTop = contentElement.value.scrollTop
}

function restoreContentScroll() {
  if (contentElement.value) contentElement.value.scrollTop = savedScrollTop
}

function refreshStats() {
  asOf.value = new Date()
  void loadGlobals()
  if (activeGranularity.value) void loadRange()
}

onActivated(() => {
  active = true
  restoreContentScroll()
  refreshStats()
})
onDeactivated(() => { active = false })

watch(() => sessionStore.statsRevision, () => {
  if (active) refreshStats()
})

watch(currentPeriod, period => {
  if (period) void loadRange()
})

function switchTab(value: TabValue) {
  if (activeTab.value === value) return
  yearBarHovered.value = false
  activeTab.value = value
  // 页面级切换回到顶部，避免沿用上一视图的滚动位置。
  if (contentElement.value) contentElement.value.scrollTop = 0
}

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

// 沿用全局时长格式，仅在指标卡中为单位单独排版。
const KpiTime = ({ text }: { text: string }) =>
  text.split(/([hm])/).map(part => part === 'h' || part === 'm' ? h('small', part) : part)

// 总览数字
const gameCount = computed(() => gameStore.games.length)
const totalPlaytimeSeconds = computed(() =>
  gameStore.games.reduce(
    (sum, game) => sum + game.record.sessionPlaytime + game.record.extraPlaytime,
    0
  )
)
const todayText = computed(() => (globals.value ? formatSeconds(globals.value.todaySeconds) : '—'))
const totalText = computed(() => formatSeconds(totalPlaytimeSeconds.value))

// 范围聚合
const rangeTotalsByDate = computed(() => {
  const totals = new Map<string, number>()
  for (const row of rangeData.value?.days ?? []) {
    totals.set(row.date, (totals.get(row.date) ?? 0) + row.seconds)
  }
  return totals
})

const rangeTotalSeconds = computed(() => {
  let total = 0
  for (const seconds of rangeTotalsByDate.value.values()) total += seconds
  return total
})

const rangeGames = computed(() => {
  const totals = new Map<string, number>()
  for (const row of rangeData.value?.days ?? []) {
    totals.set(row.gameId, (totals.get(row.gameId) ?? 0) + row.seconds)
  }
  const items: { game: Game; seconds: number }[] = []
  for (const [gameId, seconds] of totals) {
    const game = gameStore.getGameById(gameId)
    if (game && seconds > 0) items.push({ game, seconds })
  }
  return items.sort((a, b) => b.seconds - a.seconds)
})

function diffDays(start: string, end: string): number {
  const startDate = parseLocalDate(start)
  const endDate = parseLocalDate(end)
  return Math.round(
    (Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()) -
      Date.UTC(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())) /
      86400000
  )
}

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

const comparisonText = computed(() => {
  const previousSeconds = rangeData.value?.previousSeconds ?? 0
  if (previousSeconds <= 0 || rangeTotalSeconds.value <= 0) return ''
  const diff = rangeTotalSeconds.value - previousSeconds
  if (diff === 0) return ''
  return `较${comparisonPeriodName.value} ${diff > 0 ? '+' : '−'}${formatSeconds(Math.abs(diff))}`
})

const rangeSummaryText = computed(() => {
  const parts = [formatSeconds(rangeTotalSeconds.value)]
  if (dailyAverageSeconds.value > 0) parts.push(`日均 ${formatSeconds(dailyAverageSeconds.value)}`)
  if (comparisonText.value) parts.push(comparisonText.value)
  return parts.join(' · ')
})

// 年报卡片：总时长较上一年变化，红色表示增加、绿色表示减少。
const yearComparison = computed(() => {
  if (activeGranularity.value !== 'year') return null
  const previousSeconds = rangeData.value?.previousSeconds ?? 0
  if (previousSeconds <= 0 || rangeTotalSeconds.value <= 0) return null
  const diff = rangeTotalSeconds.value - previousSeconds
  if (diff === 0) return null
  return {
    direction: diff > 0 ? 'up' : 'down',
    text: `${diff > 0 ? '+' : '−'}${formatSeconds(Math.abs(diff))}`
  }
})

const playedDayCount = computed(() => rangeTotalsByDate.value.size)

const rangeChartData = computed<ChartData<'bar'>>(() => {
  const value = activeGranularity.value
  const period = currentPeriod.value
  if (!value || !period) return { labels: [], datasets: [] }

  const labels: string[] = []
  const values: number[] = []

  if (value === 'year') {
    // 年报以小时为单位（保留一位小数），与总览分布图一致。
    const monthTotals = new Array<number>(12).fill(0)
    for (const [date, seconds] of rangeTotalsByDate.value) {
      monthTotals[Number(date.slice(5, 7)) - 1] += seconds
    }
    for (let month = 0; month < 12; month += 1) {
      labels.push(`${month + 1}月`)
      values.push(Math.round(monthTotals[month] / 360) / 10)
    }
  } else {
    const endDate = parseLocalDate(period.end)
    for (
      const cursor = parseLocalDate(period.start);
      cursor <= endDate;
      cursor.setDate(cursor.getDate() + 1)
    ) {
      const key = formatLocalDate(cursor)
      labels.push(
        value === 'week' ? WEEKDAY_LABELS[weekdayIndex(key)] : String(cursor.getDate())
      )
      values.push(Math.round((rangeTotalsByDate.value.get(key) ?? 0) / 60))
    }
  }

  return {
    labels,
    datasets: [{
      data: values,
      backgroundColor: chartTheme.value.accent,
      borderRadius: 3,
      maxBarThickness: 28
    }]
  }
})

function buildChartOptions<T extends 'bar' | 'line' = 'bar'>(
  tooltipSeconds: (value: number) => number,
  yTickLabel: (value: string | number) => string,
  showEveryDayLabel = false,
  tooltipTitle?: (label: string) => string
) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    plugins: {
      legend: { display: false },
      tooltip: playtimeTooltip.chartOptions<T>(item => ({
        label: '游玩时长',
        value: formatSeconds(tooltipSeconds(Number(item.raw)))
      }), item => tooltipTitle?.(item.label) ?? item.label)
    },
    scales: {
      x: {
        grid: { display: false },
        border: { display: false },
        ticks: {
          color: chartTheme.value.label,
          font: { family: chartTheme.value.fontFamily, size: 11 },
          autoSkip: !showEveryDayLabel,
          maxTicksLimit: showEveryDayLabel ? undefined : 12
        }
      },
      y: {
        beginAtZero: true,
        grid: { color: chartTheme.value.grid },
        border: { display: false },
        ticks: { color: chartTheme.value.label, font: { family: chartTheme.value.fontFamily, size: 11 }, callback: yTickLabel }
      }
    }
  }
}

// 范围图以分钟为数值（月报横轴逐日标注），分布图以小时为数值。
const barChartOptions = computed(() => buildChartOptions(minutes => Math.round(minutes * 60), value => String(value)))
const dayChartOptions = computed(() => buildChartOptions(
  minutes => Math.round(minutes * 60),
  value => String(value),
  true,
  label => `${label}日`
))
const weekdayChartOptions = computed(() => buildChartOptions<'line'>(
  hours => Math.round(hours * 3600),
  value => `${value}h`
))
const yearChartOptions = computed<ChartOptions<'bar'>>(() => ({
  ...buildChartOptions(hours => Math.round(hours * 3600), value => `${value}h`),
  interaction: { mode: 'nearest', intersect: true },
  onHover(_event, elements) {
    const month = elements[0]?.index
    yearBarHovered.value = month !== undefined && Number(rangeChartData.value.datasets[0]?.data[month]) > 0
  },
  onClick(_event, elements) {
    const month = elements[0]?.index
    if (activeTab.value !== 'year' || month === undefined) return
    if (!(Number(rangeChartData.value.datasets[0]?.data[month]) > 0)) return
    anchors.month = new Date(anchors.year.getFullYear(), month, 1)
    playtimeTooltip.hide()
    rangeData.value = null
    switchTab('month')
  }
}))
const hourChartOptions = computed(() => buildChartOptions(
  hours => Math.round(hours * 3600),
  value => `${value}h`,
  false,
  label => `${label.padStart(2, '0')}:00 – ${String(Number(label) + 1).padStart(2, '0')}:00`
))

const rangeChartOptions = computed(() =>
  activeGranularity.value === 'year'
    ? yearChartOptions.value
    : activeGranularity.value === 'month'
      ? dayChartOptions.value
      : barChartOptions.value
)

// 总览分布（小时单位，保留一位小数）
const hourChartData = computed<ChartData<'bar'>>(() => {
  const seconds = globals.value?.hourSeconds ?? new Array<number>(24).fill(0)
  return {
    labels: seconds.map((_, index) => String(index)),
    datasets: [{
      data: seconds.map(value => Math.round(value / 360) / 10),
      backgroundColor: chartTheme.value.accent,
      borderRadius: 3,
      maxBarThickness: 18
    }]
  }
})

const weekdayChartData = computed<ChartData<'line'>>(() => {
  const seconds = globals.value?.weekdaySeconds ?? new Array<number>(7).fill(0)
  return {
    labels: WEEKDAY_LABELS,
    datasets: [{
      data: seconds.map(value => Math.round(value / 360) / 10),
      borderColor: chartTheme.value.accent,
      borderWidth: 2,
      pointBackgroundColor: chartTheme.value.accent,
      pointRadius: 3,
      pointHoverRadius: 5,
      cubicInterpolationMode: 'monotone'
    }]
  }
})

// 热力图：globals 的日期序列从周一开始，按列填充即为自然周。
const heatmapDays = computed(() => globals.value?.heatmapDays ?? [])
// 约 53 列，由实际天数决定。
const heatmapColumns = computed(() => Math.ceil(heatmapDays.value.length / 7))

const heatmapMonths = computed(() => {
  const months: { column: number; label: string }[] = []
  let lastColumn = -3
  heatmapDays.value.forEach((day, index) => {
    if (day.date.slice(8, 10) !== '01') return
    const column = Math.floor(index / 7) + 1
    if (column - lastColumn < 3) return
    // 末尾列放不下标签，显示会溢出容器并触发滚动条，直接跳过。
    if (column > heatmapColumns.value - 2) return
    months.push({ column, label: `${Number(day.date.slice(5, 7))}月` })
    lastColumn = column
  })
  return months
})

function heatLevel(seconds: number): number {
  if (seconds <= 0) return 0
  if (seconds < 30 * 60) return 1
  if (seconds < 90 * 60) return 2
  if (seconds < 180 * 60) return 3
  return 4
}

function heatmapTitle(day: PlaytimeHeatmapDay): string {
  return `${day.date} · ${day.seconds > 0 ? formatSeconds(day.seconds) : '无记录'}`
}

function showHeatmapTooltip(event: PointerEvent, day: PlaytimeHeatmapDay) {
  const cell = event.currentTarget as HTMLElement
  const bounds = cell.getBoundingClientRect()
  playtimeTooltip.show(cell, {
    x: bounds.left + bounds.width / 2,
    top: bounds.top,
    bottom: bounds.bottom,
    title: day.date,
    rows: [day.seconds > 0
      ? { label: '游玩时长', value: formatSeconds(day.seconds) }
      : { value: '无记录' }]
  })
}

// 总排行
const rankedGames = computed(() =>
  gameStore.games
    .map(game => ({ game, seconds: game.record.sessionPlaytime + game.record.extraPlaytime }))
    .filter(item => item.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
)

function displayTitle(game: Game): string {
  const preferLocalized = (settingsStore.settings?.gameTitle ?? 'Local') === 'Local'
  return (preferLocalized && game.localizedTitle) || game.originalTitle
}

function openGame(id: string) {
  // 标记来源，游戏页返回时回到统计页（由 KeepAlive 保留本页状态与滚动位置）。
  router.push({ path: `/game/${id}`, query: { from: 'dashboard' } })
}
</script>

<style scoped>
.dashboard-layout {
  --dashboard-inset: clamp(20px, 4vw, 50px);
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--theme-page);
  color: var(--theme-text);
}

.drag-region {
  position: fixed;
  inset: 0 148px auto 0;
  height: 52px;
  display: flex;
  align-items: flex-end;
  padding-left: var(--dashboard-inset);
  -webkit-app-region: drag;
}

.drag-region h1 {
  margin: 0;
  color: var(--theme-text);
  font-size: 26px;
  font-weight: 750;
  line-height: 1.15;
  letter-spacing: -.045em;
}

.main-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* 始终预留纵向滚动条槽位，切换范围导致内容增减时宽度不跳动。 */
  scrollbar-gutter: stable;
  margin-top: 52px;
  padding: 12px var(--dashboard-inset) 40px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.main-content::-webkit-scrollbar {
  width: 6px;
}
.main-content::-webkit-scrollbar-thumb {
  background: var(--theme-border-strong);
  border-radius: 999px;
}

.dashboard-toolbar {
  display: flex;
  align-items: center;
}

.page-tabs {
  display: flex;
  gap: 4px;
}
.page-tabs button {
  position: relative;
  padding: 8px 12px 11px;
  border: 0;
  background: transparent;
  color: var(--theme-text-muted);
  font: inherit;
  font-size: 15px;
  cursor: pointer;
}
.page-tabs button:hover {
  color: var(--theme-accent);
}
.page-tabs button:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 2px;
  border-radius: 4px;
}
.page-tabs button.active {
  color: var(--theme-accent);
  font-weight: 600;
}
.page-tabs button.active::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: 0;
  height: 3px;
  border-radius: 3px;
  background: var(--theme-action);
}

.kpi-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.kpi-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px 20px;
}
.kpi-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.kpi-label {
  color: var(--theme-text-muted);
  font-size: 13px;
}
.kpi-icon {
  color: var(--theme-text-muted);
}
.kpi-value {
  color: var(--theme-text);
  font-size: 23px;
  font-weight: 600;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.kpi-value :deep(small) {
  margin-inline: 2px 3px;
  color: var(--theme-text-muted);
  font-size: 12px;
  font-weight: 400;
}
.kpi-value-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}
.kpi-delta {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.kpi-delta :deep(small) { font-size: 10px; }
.kpi-delta.up {
  color: var(--theme-danger);
}
.kpi-delta.down {
  color: var(--theme-success);
}

.card {
  border: 1px solid var(--theme-border);
  border-radius: 14px;
  background: var(--theme-surface-glass);
  box-shadow: 0 7px 25px var(--theme-shadow);
  padding: 18px 22px 20px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-bottom: 14px;
}
.card-header h2 {
  margin: 0;
  color: var(--theme-text);
  font-size: 15px;
  font-weight: 600;
}

.range-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.range-arrow {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--theme-text-secondary);
  cursor: pointer;
}
.range-arrow:hover:not(:disabled) {
  background: var(--theme-surface-muted);
}
.range-arrow:disabled {
  color: var(--theme-text-muted);
  cursor: default;
}
.range-arrow:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 2px;
}
.range-label {
  min-width: 100px;
  text-align: center;
  color: var(--theme-text);
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.chart-panel {
  height: 255px;
  padding-top: 4px;
}
.chart-panel.month-link-hovered {
  cursor: pointer;
}

.chart-panel.small {
  height: 190px;
}

.list-meta {
  color: var(--theme-text-muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.game-rows {
  list-style: none;
  margin: 0;
  padding: 0;
}
.game-rows li {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
}
.game-rows li:hover {
  background: var(--theme-surface-muted);
}
.row-thumb {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 4px;
  object-fit: cover;
  object-position: center;
  background: var(--theme-surface-muted);
}
.row-thumb-placeholder {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-text-muted);
}
.row-rank {
  flex: none;
  width: 20px;
  text-align: right;
  color: var(--theme-text-muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.row-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--theme-text);
  font-size: 14px;
}
.row-time {
  flex: none;
  color: var(--theme-text-secondary);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}

.empty-hint {
  margin: 12px 0;
  color: var(--theme-text-muted);
  font-size: 14px;
  text-align: center;
}
.status-error {
  margin: 0;
  color: var(--theme-danger);
  font-size: 13px;
}

.heatmap-scroll {
  overflow-x: auto;
  padding-bottom: 2px;
}
.heatmap-scroll::-webkit-scrollbar {
  height: 6px;
}
.heatmap-scroll::-webkit-scrollbar-thumb {
  background: var(--theme-border-strong);
  border-radius: 999px;
}
.heatmap-content {
  width: 100%;
  min-width: 620px;
  /* 兜底裁剪亚像素溢出，避免容器凭空出现横向滚动条。 */
  overflow: hidden;
}
.heatmap-months {
  display: grid;
  column-gap: 3px;
  margin-left: 21px;
  margin-bottom: 4px;
  height: 14px;
  overflow: hidden;
  color: var(--theme-text-muted);
  font-size: 10px;
}
.heatmap-months span {
  white-space: nowrap;
}
.heatmap-body {
  display: flex;
  align-items: stretch;
  gap: 6px;
}
.heatmap-weekdays {
  display: grid;
  grid-template-rows: repeat(7, 1fr);
  row-gap: 3px;
  width: 15px;
  color: var(--theme-text-muted);
  font-size: 10px;
}
.heatmap-weekdays span {
  align-self: center;
  line-height: 1;
}
.heatmap-weekdays span:nth-child(1) {
  grid-row: 1;
}
.heatmap-weekdays span:nth-child(2) {
  grid-row: 3;
}
.heatmap-weekdays span:nth-child(3) {
  grid-row: 5;
}
.heatmap-grid {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-rows: repeat(7, auto);
  grid-auto-flow: column;
  gap: 3px;
}
.heatmap-cell {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 2px;
  background: var(--theme-surface-muted);
}
.heatmap-cell.level-1 {
  background: color-mix(in srgb, var(--theme-accent) 22%, var(--theme-surface));
}
.heatmap-cell.level-2 {
  background: color-mix(in srgb, var(--theme-accent) 44%, var(--theme-surface));
}
.heatmap-cell.level-3 {
  background: color-mix(in srgb, var(--theme-accent) 68%, var(--theme-surface));
}
.heatmap-cell.level-4 {
  background: var(--theme-accent);
}
.heatmap-legend {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--theme-text-muted);
  font-size: 11px;
}
.heatmap-legend .heatmap-cell {
  width: 10px;
  height: 10px;
  aspect-ratio: auto;
}

.overview-charts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}

@media (max-width: 800px) {
  .kpi-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 860px) {
  .overview-charts {
    grid-template-columns: 1fr;
  }
}
</style>
