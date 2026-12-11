<!-- src/renderer/components/GameCard.vue -->
<template>
  <div class="game-card">

    <!-- 封面 -->
    <div class="cover" @click="select">
      <img
        v-if="coverPath && !coverFailed"
        :key="coverPath"
        :src="coverPath"
        :alt="`${title} 封面`"
        class="cover-img"
        @error="coverFailed = true"
      />
      <div v-else class="cover-placeholder" aria-label="暂无封面" role="img">
        <Gamepad2 :size="42" :stroke-width="1.4" aria-hidden="true" />
      </div>
    </div>

    <!-- 标题 -->
    <div class="game-title">
      {{ title }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Gamepad2 } from '@lucide/vue'
import type { Game } from '@/shared/types'
import { useSettingsStore } from '@/renderer/stores/settings.store'
import router from '../router';

const props = defineProps<{
  game: Game
  // 系列卡复用此卡片：显示系列名，点击跳转到代表作品。
  displayTitle?: string
  targetGameId?: string
}>()

const settingsStore = useSettingsStore()
const coverPath = computed(() => props.game.media?.coverPath)
const coverFailed = ref(false)
// 系列代表作品或封面变更后，重新尝试加载图片。
watch([() => props.game.id, coverPath], () => { coverFailed.value = false })
const title = computed(() => {
  if (props.displayTitle) return props.displayTitle
  const preferLocalized = (settingsStore.settings?.gameTitle ?? 'Local') === 'Local'
  return (preferLocalized && props.game.localizedTitle) || props.game.originalTitle
})

function select() {
  router.push(`/game/${props.targetGameId ?? props.game.id}`)
}
</script>


<style scoped>

.game-card {
  border-radius: 12px;
  overflow: hidden;
  user-select: none;
  display: flex;
  flex-direction: column;
}

/* 封面容器 */
.cover {
  width: 100%;
  aspect-ratio: 7 / 10; /* 固定宽高比 */
  background: var(--theme-surface-muted);
  cursor: pointer;
  border-radius: 8px;
  overflow: hidden; /* 防止图片放大溢出 */
  position: relative;
}

/* 图片本体 */
.cover-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  -webkit-user-drag: none; /* 禁止拖动图片 */
  transition: transform 0.3s ease; /* 平滑放大动画 */
}

.cover-placeholder {
  height: 100%;
  display: grid;
  place-items: center;
  color: var(--theme-text-muted);
  background: linear-gradient(145deg, var(--theme-surface-muted), var(--theme-accent-soft));
}

.cover:hover .cover-img {
  transform: scale(1.08); /* 放大但不会溢出 */
  filter: blur(0.9px); /* 轻微模糊 */
}

/* 标题 */
.game-title {
  margin-top: 8px;
  font-size: 12px;
  font-weight: 500;
  text-align: center;
  color: var(--theme-text);
}
</style>
