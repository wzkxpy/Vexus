<template>
  <Teleport to="body">
  <div class="overlay" @mousedown.self="close">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="character-sort-title">
      <div class="modal-header">
        <h3 id="character-sort-title">编辑角色</h3>
        <button class="close-btn" aria-label="关闭" :disabled="busy" @click="close">
          <X :size="16" />
        </button>
      </div>

      <div ref="list" class="character-list" :class="{ sorting: draggedIndex !== null }">
        <div
          v-for="(character, index) in draftCharacters"
          :key="characterKey(character)"
          class="character-item"
          :class="{ dragging: draggedIndex === index, movable: !busy && draftCharacters.length > 1 }"
          :style="rowStyle(index)"
          @pointerdown="startDrag(index, $event)"
          @pointermove="trackDrag"
          @pointerup="finishDrag"
          @pointercancel="resetDrag"
          @lostpointercapture="resetDrag"
        >
          <img
            :src="character.avatarPath || character.avatarUrl || defaultCharacterAvatar"
            :alt="character.name"
            class="avatar"
            draggable="false"
            @error="handleAvatarError"
          />
          <div class="character-info">
            <div class="character-name">{{ character.name }}</div>
            <div class="voice-actor">{{ character.voiceActor }}</div>
          </div>
          <button class="delete-btn" title="删除角色" :aria-label="`删除角色${character.name}`" :disabled="busy"
            @pointerdown.stop @click="removeCharacter(index)"><Trash2 :size="14" /></button>
          <GripVertical v-if="draftCharacters.length > 1" class="drag-handle" :size="17" aria-hidden="true" />
        </div>
        <p v-if="!draftCharacters.length" class="empty-list">暂无角色</p>
      </div>

      <p v-if="errorMessage" class="error-message" role="alert">{{ errorMessage }}</p>

      <div class="modal-actions">
        <div v-if="canUpdate" class="update-group">
          <div class="source-switch" role="group" aria-label="更新数据源">
            <button
              v-for="provider in availableSources"
              :key="provider"
              :class="{ active: updateSource === provider }"
              :disabled="busy"
              @click="updateSource = provider"
            >
              {{ provider === 'bangumi' ? 'Bangumi' : 'VNDB' }}
            </button>
          </div>
          <button class="update-btn" :disabled="busy" @click="updateFromProvider">
            {{ updating ? '正在获取…' : '更新' }}
          </button>
        </div>
        <div class="action-buttons">
          <button class="cancel-btn" :disabled="busy" @click="close">取消</button>
          <button class="save-btn" :disabled="busy || !changed" @click="saveCharacters">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { GripVertical, Trash2, X } from '@lucide/vue'
import type { CharacterDraft, ProviderSource } from '@/shared/types'
import { useGameStore } from '@/renderer/stores/game.store'
import defaultCharacterAvatar from '@/renderer/assets/images/akarin.webp'

const props = defineProps<{
  gameId: string
  characters: CharacterDraft[]
}>()
const emit = defineEmits<{ close: [] }>()
const gameStore = useGameStore()
const game = computed(() => gameStore.getGameById(props.gameId))

const initialCharacters = props.characters.map(character => ({ ...character }))
const draftCharacters = ref(initialCharacters.map(character => ({ ...character })))
const list = ref<HTMLElement | null>(null)
const draggedIndex = ref<number | null>(null)
const targetIndex = ref(0)
const updating = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const busy = computed(() => updating.value || saving.value || draggedIndex.value !== null)
const availableSources = computed<ProviderSource[]>(() => {
  const current = game.value
  if (!current) return []
  const sources: ProviderSource[] = []
  if (current.externalIds.bgmId) sources.push('bangumi')
  if (current.externalIds.vndbId) sources.push('vndb')
  return sources
})
const updateSource = ref<ProviderSource>(game.value?.externalIds.bgmId ? 'bangumi' : 'vndb')
const canUpdate = computed(() => availableSources.value.length > 0)

const characterSnapshot = (characters: CharacterDraft[]) =>
  JSON.stringify(characters.map(character => ({
    name: character.name,
    voiceActor: character.voiceActor,
    avatarPath: character.avatarPath ?? null,
    avatarUrl: character.avatarUrl ?? null
  })))
const changed = computed(() =>
  characterSnapshot(draftCharacters.value) !== characterSnapshot(initialCharacters)
)

// 同名角色也要保留各自的 DOM，临时标识不写入存档。
const keys = new WeakMap<CharacterDraft, symbol>()
function characterKey(character: CharacterDraft) {
  if (!keys.has(character)) keys.set(character, Symbol())
  return keys.get(character)!
}

const moveCharacter = (from: number, to: number) => {
  if (from === to || to < 0 || to >= draftCharacters.value.length) return
  const [character] = draftCharacters.value.splice(from, 1)
  draftCharacters.value.splice(to, 0, character)
  errorMessage.value = ''
}

const removeCharacter = (index: number) => {
  draftCharacters.value.splice(index, 1)
  resetDrag()
  errorMessage.value = ''
}

let drag: {
  row: HTMLElement; pointerId: number; from: number; step: number
  startY: number; y: number; scrollTop: number; frame: number; lastTime: number
} | null = null

function startDrag(from: number, event: PointerEvent) {
  const container = list.value
  if (!container || busy.value || drag || !event.isPrimary || event.button !== 0 || draftCharacters.value.length < 2) return
  const row = event.currentTarget as HTMLElement
  const step = container.children[1].getBoundingClientRect().top - container.children[0].getBoundingClientRect().top
  row.setPointerCapture(event.pointerId)
  drag = {
    row, pointerId: event.pointerId, from, step, startY: event.clientY, y: event.clientY,
    scrollTop: container.scrollTop, frame: 0, lastTime: performance.now()
  }
  window.addEventListener('blur', resetDrag)
}

function trackDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointerId) return
  drag.y = event.clientY
  if (draggedIndex.value !== null || Math.abs(drag.y - drag.startY) < 4) return
  draggedIndex.value = drag.from
  targetIndex.value = drag.from
  drag.frame = requestAnimationFrame(scrollWhileDragging)
}

function scrollWhileDragging(time: number) {
  const container = list.value
  if (!drag || !container) return
  const { top, bottom, height } = container.getBoundingClientRect()
  const edge = Math.min(48, height / 3)
  const speed = Math.max(0, drag.y - bottom + edge) - Math.max(0, top + edge - drag.y)
  const elapsed = Math.max(0, Math.min(32, time - drag.lastTime))
  drag.lastTime = time
  if (speed) container.scrollTop += Math.max(-1, Math.min(1, speed / edge)) * elapsed * 0.8
  previewPosition()
  drag.frame = requestAnimationFrame(scrollWhileDragging)
}

// 拖动时只平移行，跨过半行即让位。松手后才修改草稿，取消时无需还原数组。
function previewPosition() {
  if (!drag || !list.value) return
  const { from, step, y, startY, scrollTop, row } = drag
  // 指针越过列表边缘时，拖动的角色仍留在可视区域。
  const container = list.value
  const offset = y - startY + container.scrollTop - scrollTop
  const min = container.scrollTop - from * step
  const max = min + Math.max(0, container.clientHeight - row.offsetHeight)
  const distance = Math.max(min, Math.min(offset, max))
  row.style.transform = `translateY(${distance}px)`
  targetIndex.value = Math.min(draftCharacters.value.length - 1, from + Math.round(distance / step))
}

function rowStyle(index: number) {
  const from = draggedIndex.value
  if (!drag || from === null || index === from) return
  const to = targetIndex.value
  if (index > from && index <= to) return { transform: `translateY(-${drag.step}px)` }
  if (index < from && index >= to) return { transform: `translateY(${drag.step}px)` }
}

function finishDrag(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointerId) return
  if (draggedIndex.value !== null) {
    drag.y = event.clientY
    previewPosition()
    moveCharacter(drag.from, targetIndex.value)
  }
  resetDrag()
}

function resetDrag() {
  if (!drag) return
  cancelAnimationFrame(drag.frame)
  drag.row.style.removeProperty('transform')
  if (drag.row.hasPointerCapture(drag.pointerId)) drag.row.releasePointerCapture(drag.pointerId)
  drag = null
  draggedIndex.value = null
  window.removeEventListener('blur', resetDrag)
}
onBeforeUnmount(resetDrag)

const handleAvatarError = (event: Event) => {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.fallbackApplied) return
  image.dataset.fallbackApplied = 'true'
  image.src = defaultCharacterAvatar
}

function close() {
  if (!busy.value) emit('close')
}

function getErrorMessage(error: unknown) {
  if (!(error instanceof Error)) return '获取失败，请重试。'
  return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

async function updateFromProvider() {
  if (busy.value || !canUpdate.value) return
  updating.value = true
  errorMessage.value = ''
  try {
    const result = await window.providerAPI.fetchGameSection(
      props.gameId,
      'characters',
      updateSource.value
    )
    if (result.section !== 'characters') throw new Error('信息源返回了错误的角色数据')
    draftCharacters.value = result.value.map(character => ({ ...character }))
    resetDrag()
  } catch (error) {
    errorMessage.value = getErrorMessage(error)
  } finally {
    updating.value = false
  }
}

const saveCharacters = async () => {
  if (busy.value || !changed.value) return
  saving.value = true
  errorMessage.value = ''
  try {
    await gameStore.updateCharacters(props.gameId, draftCharacters.value.map(character => ({ ...character })))
    emit('close')
  } catch (error) {
    console.error('Failed to save characters:', error)
    errorMessage.value = '保存失败，原有角色未改变，请重试。'
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--theme-scrim);
}

.modal {
  display: flex;
  flex-direction: column;
  width: min(680px, 100%);
  max-height: min(760px, calc(100vh - 48px));
  padding: 22px;
  border: 1px solid var(--theme-border);
  border-radius: 15px;
  color: var(--theme-text);
  background: var(--theme-surface);
  box-shadow: 0 24px 70px var(--theme-shadow-strong);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.modal-header h3 { margin: 0; font-size: 18px; }

.close-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 7px;
  color: var(--theme-text-muted);
  background: var(--theme-surface-muted);
  cursor: pointer;
}

.character-list {
  overflow-y: auto;
  margin: 20px -4px 0 0;
  padding-right: 8px;
  overflow-anchor: none;
  overscroll-behavior: contain;
}

.character-item {
  display: flex;
  align-items: center;
  min-height: 58px;
  margin-bottom: 8px;
  padding: 8px 10px;
  gap: 11px;
  border: 1px solid var(--theme-border);
  border-radius: 10px;
  background: var(--theme-field);
  user-select: none;
}

.character-item.movable { cursor: grab; touch-action: none; }
.character-item.movable:hover { border-color: var(--theme-border-strong); }
.sorting, .sorting .character-item { cursor: grabbing; }
.sorting .character-item:not(.dragging) { transition: transform 140ms ease; }
.character-item.dragging {
  position: relative;
  z-index: 1;
  border-color: var(--theme-focus);
  background: var(--theme-accent-soft);
  box-shadow: 0 4px 12px var(--theme-shadow-strong);
}

.drag-handle {
  flex: none;
  color: var(--theme-text-muted);
}
.dragging .drag-handle { color: var(--theme-accent); }

@media (prefers-reduced-motion: reduce) {
  .sorting .character-item:not(.dragging) { transition: none; }
}

.avatar {
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  object-fit: cover;
}

.character-info { flex: 1; min-width: 0; }
.character-name { overflow: hidden; font-size: 14px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.voice-actor { overflow: hidden; margin-top: 3px; color: var(--theme-text-muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }

.delete-btn {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 29px;
  height: 29px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  color: var(--theme-text-muted);
  background: transparent;
  cursor: pointer;
}
.delete-btn:enabled:hover { color: var(--theme-danger); background: var(--theme-danger-soft); }

.empty-list { margin: 0; padding: 26px 0; color: var(--theme-text-muted); font-size: 13px; text-align: center; }

.error-message { margin: 10px 0 0; color: var(--theme-danger); font-size: 13px; }
.modal-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; margin-top: 18px; gap: 9px; }
.update-group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.action-buttons { display: flex; gap: 9px; margin-left: auto; }
.modal-actions button { min-width: 82px; padding: 9px 16px; border: 0; border-radius: 8px; font-size: 13px; cursor: pointer; }
.source-switch { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--theme-surface-muted); }
.source-switch button { min-width: 0; padding: 5px 9px; border-radius: 6px; color: var(--theme-text-secondary); background: transparent; font-size: 12px; }
.source-switch button.active { color: var(--theme-accent); background: var(--theme-surface); box-shadow: 0 1px 3px var(--theme-shadow); }
.source-switch button:disabled { opacity: 0.5; cursor: default; }
.update-btn { color: var(--theme-accent); background: var(--theme-accent-soft); }
.cancel-btn { color: var(--theme-text-secondary); background: var(--theme-surface-muted); }
.cancel-btn:enabled:hover, .close-btn:enabled:hover { color: var(--theme-accent); background: var(--theme-accent-soft); }
.save-btn { color: var(--theme-on-action); background: var(--theme-action); }
.save-btn:enabled:hover { background: var(--theme-action-hover); }
.modal-actions button:disabled, .close-btn:disabled { opacity: 0.5; cursor: default; }

@media (max-width: 560px) {
  .overlay { padding: 12px; }
  .modal { max-height: calc(100vh - 24px); padding: 16px; }
}
</style>
