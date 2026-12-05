<template>
  <div class="guide-panel">
    <h3>游戏攻略</h3>
    <p v-if="game?.guide" class="guide-content">{{ game.guide }}</p>
    <div v-else class="empty-guide">
      <span>◇</span>
      <p>暂未记录攻略内容</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useGameStore } from '@/renderer/stores/game.store'

const route = useRoute()
const gameStore = useGameStore()
const game = computed(() => gameStore.getGameById(route.params.id as string))
</script>

<style scoped>
.guide-panel {
  min-height: 210px;
  padding: 20px;
  border: 1px solid var(--theme-border);
  border-radius: 14px;
  background: var(--theme-surface-glass);
  box-shadow: 0 7px 25px var(--theme-shadow);
}
.guide-panel h3 { margin: 0 0 17px; color: var(--theme-text); font-size: 14px; font-weight: 600; }
.guide-content { margin: 0; color: var(--theme-text-secondary); font-size: 14px; line-height: 1.9; white-space: pre-wrap; }
.empty-guide { min-height: 145px; display: grid; place-content: center; justify-items: center; color: var(--theme-text-muted); }
.empty-guide span { margin-bottom: 6px; color: var(--theme-text-muted); font-size: 24px; }
.empty-guide p { margin: 0; font-size: 13px; }
</style>
