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
            @click="activeTab = tab.value"
          >
            {{ tab.label }}
          </button>
        </div>
      </div>

      <p v-if="globalsError" class="status-error" role="alert">{{ globalsError }}</p>

      <!-- 总览 -->
      <template v-if="activeTab === 'overview'">
        <DashboardMetrics :globals="globals" :total-seconds="totalPlaytimeSeconds" />
        <PlaytimeHeatmap v-if="globals" :days="globals.heatmapDays" :playtime-tooltip="playtimeTooltip" />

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

        <DashboardGameList ranked :items="rankedGames" />
      </template>

      <!-- 周 / 月 / 年 -->
      <template v-else>
        <DashboardMetrics v-if="activeTab === 'year'" :year="yearMetrics" />
        <section class="card" :aria-busy="rangePending">
          <div class="card-header">
            <PeriodSelector :range-label="rangeLabel" :is-current-period="isCurrentPeriod" @shift="shiftPeriod" />
          </div>

          <div
            class="chart-panel"
            :class="{ 'month-link-hovered': activeTab === 'year' && yearBarHovered }"
            @pointerleave="yearBarHovered = false"
          >
            <Bar :data="rangeChartData" :options="rangeChartOptions" :plugins="playtimeTooltip.chartPlugins" />
          </div>
          <p v-if="rangeError" class="status-error" role="alert">{{ rangeError }}</p>
          <p v-else-if="rangePending && !rangeData" role="status">统计加载中…</p>
        </section>
        <DashboardGameList v-if="rangeData" :items="rangeGames" :summary="rangeSummaryText" />
      </template>
    </main>
    <PlaytimeTooltip :content="tooltipContent" @dismiss="playtimeTooltip.hide()" />
  </div>
</template>

<script setup lang="ts">
import { onActivated, onDeactivated, ref, watch } from 'vue'
import { Bar, Line } from 'vue-chartjs'
import PlaytimeTooltip from '@/renderer/components/PlaytimeTooltip.vue'
import DashboardMetrics from './DashboardMetrics.vue'
import DashboardGameList from './DashboardGameList.vue'
import PeriodSelector from './PeriodSelector.vue'
import PlaytimeHeatmap from './PlaytimeHeatmap.vue'
import { useDashboardPeriod, type TabValue } from './useDashboardPeriod'
import { useDashboardData } from './useDashboardData'
import { useDashboardStats } from './useDashboardStats'
import { useDashboardCharts } from './useDashboardCharts'

const tabs: { label: string; value: TabValue }[] = [
  { label: '总览', value: 'overview' },
  { label: '年报', value: 'year' },
  { label: '月报', value: 'month' },
  { label: '周报', value: 'week' }
]
const period = useDashboardPeriod()
const { activeTab, rangeLabel, isCurrentPeriod, shiftPeriod } = period
const { globals, rangeData, globalsError, rangeError, rangePending } = useDashboardData(period)
const { rankedGames, totalPlaytimeSeconds, rangeTotalsByDate, rangeGames, yearMetrics, rangeSummaryText } =
  useDashboardStats(period, rangeData)
const {
  playtimeTooltip, yearBarHovered, hourChartData, hourChartOptions, weekdayChartData,
  weekdayChartOptions, rangeChartData, rangeChartOptions
} = useDashboardCharts(period, globals, rangeTotalsByDate)
const { content: tooltipContent } = playtimeTooltip

const contentElement = ref<HTMLElement | null>(null)
let savedScrollTop = 0

function handleContentScroll() {
  if (contentElement.value) savedScrollTop = contentElement.value.scrollTop
}

function restoreContentScroll() {
  if (contentElement.value) contentElement.value.scrollTop = savedScrollTop
}

onActivated(restoreContentScroll)
onDeactivated(() => playtimeTooltip.hide())
watch(activeTab, () => {
  playtimeTooltip.hide()
  yearBarHovered.value = false
  // 页面级切换回到顶部，避免沿用上一视图的滚动位置。
  if (contentElement.value) contentElement.value.scrollTop = 0
})
</script>

<style scoped src="./dashboardCard.css"></style>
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

.status-error {
  margin: 0;
  color: var(--theme-danger);
  font-size: 13px;
}

.overview-charts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}

@media (max-width: 860px) {
  .overview-charts {
    grid-template-columns: 1fr;
  }
}
</style>
