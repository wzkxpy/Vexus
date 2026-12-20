<template>
  <section class="card">
    <div class="card-header">
      <h2>{{ ranked ? '时长排行' : '游玩记录' }}</h2>
      <span v-if="summary" class="list-meta">{{ summary }}</span>
    </div>
    <ul v-if="items.length" class="game-rows">
      <li v-for="(item, index) in items" :key="item.game.id" @click="openGame(item.game.id)">
        <span v-if="ranked" class="row-rank">{{ index + 1 }}</span>
        <img v-if="item.game.media.coverPath" class="row-thumb" :src="item.game.media.coverPath" alt="" />
        <span v-else class="row-thumb row-thumb-placeholder"><Gamepad2 :size="16" /></span>
        <span class="row-title">{{ displayTitle(item.game) }}</span>
        <span class="row-time">{{ formatSeconds(item.seconds) }}</span>
      </li>
    </ul>
    <p v-else class="empty-hint">{{ ranked ? '还没有游玩记录' : '该范围还没有游玩记录' }}</p>
  </section>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { Gamepad2 } from '@lucide/vue'
import type { Game } from '@/shared/types'
import { useSettingsStore } from '@/renderer/stores/settings.store'
import { useDashboardTime, type GamePlaytime } from './useDashboardStats'

defineProps<{ items: GamePlaytime[]; ranked?: boolean; summary?: string }>()
const formatSeconds = useDashboardTime()
const router = useRouter()
const settingsStore = useSettingsStore()

function displayTitle(game: Game): string {
  const preferLocalized = (settingsStore.settings?.gameTitle ?? 'Local') === 'Local'
  return (preferLocalized && game.localizedTitle) || game.originalTitle
}

function openGame(id: string) {
  // 标记来源，游戏页返回时回到统计页（由 KeepAlive 保留本页状态与滚动位置）。
  router.push({ path: `/game/${id}`, query: { from: 'dashboard' } })
}
</script>

<style scoped src="./dashboardCard.css"></style>
<style scoped>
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
</style>
