import { shallowRef } from 'vue'
import type { Plugin, TooltipItem, TooltipOptions } from 'chart.js'

export interface PlaytimeTooltipRow {
  label?: string
  value: string
  color?: string
}

export interface PlaytimeTooltipContent {
  x: number
  top: number
  bottom: number
  title: string
  rows: PlaytimeTooltipRow[]
}

export function usePlaytimeTooltip() {
  const content = shallowRef<PlaytimeTooltipContent | null>(null)
  let owner: HTMLElement | null = null

  function show(element: HTMLElement, next: PlaytimeTooltipContent) {
    owner = element
    content.value = next
  }

  function hide(element?: HTMLElement) {
    if (element && owner !== element) return
    owner = null
    content.value = null
  }

  const chartPlugins: Plugin<'bar'>[] = [{
    id: 'playtime-tooltip-lifecycle',
    beforeUpdate: chart => hide(chart.canvas),
    beforeDestroy: chart => hide(chart.canvas)
  }]

  function chartOptions(
    row: (item: TooltipItem<'bar'>) => PlaytimeTooltipRow,
    title: (item: TooltipItem<'bar'>) => string = item => item.label
  ): Partial<TooltipOptions<'bar'>> {
    return {
      enabled: false,
      mode: 'index',
      intersect: false,
      filter: item => (item.parsed.y ?? 0) > 0,
      external({ chart, tooltip }) {
        const items = tooltip.dataPoints
        if (!tooltip.opacity || !items?.length) {
          hide(chart.canvas)
          return
        }
        const bounds = chart.canvas.getBoundingClientRect()
        // Chart.js 提供画布内坐标，浮层使用窗口坐标。
        const y = bounds.top + tooltip.caretY * bounds.height / chart.height
        show(chart.canvas, {
          x: bounds.left + tooltip.caretX * bounds.width / chart.width,
          top: y,
          bottom: y,
          title: title(items[0]),
          rows: items.map(row)
        })
      }
    }
  }

  return { content, show, hide, chartOptions, chartPlugins }
}
