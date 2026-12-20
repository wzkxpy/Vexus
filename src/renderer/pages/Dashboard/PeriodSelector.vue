<template>
  <div class="range-nav">
    <button class="range-arrow" aria-label="上一个周期" @click="emit('shift', -1)">
      <ChevronLeft :size="17" />
    </button>
    <span class="range-label">{{ rangeLabel }}</span>
    <button
      class="range-arrow"
      :disabled="isCurrentPeriod"
      :aria-label="isCurrentPeriod ? '已是当前周期' : '下一个周期'"
      @click="emit('shift', 1)"
    >
      <ChevronRight :size="17" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'

defineProps<{ rangeLabel: string; isCurrentPeriod: boolean }>()
const emit = defineEmits<{ shift: [delta: -1 | 1] }>()
</script>

<style scoped>
.range-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.range-arrow {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--theme-text-secondary);
  cursor: pointer;
}
.range-arrow:hover:not(:disabled) {
  background: var(--theme-surface-muted);
}
.range-arrow:disabled {
  color: var(--theme-text-muted);
  cursor: default;
}
.range-arrow:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 2px;
}
.range-label {
  min-width: 100px;
  text-align: center;
  color: var(--theme-text);
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

</style>
