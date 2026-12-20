import { computed, ref, type Ref } from 'vue'
import type { PlaytimeGlobals } from '@/shared/types'
import { useChartTheme } from '@/renderer/composables/useChartTheme'
import { usePlaytimeTooltip } from '@/renderer/composables/usePlaytimeTooltip'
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
import { formatLocalDate } from '@/shared/utils'
import { parseLocalDate, weekdayIndex } from '@/shared/utils/playtime'
import type { DashboardPeriod } from './useDashboardPeriod'
import { useDashboardTime } from './useDashboardStats'

Chart.register(BarElement, LineElement, PointElement, CategoryScale, LinearScale, Tooltip)
const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function useDashboardCharts(
  period: DashboardPeriod,
  globals: Ref<PlaytimeGlobals | null>,
  rangeTotalsByDate: Ref<Map<string, number>>
) {
  const { activeGranularity, currentPeriod, openMonth } = period
  const formatSeconds = useDashboardTime()
  const chartTheme = useChartTheme()
  const playtimeTooltip = usePlaytimeTooltip()
  const yearBarHovered = ref(false)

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

  // 周报和月报使用分钟，年报和总览分布图使用小时。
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
      if (month !== undefined && Number(rangeChartData.value.datasets[0]?.data[month]) > 0) openMonth(month)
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

  return {
    playtimeTooltip, yearBarHovered, hourChartData, hourChartOptions, weekdayChartData,
    weekdayChartOptions, rangeChartData, rangeChartOptions
  }
}
