<!-- /src/renderer/components/CloseButton.vue -->
<template>
  <button class="close-btn" aria-label="关闭" @click="$emit('click')">
    <X :size="16" :stroke-width="2" />
  </button>
</template>

<script setup lang="ts">
import { X } from '@lucide/vue'
</script>

<style scoped>
.close-btn {
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 10px;
  background: var(--theme-surface-muted);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-text-secondary);
}
.close-btn:hover {
  background: var(--theme-surface-muted);
}
</style>
