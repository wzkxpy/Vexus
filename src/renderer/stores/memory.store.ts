import { defineStore } from 'pinia'
import { shallowRef, ref } from 'vue'
import type { Memory, MemoryDraft } from '@/shared/types/memory'

export const useMemoryStore = defineStore('memory', () => {
  const items = shallowRef<Memory[]>([])
  const loading = ref(false)
  const error = ref('')
  let currentGame = ''
  let revision = 0

  async function load(gameId: string) {
    const request = ++revision
    if (currentGame !== gameId) items.value = []
    currentGame = gameId
    loading.value = true
    error.value = ''
    try {
      const rows = await window.memoryAPI.list(gameId)
      if (request === revision) items.value = rows
    } catch {
      if (request === revision) error.value = '回忆加载失败，请重试。'
    } finally {
      if (request === revision) loading.value = false
    }
  }

  // 仅在主进程确认后更新列表；与截图刷新并发时重新读取，避免旧结果覆盖新数据。
  function commit(gameId: string, id: string, saved?: Memory) {
    if (currentGame !== gameId) return
    if (loading.value) void load(gameId)
    const rows = items.value.filter(item => item.id !== id)
    if (saved) rows.unshift(saved)
    items.value = rows.sort((a, b) => b.capturedAt - a.capturedAt)
  }

  async function save(gameId: string, id: string | undefined, draft: MemoryDraft, image?: Uint8Array) {
    if (!id && !image) throw new Error('请选择图片')
    const saved = id ? await window.memoryAPI.update(gameId, id, draft, image)
      : await window.memoryAPI.create(gameId, draft, image!)
    commit(gameId, saved.id, saved)
    return saved
  }

  async function remove(gameId: string, id: string) {
    await window.memoryAPI.remove(gameId, id)
    commit(gameId, id)
  }

  return { items, loading, error, load, save, remove }
})
