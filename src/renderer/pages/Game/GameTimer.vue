<template>
  <span class="game-timer" role="timer" aria-label="本次游玩时长" title="本次游玩时长">{{ elapsed }}</span>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

const props = defineProps<{ startedAtMs: number }>()
const now = ref(Date.now())
const refresh = () => { now.value = Date.now() }
let interval: number

// 与主进程结算共用起点，切换页面或后台定时器被限速时也能还原本次时长。
const elapsed = computed(() => {
  const seconds = Math.max(0, Math.floor((now.value - props.startedAtMs) / 1000))
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
})

onMounted(() => {
  interval = window.setInterval(refresh, 1000)
  document.addEventListener('visibilitychange', refresh)
})
onUnmounted(() => {
  window.clearInterval(interval)
  document.removeEventListener('visibilitychange', refresh)
})
</script>

<style scoped>
.game-timer {
  display: grid;
  place-items: center;
  min-width: 100px;
  height: 42px;
  border-radius: 10px;
  background: var(--theme-accent-soft);
  color: var(--accent);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
