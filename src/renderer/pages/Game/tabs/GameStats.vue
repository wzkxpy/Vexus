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
      <Bar v-if="chartData" :data="chartData" :options="chartOptions" />
    </div>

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
import { computed, watch } from 'vue'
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

const dailyParts = computed(() => sessions.value.flatMap(splitSessionByLocalDay))

const dailyPlaytime = computed(() => {
  const secondsByDate: Record<string, number> = {}
  for (const part of dailyParts.value) {
    secondsByDate[part.date] = (secondsByDate[part.date] || 0) + part.seconds
  }

  const minutesByDate: Record<string, number> = {}
  for (const [date, seconds] of Object.entries(secondsByDate)) {
    minutesByDate[date] = Math.round(seconds / 60)
  }
  return minutesByDate
})

const chartTheme = useChartTheme()

const chartData = computed<ChartData<'bar'>>(() => {
  const routeIds = new Set(gameRoutes.value.map(item => item.id))
  const dates = new Set<string>()
  const secondsByRoute = new Map<string, Map<string, number>>()
  const unassigned = new Map<string, number>()

  const addSeconds = (bucket: Map<string, number>, date: string, value: number) => {
    bucket.set(date, (bucket.get(date) ?? 0) + value)
  }

  for (const part of dailyParts.value) {
    const date = part.date
    dates.add(date)
    if (part.routeId && routeIds.has(part.routeId)) {
      let bucket = secondsByRoute.get(part.routeId)
      if (!bucket) {
        bucket = new Map()
        secondsByRoute.set(part.routeId, bucket)
      }
      addSeconds(bucket, date, part.seconds)
    } else {
      addSeconds(unassigned, date, part.seconds)
    }
  }

  const labels = [...dates].sort()
  const datasets: ChartData<'bar'>['datasets'] = gameRoutes.value
    .filter(item => secondsByRoute.has(item.id))
    .map(item => ({
      label: item.name,
      data: labels.map(date => Math.round((secondsByRoute.get(item.id)?.get(date) ?? 0) / 60)),
      backgroundColor: getRouteColor(item),
      stack: 'playtime',
      maxBarThickness: 34
    }))

  if (unassigned.size > 0) {
    // 未归属时长计入堆叠柱和悬停提示，无标签的数据集不进入图例。
    datasets.push({
      data: labels.map(date => Math.round((unassigned.get(date) ?? 0) / 60)),
      backgroundColor: chartTheme.value.label,
      stack: 'playtime',
      maxBarThickness: 34
    })
  }

  return { labels, datasets }
})

const chartOptions = computed<ChartOptions<'bar'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      display: true,
      position: 'bottom',
      labels: {
        boxWidth: 10,
        boxHeight: 10,
        color: chartTheme.value.label,
        font: { size: 10 },
        filter: (item, data) => item.datasetIndex !== undefined
          && data.datasets[item.datasetIndex]?.label !== undefined
      }
    },
    tooltip: {
      mode: 'index',
      intersect: false,
      filter: item => (item.parsed.y ?? 0) > 0,
      callbacks: {
        label(item) {
          const duration = `${item.parsed.y} 分钟`
          return item.dataset.label ? `${item.dataset.label}: ${duration}` : duration
        }
      }
    }
  },
  scales: {
    x: {
      stacked: true,
      grid: { display: false },
      // 横轴只展示月-日，悬停提示仍保留完整日期；
      // category 轴的 tickValue 是索引，需经 getLabelForValue 还原为日期标签
      ticks: {
        color: chartTheme.value.label,
        font: { size: 10 },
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
      ticks: { color: chartTheme.value.label, font: { size: 10 } },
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
  const days = Object.keys(dailyPlaytime.value).length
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
