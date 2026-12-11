<template>
  <dialog ref="dialog" class="error-dialog" role="alertdialog" aria-modal="true"
    aria-labelledby="error-title" aria-describedby="error-message"
    @cancel.prevent="emit('answer', false)" @keydown.esc.stop>
    <header>
      <span class="error-icon"><CircleAlert :size="19" aria-hidden="true" /></span>
      <h2 id="error-title">{{ title }}</h2>
    </header>
    <p id="error-message">{{ message }}</p>
    <footer>
      <button v-if="confirmLabel" type="button" class="cancel" autofocus @click="emit('answer', false)">取消</button>
      <button type="button" :autofocus="!confirmLabel" @click="emit('answer', true)">{{ confirmLabel || '确定' }}</button>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { CircleAlert } from '@lucide/vue'

defineProps<{ title: string; message: string; confirmLabel?: string }>()
const emit = defineEmits<{ answer: [accepted: boolean] }>()
const dialog = ref<HTMLDialogElement | null>(null)

// 顶层模态隔离后台点击和键盘焦点，关闭时由浏览器恢复焦点。
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<style scoped>
.error-dialog {
  box-sizing: border-box;
  width: min(440px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  margin: auto;
  padding: 22px;
  overflow: auto;
  border: 1px solid var(--theme-border);
  border-radius: 16px;
  background: var(--theme-surface);
  color: var(--theme-text);
  box-shadow: 0 14px 44px var(--theme-shadow-strong);
  -webkit-app-region: no-drag;
}
.error-dialog::backdrop { background: var(--theme-scrim); }
header { display: flex; align-items: center; gap: 10px; }
.error-icon {
  display: grid;
  place-items: center;
  flex: 0 0 32px;
  height: 32px;
  border-radius: 10px;
  background: var(--theme-danger-soft);
  color: var(--theme-danger);
}
h2 { margin: 0; font-size: 17px; }
p { margin: 14px 0 20px; line-height: 1.6; color: var(--theme-text-secondary); white-space: pre-line; overflow-wrap: anywhere; }
footer { display: flex; justify-content: flex-end; gap: 8px; }
button {
  padding: 7px 20px;
  font: inherit;
  border: 0;
  border-radius: 8px;
  background: var(--theme-action);
  color: var(--theme-on-action);
  cursor: pointer;
}
button:focus-visible { outline: 2px solid var(--theme-focus); outline-offset: 3px; }
.cancel { background: var(--theme-surface-muted); color: var(--theme-text); }
</style>
