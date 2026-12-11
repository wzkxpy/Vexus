<template>
  <Teleport to="body">
    <Transition name="playtime-tooltip">
      <div v-if="content" ref="panel" class="playtime-tooltip" aria-hidden="true">
        <div class="tooltip-title">{{ content.title }}</div>
        <div v-for="(row, index) in content.rows" :key="index" class="tooltip-row">
          <span v-if="row.label" class="tooltip-label">
            <span v-if="row.color" class="tooltip-dot" :style="{ backgroundColor: row.color }" />
            {{ row.label }}
          </span>
          <strong>{{ row.value }}</strong>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import type { PlaytimeTooltipContent } from '@/renderer/composables/usePlaytimeTooltip'

const props = defineProps<{ content: PlaytimeTooltipContent | null }>()
const emit = defineEmits<{ dismiss: [] }>()
const panel = ref<HTMLElement | null>(null)

watch(() => props.content, content => {
  if (!content || !panel.value) return
  const { offsetWidth: width, offsetHeight: height } = panel.value
  const inset = 8
  const gap = 12
  const above = content.top - height - gap
  // 优先放在锚点上方，贴近窗口边缘时翻转并限制在视口内。
  const top = above >= inset ? above : content.bottom + gap
  const left = Math.min(window.innerWidth - width - inset, content.x - width / 2)
  // 新浮层直接定位，后续悬停才从当前位置平移。
  panel.value.style.left = `${Math.max(inset, left)}px`
  panel.value.style.top = `${Math.max(inset, Math.min(window.innerHeight - height - inset, top))}px`
}, { flush: 'post' })

function dismiss() {
  if (props.content) emit('dismiss')
}

onMounted(() => {
  window.addEventListener('scroll', dismiss, true)
  window.addEventListener('resize', dismiss)
})
onDeactivated(dismiss)
onUnmounted(() => {
  window.removeEventListener('scroll', dismiss, true)
  window.removeEventListener('resize', dismiss)
})
</script>

<style scoped>
.playtime-tooltip {
  position: fixed;
  z-index: 100;
  pointer-events: none;
  width: max-content;
  min-width: min(160px, calc(100vw - 16px));
  max-width: min(300px, calc(100vw - 16px));
  max-height: calc(100vh - 16px);
  overflow: hidden;
  padding: 10px 12px;
  border: 1px solid var(--theme-border);
  border-radius: 10px;
  background: var(--theme-surface);
  color: var(--theme-text);
  box-shadow: 0 5px 18px var(--theme-shadow-strong);
  font-size: 13px;
  line-height: 1.4;
  transition: left 140ms ease-out, top 140ms ease-out, opacity 120ms ease, transform 120ms ease;
}

.playtime-tooltip-enter-from,
.playtime-tooltip-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

@media (prefers-reduced-motion: reduce) {
  .playtime-tooltip { transition: none; }
}

.tooltip-title {
  padding-bottom: 6px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--theme-divider);
  color: var(--theme-text-secondary);
  font-weight: 600;
}

.tooltip-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}

.tooltip-row + .tooltip-row { margin-top: 5px; }
.tooltip-label { color: var(--theme-text-muted); overflow-wrap: anywhere; }
.tooltip-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 4px;
  border-radius: 50%;
}

.tooltip-row strong {
  margin-inline-start: auto;
  color: var(--theme-accent);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  white-space: nowrap;
}
</style>
