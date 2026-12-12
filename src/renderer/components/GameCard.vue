<template>
  <div class="game-card">
    <div class="cover">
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

    <button class="details" type="button" @click="router.push(`/game/${game.id}`)">
      <span class="game-title">{{ title }}</span>
    </button>
    <button
      v-if="game.exePath && !runningId && !launchingId"
      class="quick-launch" type="button"
      :aria-label="launchLabel"
      @click="$emit('launch', game)"
    >
      <Play :size="16" fill="currentColor" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Gamepad2, Play } from '@lucide/vue'
import type { Game } from '@/shared/types'
import { useSettingsStore } from '@/renderer/stores/settings.store'
import router from '../router'

const props = defineProps<{
  game: Game
  runningId?: string | null
  launchingId?: string | null
}>()
defineEmits<{ launch: [game: Game] }>()

const settingsStore = useSettingsStore()
const coverPath = computed(() => props.game.media?.coverPath)
const coverFailed = ref(false)
watch([() => props.game.id, coverPath], () => { coverFailed.value = false })

const title = computed(() => {
  const preferLocalized = (settingsStore.settings?.gameTitle ?? 'Local') === 'Local'
  return (preferLocalized && props.game.localizedTitle) || props.game.originalTitle
})
const launchLabel = computed(() => `启动「${title.value}」`)
</script>

<style scoped>
.game-card {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  align-self: start;
  user-select: none;
  transition: transform 180ms ease;
}

.cover {
  grid-area: 1 / 1;
  width: 100%;
  position: relative;
  aspect-ratio: 7 / 10;
  background: var(--theme-surface-muted);
  border-radius: 10px;
  overflow: hidden;
  transition: box-shadow 180ms ease;
}

.cover-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  -webkit-user-drag: none;
  transition: transform 240ms ease;
}

.cover-placeholder {
  height: 100%;
  display: grid;
  place-items: center;
  color: var(--theme-text-muted);
  background: linear-gradient(145deg, var(--theme-surface-muted), var(--theme-accent-soft));
}

button {
  border: 0;
  padding: 0;
  cursor: pointer;
}

.details {
  grid-area: 2 / 1;
  display: block;
  width: 100%;
  padding-top: 8px;
  background: transparent;
  color: var(--theme-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
}

/* 扩展标题按钮的点击区域，快捷启动保留为独立的键盘焦点。 */
.details::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 10px;
}

.game-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.quick-launch {
  grid-area: 1 / 1;
  place-self: end;
  margin: 10px;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: var(--theme-on-action);
  background: var(--theme-action);
  box-shadow: 0 2px 10px var(--theme-shadow-strong);
  opacity: 0;
  pointer-events: none;
  transition: opacity 160ms ease, background 160ms ease;
}

.game-card:is(:hover, :focus-within) { transform: translateY(-3px); }
.game-card:is(:hover, :focus-within) .cover { box-shadow: 0 6px 14px var(--theme-shadow-strong); }
.game-card:is(:hover, :focus-within) .cover-img { transform: scale(1.03); }
.game-card:is(:hover, :focus-within) .quick-launch {
  opacity: 1;
  pointer-events: auto;
}
.quick-launch:hover { background: var(--theme-action-hover); }
.details:focus-visible { outline: none; }
.details:focus-visible::after, .quick-launch:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  .game-card, .cover, .cover-img, .quick-launch { transition: none; }
  .game-card:is(:hover, :focus-within), .game-card:is(:hover, :focus-within) .cover-img { transform: none; }
}
</style>
