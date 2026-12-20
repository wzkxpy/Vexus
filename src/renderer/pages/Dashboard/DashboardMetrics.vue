<template>
  <div v-if="year === undefined" class="kpi-row">
    <section class="card kpi-card">
      <div class="kpi-header">
        <span class="kpi-label">今日游玩</span>
        <Clock class="kpi-icon" :size="16" :stroke-width="1.8" />
      </div>
      <span class="kpi-value"><KpiTime :text="globals ? formatSeconds(globals.todaySeconds) : '—'" /></span>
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
      <span class="kpi-value"><KpiTime :text="formatSeconds(totalSeconds ?? 0)" /></span>
    </section>
    <section class="card kpi-card">
      <div class="kpi-header">
        <span class="kpi-label">游戏总数</span>
        <Gamepad2 class="kpi-icon" :size="16" :stroke-width="1.8" />
      </div>
      <span class="kpi-value">{{ gameStore.games.length }}<small>部</small></span>
    </section>
  </div>
  <div v-else class="kpi-row">
    <section class="card kpi-card">
      <span class="kpi-label">总时长</span>
      <div class="kpi-value-line">
        <span class="kpi-value"><KpiTime :text="year?.total ?? '—'" /></span>
        <span v-if="year?.comparison" class="kpi-delta" :class="year.comparison.direction">
          <TrendingUp v-if="year.comparison.direction === 'up'" :size="13" :stroke-width="2" />
          <TrendingDown v-else :size="13" :stroke-width="2" />
          <span><KpiTime :text="year.comparison.text" /></span>
        </span>
      </div>
    </section>
    <section class="card kpi-card">
      <span class="kpi-label">游戏天数</span>
      <span class="kpi-value">{{ year?.playedDays ?? '—' }}<small v-if="year">天</small></span>
    </section>
    <section class="card kpi-card">
      <span class="kpi-label">日均时长</span>
      <span class="kpi-value"><KpiTime :text="year?.average ?? '—'" /></span>
    </section>
    <section class="card kpi-card">
      <span class="kpi-label">游玩游戏数</span>
      <span class="kpi-value">{{ year?.games ?? '—' }}<small v-if="year">部</small></span>
    </section>
  </div>
</template>

<script setup lang="ts">
import { h } from 'vue'
import { Clock, Flame, Gamepad2, Hourglass, TrendingDown, TrendingUp } from '@lucide/vue'
import type { PlaytimeGlobals } from '@/shared/types'
import { useGameStore } from '@/renderer/stores/game.store'
import { useDashboardTime, type YearMetrics } from './useDashboardStats'

defineProps<{
  globals?: PlaytimeGlobals | null
  totalSeconds?: number
  year?: YearMetrics | null
}>()

const gameStore = useGameStore()
const formatSeconds = useDashboardTime()
// 沿用全局时长格式，仅在指标卡中为单位单独排版。
const KpiTime = ({ text }: { text: string }) =>
  text.split(/([hm])/).map(part => part === 'h' || part === 'm' ? h('small', part) : part)
</script>

<style scoped src="./dashboardCard.css"></style>
<style scoped>
.kpi-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.kpi-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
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

@media (max-width: 800px) {
  .kpi-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
