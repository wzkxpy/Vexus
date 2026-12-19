import { computed, ref, watch } from 'vue'

// 一次拖动或连续编辑同一个输入框只占一个撤销步骤。
export function useRouteHistory<T>(read: () => T, dragging: () => boolean, onChange: () => void) {
  const current = ref(0)
  const snapshots = ref([JSON.stringify(read())])
  let lastField: Element | null = null
  watch(() => dragging() ? null : JSON.stringify(read()), value => {
    if (!value || value === snapshots.value[current.value]) return
    const field = document.activeElement?.matches('textarea, input:not([type]), input[type=color]')
      ? document.activeElement : null
    if (field && lastField === field && current.value > 0) {
      snapshots.value[current.value] = value
    } else {
      snapshots.value.splice(current.value + 1, Infinity, value)
      if (snapshots.value.length > 51) snapshots.value.shift()
      current.value = snapshots.value.length - 1
    }
    lastField = field
    onChange()
  })
  const canUndo = computed(() => current.value > 0)
  const canRedo = computed(() => current.value < snapshots.value.length - 1)
  function step(direction: -1 | 1): T {
    lastField = null
    current.value += direction
    onChange()
    return JSON.parse(snapshots.value[current.value])
  }
  function endInputGroup() {
    lastField = null
  }
  return { canUndo, canRedo, step, endInputGroup }
}
