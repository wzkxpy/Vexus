<template>
  <!-- 文件选择器取消时也会冒泡 cancel，只处理弹窗自身的关闭请求。 -->
  <dialog ref="dialog" :autofocus="!editing" :class="{ editing, classic: aspectRatio === '4:3' }"
    :closedby="editing ? 'closerequest' : 'any'"
    aria-label="游戏回忆" @cancel.self.prevent="close" @keydown="navigate">
    <header>
      <strong>{{ editing ? current ? '编辑回忆' : '添加回忆' : (index + 1) + ' / ' + store.items.length }}</strong>
      <button class="close" aria-label="关闭" :disabled="busy" @click="close"><X :size="19" /></button>
    </header>
    <div ref="viewer" class="viewer">
      <div class="stage" :class="{ 'show-arrows': arrowsVisible }"
        @pointermove="showArrows" @pointerleave="hideArrows">
        <button v-if="index > 0 && !editing" class="prev" aria-label="上一张" @click="move(-1)"><ChevronLeft /></button>
        <div class="frame" :class="{ picker: editing, filled: editing && src && !broken }" @dragover.prevent @drop.prevent="drop">
          <MemorySlides v-if="!editing && current" :src="current.imagePath"
            :previous="store.items[index - 1]?.imagePath" :next="store.items[index + 1]?.imagePath" />
          <img v-else-if="src && !broken" :src="src" draggable="false" alt="游戏截图" @error="imageError">
          <span v-else-if="src">图片不可用</span>
          <button v-if="editing" ref="picker" class="choose" :autofocus="!current" :disabled="busy" @click="input?.click()">
            <span v-if="src">更换图片</span>
            <template v-else><ImagePlus :size="28" />点击选择、拖入或按 Ctrl + V 粘贴图片<small>PNG · JPEG · WebP</small></template>
          </button>
          <input ref="input" hidden type="file" accept=".png,.jpg,.jpeg,.webp" @change="select">
        </div>
        <button v-if="index < store.items.length - 1 && !editing" class="next" aria-label="下一张" @click="move(1)"><ChevronRight /></button>
      </div>
      <p v-if="!editing && current" class="note">
        <template v-if="displayNote">{{ displayNote }}</template>
        <span v-else class="empty-note" aria-hidden="true">•</span>
      </p>
    </div>
    <form v-if="editing" @submit.prevent="save">
      <fieldset :disabled="busy">
        <div class="fields">
          <label>日期<input v-model="day" type="date" required min="0001-01-01" max="9999-12-31"></label>
          <label>时间<input v-model="clock" type="time" step="1" required></label>
          <label>关联线路
            <select v-model="routeId" :class="{ colored: selectedRoute }"
              :style="selectedRoute ? { '--route-color': getRouteColor(selectedRoute) } : undefined">
              <option :value="null">未指定</option>
              <option v-for="route in routes" :key="route.id" :value="route.id"
                :style="{ '--route-color': getRouteColor(route) }" class="colored">{{ route.name }}</option>
            </select>
          </label>
        </div>
        <label>感想<textarea ref="editor" v-model="note" :autofocus="!!current" rows="4" placeholder="写下此刻的感受…" /></label>
        <p v-if="error" role="alert">{{ error }}</p>
        <footer>
          <button v-if="current" type="button" class="danger" @click="remove">删除</button>
          <button type="button" @click="cancel">取消</button>
          <button class="primary" :disabled="(!current && !file) || (!!file && broken)">{{ busy ? '处理中…' : '保存' }}</button>
        </footer>
      </fieldset>
    </form>
    <template v-else-if="current">
      <footer>
        <span class="caption">
          <time :datetime="new Date(current.capturedAt).toISOString()">{{ timestamp(current.capturedAt) }}</time>
          <MemoryRoute :route="currentRoute" />
        </span>
        <button :disabled="busy" @click="editCurrent"><Pencil :size="15" />编辑</button>
        <button class="danger" :disabled="busy" aria-label="删除回忆" @click="remove"><Trash2 :size="16" /></button>
      </footer>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ImagePlus, Pencil, Trash2, X } from '@lucide/vue'
import { getRouteColor } from '@/shared/routeColors'
import type { Game, Route } from '@/shared/types'
import { useMemoryStore } from '@/renderer/stores/memory.store'
import MemoryRoute from './MemoryRoute.vue'
import MemorySlides from './MemorySlides.vue'
import { useUIStore } from '@/renderer/stores/ui.store'

const props = defineProps<{
  gameId: string
  aspectRatio: Game['aspectRatio']
  routes: Route[]
  initialId?: string
  edit: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const ui = useUIStore()
const store = useMemoryStore()
const dialog = ref<HTMLDialogElement>()
const viewer = ref<HTMLDivElement>()
const input = ref<HTMLInputElement>()
const picker = ref<HTMLButtonElement>()
const editor = ref<HTMLTextAreaElement>()
const arrowsVisible = ref(false)
let arrowTimer: ReturnType<typeof setTimeout> | undefined
const id = ref(props.initialId)
const index = computed(() => store.items.findIndex(item => item.id === id.value))
const current = computed(() => store.items[index.value])
const displayNote = computed(() => current.value?.note.trim())
const currentRoute = computed(() => props.routes.find(route => route.id === current.value?.routeId))
const editing = ref(props.edit)
const busy = ref(false)
const error = ref('')
const note = ref(current.value?.note ?? '')
const routeId = ref(current.value?.routeId ?? null)
const selectedRoute = computed(() => props.routes.find(route => route.id === routeId.value))
let time = current.value?.capturedAt ?? Date.now()
const day = ref(dateOf(time))
const clock = ref(clockOf(time))
const file = ref<File>()
const preview = ref('')
const broken = ref(false)
const src = computed(() => preview.value || current.value?.imagePath)
watch(src, () => { broken.value = false })
function focusMode() {
  const target = editing.value ? (current.value ? editor.value : picker.value) : dialog.value
  target?.focus({ preventScroll: true })
}
watch(editing, () => {
  hideArrows()
  focusMode()
}, { flush: 'post' })
// 编辑时滚动弹窗，查看时仅滚动图片和感想。
watch([id, editing], () => {
  if (dialog.value) dialog.value.scrollTop = 0
  if (viewer.value) viewer.value.scrollTop = 0
}, { flush: 'post' })
onMounted(() => {
  document.addEventListener('paste', pasteImage)
  dialog.value?.showModal()
  focusMode()
})
onBeforeUnmount(() => {
  document.removeEventListener('paste', pasteImage)
  hideArrows()
  clearFile()
  dialog.value?.close()
})

function hideArrows() {
  clearTimeout(arrowTimer)
  arrowsVisible.value = false
}
function showArrows(event: PointerEvent) {
  if (editing.value || event.pointerType === 'touch') return
  clearTimeout(arrowTimer)
  arrowsVisible.value = true
  arrowTimer = setTimeout(hideArrows, 1600)
}

function clockOf(ms: number) {
  return new Date(ms).toTimeString().slice(0, 8)
}

function timestamp(ms: number) {
  return `${dateOf(ms).replace(/-/g, '.')} ${clockOf(ms)}`
}

function resetTimestamp(ms: number) {
  time = ms
  day.value = dateOf(ms)
  clock.value = clockOf(ms)
}

function editedTimestamp() {
  // 原生时间控件在秒为零时可能只返回 HH:mm。未改动的时刻保留毫秒精度。
  const localClock = clock.value.length === 5 ? clock.value + ':00' : clock.value
  const sameClock = localClock === clockOf(time)
  if (day.value === dateOf(time) && sameClock) return time
  const date = new Date(`${day.value}T${localClock}`)
  if (dateOf(date.getTime()) !== day.value || clockOf(date.getTime()) !== localClock) {
    throw new Error('请选择有效的本地日期和时间')
  }
  if (sameClock) date.setMilliseconds(new Date(time).getMilliseconds())
  return date.getTime()
}

function dateOf(ms: number) {
  const d = new Date(ms)
  return [String(d.getFullYear()).padStart(4, '0'), String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')].join('-')
}

function clearFile() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
  file.value = undefined
}

function imageError() {
  broken.value = true
  if (file.value) error.value = '图片无法读取，请重新选择。'
}

function pasteImage(event: ClipboardEvent) {
  if (!editing.value || busy.value || ui.dialogs.length || event.defaultPrevented) return
  const files = event.clipboardData?.files
  // 仅接收用户主动粘贴的图片，保留感想框的普通文本粘贴行为。
  if (!files?.length || !files[0].type.startsWith('image/')) return
  event.preventDefault()
  choose(files)
}

function choose(files: FileList | null) {
  if (!editing.value || busy.value || !files?.length) return
  const selected = files[0]
  const supported = /^image\/(png|jpeg|webp)$/i.test(selected.type) || /\.(png|jpe?g|webp)$/i.test(selected.name)
  if (files.length !== 1 || !supported || selected.size > 64 * 1024 * 1024) {
    error.value = '请选择一张不超过 64 MB 的 PNG、JPEG 或 WebP 图片'
    return
  }
  error.value = ''
  clearFile()
  file.value = selected
  preview.value = URL.createObjectURL(selected)
  // 先填写日期或时间再选图时，保留已经输入的值。
  if (!current.value && day.value === dateOf(time) && clock.value === clockOf(time)) {
    resetTimestamp(selected.lastModified || Date.now())
  }
}
function drop(event: DragEvent) { choose(event.dataTransfer?.files ?? null) }
function select() {
  if (!input.value) return
  choose(input.value.files)
  input.value.value = ''
}
function editCurrent() {
  note.value = current.value.note
  routeId.value = current.value.routeId
  resetTimestamp(current.value.capturedAt)
  editing.value = true
  error.value = ''
}

async function canLeave() {
  if (busy.value) return false
  if (!editing.value || !current.value) return true
  if (!file.value && note.value === current.value.note &&
    day.value === dateOf(time) && clock.value === clockOf(time) &&
    routeId.value === current.value.routeId) return true
  return ui.confirmAction('放弃未保存的修改？', '本次修改还没有保存。', '放弃修改')
}
async function close() { if (await canLeave()) emit('close') }
function cancel() {
  if (!current.value) return emit('close')
  clearFile()
  editing.value = false
  error.value = ''
}
function move(delta: number) {
  if (busy.value || editing.value) return
  const next = store.items[index.value + delta]
  if (next) id.value = next.id
  error.value = ''
}
function navigate(event: KeyboardEvent) {
  if (editing.value || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  event.preventDefault()
  move(event.key === 'ArrowLeft' ? -1 : 1)
}

async function save() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const capturedAt = editedTimestamp()
    const image = file.value ? new Uint8Array(await file.value.arrayBuffer()) : undefined
    const saved = await store.save(props.gameId, id.value, {
      note: note.value, routeId: routeId.value, capturedAt
    }, image)
    if (!id.value) emit('close')
    else {
      id.value = saved.id
      cancel()
    }
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '保存失败，请重试'
  } finally { busy.value = false }
}
async function remove() {
  if (!id.value || busy.value) return
  if (!await ui.confirmDeletion('删除这条回忆？', '图片和感想将一并删除，此操作无法撤销。')) return
  busy.value = true
  try {
    await store.remove(props.gameId, id.value)
    emit('close')
  } catch { error.value = '删除失败，请重试' }
  finally { busy.value = false }
}
</script>

<style scoped>
/* 两种比例保持 468px 的目标画面高度，另留两侧各 22px 内边距和 1px 边框。 */
dialog { --ratio: calc(16 / 9); width: calc(468px * var(--ratio) + 46px);
  max-width: 94vw; max-height: 94vh; padding: 18px 22px; box-sizing: border-box;
  margin: auto; overflow: auto; color: var(--theme-text); font-size: 14px; background: var(--theme-surface);
  border: 1px solid var(--theme-border); border-radius: 18px; box-shadow: 0 16px 54px var(--theme-shadow-strong); -webkit-app-region: no-drag; }
dialog::backdrop { background: var(--theme-scrim); }
dialog[open] { display: flex; flex-direction: column; }
dialog.classic { --ratio: calc(4 / 3); }
dialog.editing { width: min(580px, 94vw); }
dialog:not(.editing) { overflow: hidden; --side: 22px; }
.editing .viewer { display: contents; }
/* 中间区域只为一行感想预留高度，内容再长也不挤走顶栏和底栏。 */
dialog:not(.editing) .viewer {
  --note-space: 36px;
  height: calc(min(468px, (94vw - 2 * var(--side) - 2px) / var(--ratio)) + var(--note-space));
  min-height: 0;
  overflow-y: auto;
  --scrollbar-width: 4px;
  margin-right: -12px;
  padding-right: calc(12px - var(--scrollbar-width));
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}
header, footer, form, [role=alert] { flex: none; }
dialog::-webkit-scrollbar, textarea::-webkit-scrollbar { width: 5px; }
.viewer::-webkit-scrollbar { width: var(--scrollbar-width); }
dialog::-webkit-scrollbar-thumb, .viewer::-webkit-scrollbar-thumb, textarea::-webkit-scrollbar-thumb {
  background: var(--theme-border-strong);
  border-radius: 999px;
}
header, footer, button, .frame { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; margin-bottom: 12px; }
button { border: none; border-radius: 8px; cursor: pointer; padding: 8px 10px; font: inherit; color: inherit; background: transparent; justify-content: center; }
button:hover { background: var(--theme-accent-soft); }
.close {
  flex: none;
  width: 36px;
  height: 36px;
  padding: 0;
  background: var(--theme-surface-muted);
}
.close:hover { background: var(--theme-accent-soft); }
button:disabled { opacity: .55; cursor: default; }
.stage { position: relative; min-height: 0; }
/* 连击切图时避免浏览器把计数和图片一起选中。 */
dialog:not(.editing) :is(header, .stage) { user-select: none; }
dialog:not(.editing) .stage {
  width: 100%; max-width: calc(468px * var(--ratio));
  height: calc(100% - var(--note-space));
}
dialog:not(.editing) .frame { position: absolute; inset: 0; }
.frame { position: relative; width: 100%; height: 100%; justify-content: center;
  background: var(--theme-surface-muted); border-radius: 10px; }
.frame img { display: block; width: 100%; height: 100%; object-fit: contain; }
.editing .stage { height: min(38vh, 300px); min-height: 115px; container-type: size; }
.picker { border: 1px dashed var(--theme-border-strong); }
.picker.filled { width: fit-content; height: fit-content; margin: auto; top: 50%; transform: translateY(-50%);
  border: none; background: transparent; }
.picker.filled img { width: auto; height: auto; max-width: 100cqw; max-height: 100cqh; border-radius: 8px; }
.choose { position: absolute; inset: 0; flex-direction: column; color: var(--theme-text-secondary); }
.filled .choose:hover { background: transparent; }
.choose span { position: absolute; bottom: 10px; right: 10px; font-size: 12px; background: #111a;
  color: white; padding: 7px; border-radius: 8px; white-space: nowrap; }
.filled .choose span { opacity: 0; transition: opacity .18s; }
.filled .choose:is(:hover, :focus-visible) span { opacity: 1; }
.prev, .next { position: absolute; z-index: 1; top: 50%; transform: translateY(-50%);
  width: 36px; height: 36px; border-radius: 50%; padding: 0; background: #1117; color: white;
  opacity: 0; pointer-events: none; transition: opacity .2s, background .2s; }
.prev { left: 10px; }
.next { right: 10px; }
.show-arrows :is(.prev, .next),
.stage:has(> :is(.prev, .next):hover) :is(.prev, .next),
.stage :is(.prev, .next):focus-visible { opacity: 1; pointer-events: auto; }
.stage :is(.prev, .next):hover { background: #111b; }
@media (hover: none) {
  .prev, .next, .filled .choose span { opacity: 1; pointer-events: auto; }
}
.note { margin: 12px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 24px; }
.empty-note { color: var(--theme-text-muted); }
footer { justify-content: flex-end; margin-top: 14px; }
dialog:not(.editing) footer { margin-top: 6px; }
.caption { flex: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px;
  min-height: 40px; line-height: 18px;
  color: var(--theme-text-muted); min-width: 0; font-size: 13px; }
time { font-variant-numeric: tabular-nums; }
footer button { flex: none; }
fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
.fields { display: grid; grid-template-columns: 32% 29% minmax(0, 1fr); gap: 10px; }
.fields :is(input, select) { height: 40px; font-variant-numeric: tabular-nums; }
@media (max-width: 550px) {
  .fields { grid-template-columns: 36% 32% minmax(0, 1fr); gap: 6px; }
  .fields :is(input, select) { padding-inline: 4px; font-size: 13px; }
}
label { margin-top: 14px; display: grid; gap: 7px; min-width: 0; }
input, select, textarea { padding: 9px; width: 100%; min-width: 0; box-sizing: border-box; font: inherit; color: inherit; background: var(--theme-field); border: 1px solid var(--theme-border-strong); border-radius: 8px; }
select::before, option::before {
  content: ''; flex: none; width: 9px; height: 9px; background: var(--route-color, transparent); border-radius: 50%;
}
select:not(.colored)::before, option:not(.colored)::before {
  background: transparent; border: 1px solid var(--theme-text-muted);
}
textarea { field-sizing: content; resize: none; line-height: 1.5; min-height: calc(4lh + 20px);
  max-height: clamp(104px, 94vh - 380px, 200px); overflow-y: auto; }
@media (max-height: 560px) {
  dialog { padding: 10px 16px; }
  dialog:not(.editing) { --side: 16px; }
  header { margin-bottom: 6px; }
  label, footer { margin-top: 8px; }
}
.primary { padding-inline: 20px; color: var(--theme-on-action); background: var(--theme-action); }
.primary:hover { background: var(--theme-action-hover); }
.danger, [role=alert] { color: var(--theme-danger); }
form .danger { margin-right: auto; }
</style>
