<template>
  <section v-if="days.length" class="card">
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
              v-for="day in days"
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
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { PlaytimeHeatmapDay } from '@/shared/types'
import type { usePlaytimeTooltip } from '@/renderer/composables/usePlaytimeTooltip'
import { useDashboardTime } from './useDashboardStats'

const { days, playtimeTooltip } = defineProps<{
  days: PlaytimeHeatmapDay[]
  playtimeTooltip: ReturnType<typeof usePlaytimeTooltip>
}>()
const formatSeconds = useDashboardTime()

// 热力图：globals 的日期序列从周一开始，按列填充即为自然周。
// 约 53 列，由实际天数决定。
const heatmapColumns = computed(() => Math.ceil(days.length / 7))

const heatmapMonths = computed(() => {
  const months: { column: number; label: string }[] = []
  let lastColumn = -3
  days.forEach((day, index) => {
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
</script>

<style scoped src="./dashboardCard.css"></style>
<style scoped>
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
</style>
