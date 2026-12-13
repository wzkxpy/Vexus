// src/renderer/stores/ui.store.ts
// UI状态管理，包含当前页面、活动模态框等
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useUIStore = defineStore('ui', () => {
  const recoveryOpen = ref(false)
  const currentPage = ref<'library' | 'game' | 'dashboard' | 'settings'>('library')
  const activeModal = ref<string | null>(null) // [null, 'add-game', 'session', 'media', 'character-sort', 'edit-*', 'titleSplit']

  const dialogs = ref<Array<{
    id: number
    title: string
    message: string
    confirmLabel?: string
    resolve?: (accepted: boolean) => void
  }>>([])
  let nextDialogId = 0

  // 后台操作可能同时失败，逐条确认，保留底层弹窗的编辑状态。
  function showError(title: string, message: string) {
    dialogs.value.push({ id: ++nextDialogId, title, message })
  }

  function confirmDeletion(title: string, message: string): Promise<boolean> {
    return confirmAction(title, message, '删除')
  }

  function confirmAction(title: string, message: string, confirmLabel: string): Promise<boolean> {
    return new Promise(resolve => {
      dialogs.value.push({ id: ++nextDialogId, title, message, confirmLabel, resolve })
    })
  }

  function answerDialog(accepted: boolean) {
    dialogs.value.shift()?.resolve?.(accepted)
  }

  return {
    dialogs,
    showError,
    confirmAction,
    confirmDeletion,
    answerDialog,
    recoveryOpen,
    currentPage,
    activeModal
  }
})
