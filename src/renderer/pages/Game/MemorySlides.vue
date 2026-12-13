<template>
  <Transition name="memory-fade">
    <img v-if="visible" :key="visible" :src="visible" alt="游戏截图" draggable="false" />
    <span v-else-if="failed">图片不可用</span>
  </Transition>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{ src: string, previous?: string, next?: string }>()
const visible = ref('')
const failed = ref(false)
const frames = new Map<string, HTMLImageElement>()

// 保留当前和前后各一张原图。相邻图片加载失败时不影响当前画面。
watch(() => [props.src, props.previous, props.next], ([src, ...neighbors], _, onCleanup) => {
  for (const url of frames.keys()) {
    if (url !== src && !neighbors.includes(url)) {
      frames.get(url)?.removeAttribute('src')
      frames.delete(url)
    }
  }
  for (const url of [src, ...neighbors]) {
    if (!url || frames.has(url)) continue
    const image = new Image()
    image.fetchPriority = url === src ? 'high' : 'low'
    image.src = url
    frames.set(url, image)
  }
  if (!src) return
  const image = frames.get(src)!
  image.fetchPriority = 'high'
  let active = true
  onCleanup(() => { active = false })
  failed.value = false
  // 新图解码完成才交替淡入淡出，快速连按时忽略已过期的加载结果。
  image.decode().then(() => {
    if (active) visible.value = src
  }).catch(() => {
    if (!active) return
    visible.value = ''
    failed.value = true
    frames.delete(src)
  })
}, { immediate: true })

onBeforeUnmount(() => {
  for (const image of frames.values()) image.removeAttribute('src')
  frames.clear()
})
</script>

<style scoped>
img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.memory-fade-enter-active, .memory-fade-leave-active { transition: opacity 150ms ease; }
.memory-fade-enter-from, .memory-fade-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .memory-fade-enter-active, .memory-fade-leave-active { transition: none; }
}
</style>
