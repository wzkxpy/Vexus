<!-- src/renderer/components/GameStats.vue -->
<template>
  <div class="stats">
    <div class="stats-header">
      <h3>每日游玩时间</h3>

      <button class="session-btn" @click="uiStore.activeModal = 'session'">
        查看 / 编辑记录
      </button>
    </div>

    <div class="chart-panel">
      <Bar v-if="chartData" :data="chartData" :options="chartOptions" :plugins="playtimeTooltip.chartPlugins" />
    </div>
    <PlaytimeTooltip :content="tooltipContent" @dismiss="playtimeTooltip.hide()" />

    <div class="summary">
      <div><span>总时长</span><strong>{{ Math.round(totalPlaytime) }}</strong><small>分钟</small></div>
      <div><span>游戏次数</span><strong>{{ playCount }}</strong><small>次</small></div>
      <div><span>次均时长</span><strong>{{ avgSession }}</strong><small>分钟</small></div>
      <div><span>日均时长</span><strong>{{ avgDaily }}</strong><small>分钟</small></div>
    </div>

  </div>
</template>


<script setup lang="ts">
import { useChartTheme } from '@/renderer/composables/useChartTheme'
import { usePlaytimeTooltip } from '@/renderer/composables/usePlaytimeTooltip'
import PlaytimeTooltip from '@/renderer/components/PlaytimeTooltip.vue'
import { computed, shallowRef, watch } from 'vue'
import { Bar } from 'vue-chartjs'
import {
  Chart,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
  type ChartData,
  type ChartOptions
} from 'chart.js'
import { useRoute } from 'vue-router'
import { useSessionStore } from '@/renderer/stores/session.store'
import { useGameStore } from '@/renderer/stores/game.store'
import { useRouteStore } from '@/renderer/stores/route.store'
import { getRouteColor } from '@/shared/routeColors'
import { useUIStore } from '@/renderer/stores/ui.store'
import { splitSessionByLocalDay } from '@/shared/utils/playtime'

Chart.register(
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend
)

const route = useRoute()
const uiStore = useUIStore()
const gameStore = useGameStore()
const sessionStore = useSessionStore()
const routeStore = useRouteStore()
const game = computed(() => {
  const id = route.params.id as string
  return gameStore.getGameById(id)
})
const sessions = computed(() => sessionStore.getGameSessions(game.value!.id))
const gameRoutes = computed(() => routeStore.getGameRoutes(game.value!.id))

// 统计页可能先于概览加载，缺失时补一次；已加载则复用。
watch(
  () => game.value?.id,
  id => {
    if (id && routeStore.routesByGame[id] === undefined) void routeStore.loadGameRoutes(id)
  },
  { immediate: true }
)

const chartTheme = useChartTheme()
const playtimeTooltip = usePlaytimeTooltip()
const { content: tooltipContent } = playtimeTooltip
const hiddenRoutes = shallowRef(new Set<string>())

interface PlaytimeSegment {
  routeId: string | null
  seconds: number
}

const routesById = computed(() => new Map(gameRoutes.value.map(item => [item.id, item])))

const dailySegments = computed(() => {
  const days = new Map<string, PlaytimeSegment[]>()
  const routesPlayed = new Set<string>()
  const orderedParts = sessions.value
    .map(session => {
      const start = Date.parse(session.startedAt ?? '')
      return { session, start: Number.isFinite(start) ? start : Number.MAX_SAFE_INTEGER }
    })
    // 无开始时间的记录排在当天有时间的记录之后，并保留原有相对顺序。
    .sort((a, b) => a.start - b.start)
    .flatMap(({ session }) => splitSessionByLocalDay(session))

  for (const part of orderedParts) {
    let segments = days.get(part.date)
    if (!segments) {
      segments = []
      days.set(part.date, segments)
    }
    if (part.seconds <= 0) continue

    const routeId = part.routeId && routesById.value.has(part.routeId) ? part.routeId : null
    if (routeId) routesPlayed.add(routeId)
    const previous = segments.at(-1)
    // 只合并相邻的同线路记录，保留当天切出线路后再回来的顺序。
    if (previous && previous.routeId === routeId) {
      previous.seconds += part.seconds
    } else {
      segments.push({ routeId, seconds: part.seconds })
    }
  }
  return { days, routesPlayed }
})

const legendRoutes = computed(() => gameRoutes.value.filter(item => dailySegments.value.routesPlayed.has(item.id)))

const chartDays = computed(() =>
  [...dailySegments.value.days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, segments]) => ({
      date,
      segments: segments.filter(segment => !segment.routeId || !hiddenRoutes.value.has(segment.routeId))
    }))
)

function segmentRoute(routeId: string | null) {
  return routeId ? routesById.value.get(routeId) : undefined
}

const chartData = computed<ChartData<'bar'>>(() => {
  const days = chartDays.value
  const segmentCount = days.reduce((count, day) => Math.max(count, day.segments.length), 0)
  // Chart.js 对整张图使用同一堆叠顺序。数据集按柱段位置排列，每天单独决定线路和颜色。
  const datasets = Array.from({ length: segmentCount }, (_, index) => ({
    label: String(index),
    data: days.map(day => day.segments[index] ? day.segments[index].seconds / 60 : null),
    backgroundColor: days.map(day => {
      const item = segmentRoute(day.segments[index]?.routeId ?? null)
      return item ? getRouteColor(item) : chartTheme.value.label
    }),
    stack: 'playtime',
    maxBarThickness: 34
  }))
  return { labels: days.map(day => day.date), datasets }
})

const chartOptions = computed<ChartOptions<'bar'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      display: true,
      position: 'bottom',
      onClick(_event, item) {
        const id = legendRoutes.value[item.index ?? -1]?.id
        if (!id) return
        const routes = new Set(hiddenRoutes.value)
        if (!routes.delete(id)) routes.add(id)
        hiddenRoutes.value = routes
      },
      labels: {
        boxWidth: 10,
        boxHeight: 10,
        color: chartTheme.value.label,
        font: { family: chartTheme.value.fontFamily, size: 10 },
        generateLabels: () => legendRoutes.value.map((item, index) => ({
          index,
          text: item.name,
          fillStyle: getRouteColor(item),
          hidden: hiddenRoutes.value.has(item.id)
        }))
      }
    },
    tooltip: playtimeTooltip.chartOptions(item => {
      const segment = chartDays.value[item.dataIndex].segments[item.datasetIndex]
      const route = segmentRoute(segment.routeId)
      const minutes = Math.floor(segment.seconds / 60)
      const seconds = segment.seconds % 60
      const value = minutes > 0
        ? `${minutes} 分钟${seconds ? ` ${seconds} 秒` : ''}`
        : `${seconds} 秒`
      return { label: route?.name, value, color: route && getRouteColor(route) }
    })
  },
  scales: {
    x: {
      stacked: true,
      grid: { display: false },
      // 横轴只展示月-日，悬停提示仍保留完整日期；
      // category 轴的 tickValue 是索引，需经 getLabelForValue 还原为日期标签
      ticks: {
        color: chartTheme.value.label,
        font: { family: chartTheme.value.fontFamily, size: 10 },
        callback: function (value) {
          return String(this.getLabelForValue(Number(value))).replace(/^\d{4}-/, '')
        }
      },
      border: { display: false }
    },
    y: {
      stacked: true,
      beginAtZero: true,
      grid: { color: chartTheme.value.grid },
      ticks: { color: chartTheme.value.label, font: { family: chartTheme.value.fontFamily, size: 10 } },
      border: { display: false }
    }
  }
}))

const totalPlaytime = computed(() =>
  sessions.value.reduce((sum, s) => sum + s.duration / 60, 0)
)
const playCount = computed(() => sessions.value.length)
const avgSession = computed(() => {
  if (!playCount.value) return 0
  return Math.round(totalPlaytime.value / playCount.value)
})
const avgDaily = computed(() => {
  const days = dailySegments.value.days.size
  if (!days) return 0
  return Math.round(totalPlaytime.value / days)
})

</script>

<style scoped>
.stats {
  padding: 20px;
  border: 1px solid var(--theme-border);
  border-radius: 14px;
  background: var(--theme-surface-glass);
  box-shadow: 0 7px 25px var(--theme-shadow);
}
.stats-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 18px;
}
.stats-header h3 { margin: 0; color: var(--theme-text); font-size: 14px; font-weight: 600; }
.session-btn {
  padding: 6px 10px;
  border: 1px solid var(--theme-accent-border);
  border-radius: 7px;
  background: var(--theme-accent-soft);
  color: var(--theme-accent);
  font-size: 12px;
  cursor: pointer;
}
.session-btn:hover { background: var(--theme-accent-soft); }
.chart-panel { height: 260px; padding: 12px 10px 5px; border: 1px solid var(--theme-divider); border-radius: 11px; background: var(--theme-field); }
.summary { display: grid; grid-template-columns: repeat(4,1fr); gap: 10px; margin-top: 14px; }
.summary > div { padding: 13px; border: 1px solid var(--theme-divider); border-radius: 10px; background: var(--theme-field); }
.summary span { display: block; margin-bottom: 7px; color: var(--theme-text-muted); font-size: 12px; }
.summary strong { color: var(--theme-text); font-size: 20px; font-weight: 600; }
.summary small { margin-left: 4px; color: var(--theme-text-muted); font-size: 11px; }
@media (max-width: 680px) { .summary { grid-template-columns: repeat(2,1fr); } }
</style>
