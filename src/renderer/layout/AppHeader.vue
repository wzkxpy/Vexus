<!-- /src/renderer/layout/AppHeader.vue -->
<template>
  <div class="window-controls">
    <button v-if="runtime.isRunning" aria-label="贴边" :title="pending ? '正在贴边…' : '贴边'"
      :disabled="pending" :aria-busy="pending" @click="enterDock">
      <PanelRightClose :size="15" />
    </button>
    <button aria-label="最小化" @click="minimize"><Minus :size="14" /></button>
    <button aria-label="最大化" @click="maximize"><Square :size="11" /></button>
    <button class="close" aria-label="关闭" @click="close"><X :size="15" /></button>
  </div>
</template>


<script setup lang="ts">
import { Minus, Square, X, PanelRightClose } from '@lucide/vue'
import { onUnmounted, ref } from 'vue'
import { useRuntimeStore } from '../stores/runtime.store'
import { useUIStore } from '../stores/ui.store'

const runtime = useRuntimeStore()
const ui = useUIStore()
const pending = ref(false)
const unavailable = () => ui.showError('小窗暂时不可用', '游戏仍在运行，可稍后重试贴边。')
const dispose = window.windowAPI?.onDockError?.(unavailable)
onUnmounted(() => dispose?.())
async function enterDock() {
  pending.value = true
  try { await window.windowAPI.enterDock() }
  catch { if (runtime.isRunning) unavailable() }
  finally { pending.value = false }
}

const minimize = () => window.windowAPI.minimize()
const maximize = () => window.windowAPI.maximize()
const close = () => window.windowAPI.close()
</script>

<style scoped>

.window-controls {
  position: fixed;
  top: 14px;
  right: 10px;
  z-index: 999;
  display: flex;
  align-items: center;
  gap: 2px;
  /* padding: 6px; */
  margin-right: 10px;
  border-radius: 999px;
  background: var(--theme-surface-glass);
  backdrop-filter: blur(12px);
  border: 1px solid var(--theme-border);
  box-shadow: 0 4px 16px var(--theme-shadow);
  pointer-events: auto;
  /* 页面顶栏可拖动窗口，但窗口按钮必须接收点击。 */
  -webkit-app-region: no-drag;
  user-select: none;
}

button {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--theme-text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background 0.15s,
    transform 0.12s;
}
button:hover {
  background: var(--theme-surface-muted);
}
button.close:hover {
  background: var(--theme-danger-action);
  color: var(--theme-on-action);
}
button:active {
  transform: scale(0.9);
}
button:disabled { opacity: .5; cursor: wait; }
</style>
