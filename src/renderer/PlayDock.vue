<template>
  <div class="dock" :class="[side, { expanded, editing: current }]" @pointerenter="enter" @pointerleave="leave">
    <div class="surface" @transitionend.self="onSlideEnd">
      <button class="handle" :disabled="wide" aria-label="展开 Vexus 小窗" v-on="dragEvents"
        @click="clickHandle">
        <span class="dot" /><ChevronLeft :size="12" />
      </button>
      <section v-if="wide && stopState !== 'idle'" class="panel confirm" :inert="!expanded" :aria-busy="stopping">
        <span v-if="stopState === 'failed'" role="alert">停止失败，请重试或在游戏内退出。</span>
        <span v-else>确认要停止游戏吗？</span>
        <div class="line">
          <!-- 确认按钮与入口错开，避免双击直接结束游戏。 -->
          <button class="confirm-stop" :disabled="stopping" @click="confirmStop">
            {{ stopping ? '停止中…' : stopState === 'failed' ? '重试停止' : '确认停止' }}
          </button>
          <button class="cancel" :disabled="stopping" @click="stopState = 'idle'">取消</button>
        </div>
      </section>
      <section v-else-if="wide" class="panel" :inert="!expanded">
        <div class="line">
          <span class="grip" title="拖动调整位置" v-on="dragEvents">
            <GripVertical :size="16" />
          </span>
          <strong>{{ current ? '即时回忆' : snapshot.title }}</strong>
          <button :aria-label="pinned ? '取消固定' : '固定展开'" :aria-pressed="pinned" @click="togglePin">
            <Pin :size="15" :fill="pinned ? 'currentColor' : 'none'" />
          </button>
          <button aria-label="收起到屏幕边缘" :disabled="writing" @click="current ? finishNote(true) : collapse(true)"><ChevronsRight :size="17" /></button>
        </div>
        <template v-if="current">
          <div class="preview">
            <span v-if="broken">图片不可用</span>
            <img v-else :key="current.id" :src="current.imagePath + '?thumb'" alt="截图预览" draggable="false" @error="broken = true" />
          </div>
          <div class="line capture-info">
            <time title="截图时间">
              <Clock :size="14" aria-hidden="true" />{{ formatLocalTime(new Date(current.capturedAt)) }}
            </time>
            <MemoryRoute v-if="current.route" :route="current.route" />
            <span v-else>{{ current.routeId ? '线路不可用' : '未关联线路' }}</span>
          </div>
          <textarea ref="editor" v-model="note" aria-label="感想" placeholder="写下此刻的感受…" @pointerdown.left="focusEditor" @focus="focusEditor"
            @compositionstart="composing = true" @compositionend="composing = false" :readonly="writing" @input="error = ''" />
          <div v-if="inputActive" class="line actions">
            <span v-if="error" role="alert">{{ error }}</span>
            <button class="restore done" :disabled="writing" @click="finishNote(false)">
              <LoaderCircle v-if="writing" class="spin" :size="16" /><template v-else>完成</template>
            </button>
          </div>
        </template>
        <div v-else-if="error" class="line status"><span role="alert">{{ error }}</span><button @click="error = ''">知道了</button></div>
        <div v-else class="line controls">
          <GameTimer :started-at-ms="snapshot.startedAtMs" />
          <button class="capture" aria-label="截图" title="截图" :disabled="capturing" @click="capture">
            <LoaderCircle v-if="capturing" class="spin" :size="16" /><Camera v-else :size="17" />
          </button>
          <button class="stop" :disabled="capturing" aria-label="停止游戏" title="停止游戏" @click="stopState = 'confirm'">
            <Square :size="13" fill="currentColor" />
          </button>
          <button class="restore" @click="act('restore')">打开 Vexus</button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Camera, LoaderCircle, ChevronLeft, ChevronsRight, GripVertical, Pin, Square, Clock } from '@lucide/vue'
import type { DockAction, DockCapture, DockSnapshot } from '@/shared/types/playDock'
import { formatLocalTime } from '@/shared/utils'
import GameTimer from './pages/Game/GameTimer.vue'
import MemoryRoute from './pages/Game/MemoryRoute.vue'

const props = defineProps<{ snapshot: DockSnapshot }>()
const side = ref(props.snapshot.side)
const expanded = ref(false)
// 收起动画结束前保留完整的窗口和内容，防止原生窗口提前裁掉滑动中的卡片。
const wide = ref(false)
let collapseFallback: number | undefined
const pinned = ref(false)
const stopState = ref<'idle' | 'confirm' | 'pending' | 'failed'>('idle')
const stopping = computed(() => stopState.value === 'pending')
let locked = false
let timer: number | undefined
let drag: { id: number, x: number, y: number, moved: boolean } | undefined
let ignoreClick = false
let moveFrame = 0

const api = window.playDock!
const current = ref<DockCapture>()
const capturing = ref(false)
const writing = ref(false)
const broken = ref(false)
const editor = ref<HTMLTextAreaElement>()
const note = ref('')
const edited = computed(() => !!current.value && current.value.note !== note.value)
const error = ref('')
const composing = ref(false)
let pendingCapture: DockCapture | undefined
let hovering = false
let previewUntil = 0
const inputActive = ref(false)

// 只观察输入框本身，避免原生窗口的取整误差反过来触发反复缩放。
watch(editor, (field, _, onCleanup) => {
  if (!field) return
  const observer = new ResizeObserver(() => {
    if (!inputActive.value || field !== editor.value) return
    void api.resizeNote(field.offsetHeight).catch(() => {
      if (field === editor.value) error.value = '无法调整小窗高度'
    })
  })
  observer.observe(field, { box: 'border-box' })
  onCleanup(() => observer.disconnect())
})

// 悬停只取消收起计时器。移出后仍须同时满足最短展示时间和离开缓冲时间。
function schedulePreviewClose() {
  if (!current.value || hovering || inputActive.value || pinned.value || drag) return
  clearTimeout(timer)
  const delay = Math.max(80, Math.ceil(previewUntil - performance.now()))
  timer = window.setTimeout(() => collapse(), delay)
}

async function focusEditor() {
  if (inputActive.value || !current.value || writing.value || !expanded.value) return
  inputActive.value = true
  clearTimeout(timer)
  await act('editor')
  await nextTick()
  if (inputActive.value) editor.value?.focus()
}

async function capture() {
  if (capturing.value) return
  clearTimeout(timer)
  capturing.value = true
  try { await api.capture() }
  catch (reason) {
    error.value = String(reason).includes('请先切回') ? '请先切回游戏画面' : '截图失败，请重试'
  } finally { capturing.value = false }
}

const unsubscribe = api.onCaptured(item => {
  // 输入期间只保留最新到达的截图，避免把未完成的感想写到另一张图。
  pendingCapture = item
  showPending()
})

function showPending() {
  if (!pendingCapture || drag || stopState.value !== 'idle' || writing.value) return
  if (current.value && (inputActive.value || composing.value || edited.value || error.value)) return
  const item = pendingCapture
  pendingCapture = undefined
  void openMemory(item)
}
watch(stopState, showPending)

async function openMemory(item: DockCapture) {
  clearTimeout(timer)
  clearTimeout(collapseFallback)
  locked = false
  expanded.value = wide.value = true
  error.value = ''
  current.value = item
  previewUntil = performance.now() + 3000
  broken.value = false
  note.value = item.note
  schedulePreviewClose()
  await act('preview')
}

async function finishNote(hide: boolean) {
  const item = current.value
  if (!item || writing.value || composing.value) return
  error.value = ''
  writing.value = true
  clearTimeout(timer)
  try {
    if (edited.value) await api.writeNote(item.id, item.note, note.value)
  } catch (reason) {
    error.value = /已更新|不存在/.test(String(reason)) ? '回忆已变更，请复制文字' : '保存失败，请重试'
    writing.value = false
    return
  }

  inputActive.value = false
  current.value = undefined
  note.value = ''
  writing.value = false
  if (!hide && pendingCapture) {
    showPending()
    return
  }
  pendingCapture = undefined
  await act('panel')
  if (hide) collapse(true)
  else if (!document.querySelector('.dock:hover')) leave()
}

onUnmounted(() => {
  unsubscribe()
  clearTimeout(timer)
  clearTimeout(collapseFallback)
  cancelAnimationFrame(moveFrame)
})

async function act(action: DockAction) {
  try { side.value = await window.playDock!.act(action) }
  catch { window.close() } // 主进程会在小窗意外关闭时恢复主窗口。
}

async function confirmStop() {
  if (stopping.value || !expanded.value) return
  clearTimeout(timer)
  stopState.value = 'pending'
  try {
    // 成功后沿用会话结束事件，由主进程回收小窗并恢复主界面。
    await window.playDock!.stopGame()
  } catch {
    stopState.value = 'failed'
  }
}

function expand() {
  clearTimeout(timer)
  if (expanded.value || drag) return
  clearTimeout(collapseFallback)
  expanded.value = true
  if (!wide.value) {
    wide.value = true
    void act('expand')
  }
}

function collapse(manual = false) {
  clearTimeout(timer)
  if (capturing.value || drag || stopping.value || !expanded.value) return
  if (!manual && (hovering || pinned.value || inputActive.value || writing.value || edited.value)) return
  pinned.value = expanded.value = false
  locked = manual
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) finishCollapse()
  else collapseFallback = window.setTimeout(finishCollapse, 300)
}

function onSlideEnd(event: TransitionEvent) {
  if (event.propertyName === 'transform') finishCollapse()
}

function finishCollapse() {
  if (expanded.value || !wide.value) return
  clearTimeout(collapseFallback)
  // 原生窗口缩成把手时不一定收到 pointerleave，不能把旧面板的悬停带到下次预览。
  hovering = false
  wide.value = false
  current.value = undefined
  stopState.value = 'idle'
  void act('collapse')
}

function enter(event: PointerEvent) {
  if (event.pointerType === 'touch') return
  hovering = true
  clearTimeout(timer)
  // 按下时保留把手的拖动与点击，普通悬停直接展开，收起途中也可反向滑出。
  if (!locked && !event.buttons) expand()
}

function leave() {
  hovering = false
  clearTimeout(timer)
  locked = false
  if (!expanded.value) return
  if (current.value) schedulePreviewClose()
  else if (!pinned.value && !drag) timer = window.setTimeout(() => collapse(), 80)
}

function togglePin() {
  clearTimeout(timer)
  pinned.value = !pinned.value
  schedulePreviewClose()
}

function clickHandle() {
  if (!ignoreClick) expand()
}

function finish(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return
  // 仅窄把手需要抑制拖放后的合成点击，面板握柄没有点击行为。
  ignoreClick = drag.moved && !expanded.value
  cancelAnimationFrame(moveFrame)
  moveFrame = 0
  const commit = drag.moved && event.type === 'pointerup'
  drag = undefined
  void act(commit ? 'dragEnd' : 'dragCancel').then(() => {
    showPending()
    schedulePreviewClose()
    if (commit && !document.querySelector('.dock:hover')) leave()
  })
}

// 指针捕获保证拖出窄把手后仍能收到释放事件。主进程自行测量屏幕坐标。
const dragEvents = {
  pointerdown(event: PointerEvent) {
    if (event.button !== 0 || drag) return
    clearTimeout(timer)
    ignoreClick = false
    drag = { id: event.pointerId, x: event.screenX, y: event.screenY, moved: false }
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    void act('dragStart')
  },
  pointermove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return
    if (!drag.moved && Math.hypot(event.screenX - drag.x, event.screenY - drag.y) < 4) return
    drag.moved = true
    // 高频鼠标事件每帧只需一次 IPC，坐标由主进程即时读取。
    if (!moveFrame) moveFrame = requestAnimationFrame(() => {
      moveFrame = 0
      if (drag?.moved) void act('dragMove')
    })
  },
  pointerup: finish,
  pointercancel: finish,
  lostpointercapture: finish
}
</script>

<style scoped>
.dock {
  position: relative; width: 100%; height: 100%; overflow: hidden; user-select: none;
  --slide: 252px;
  --corners: 13px 0 0 13px;
}
.left { --slide: -252px; --corners: 0 13px 13px 0; }
/* 只平移固定大小的内容，原生窗口在两种端点尺寸之间各切换一次。 */
.surface {
  position: absolute; right: 0; top: 50%; width: 264px; height: 88px;
  transform: translate(var(--slide), -50%);
}
.left .surface { right: auto; left: 0; }
.surface::before {
  content: ''; position: absolute; inset: 12px 0; border-radius: var(--corners);
  background: var(--theme-surface);
  box-shadow: inset 0 0 0 1px var(--theme-border);
}
.left .handle svg, .left .line:first-child button:last-child svg { transform: rotate(180deg); }
button {
  display: flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; flex: none; border: 0; padding: 0;
  background: transparent; border-radius: 8px; color: var(--theme-text-muted);
  cursor: pointer; touch-action: none;
}
button:where(:not(.handle)):hover, button[aria-pressed="true"] { background: var(--theme-surface-muted); color: var(--theme-text); }
.handle { position: absolute; left: 0; top: 12px; width: 12px; height: 64px; flex-direction: column; gap: 5px; }
.left .handle { left: auto; right: 0; }
.handle:disabled { pointer-events: none; }
.dot { width: 5px; height: 5px; border-radius: 50%; background: var(--theme-success); flex: none; }
.panel { position: relative; padding: 7px 12px 10px; display: grid; gap: 8px; opacity: 0; }
.line { display: flex; align-items: center; gap: 3px; min-width: 0; }
.line:first-child { margin: 0 -4px; }
.grip {
  display: grid; place-items: center; width: 23px; height: 30px; flex: none;
  color: var(--theme-text-muted); cursor: grab; touch-action: none;
}
.grip:active { cursor: grabbing; }
strong { flex: 1; font-size: 14px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.editing { --slide: 308px; }
.editing.left { --slide: -308px; }
.editing .surface { width: 320px; height: 100vh; }
.editing .panel {
  /* 先让输入框按内容排版，避免旧窗口高度限制测量结果。 */
  height: 100%; grid-template-columns: minmax(0, 1fr); grid-template-rows: 30px 170px 18px max-content;
  grid-auto-rows: 32px; gap: 6px; padding: 8px 12px 12px; font-size: 12px;
  align-content: start;
}
@media (max-height: 347px) {
  .editing .panel { grid-template-rows: 30px minmax(0, 170px) 18px max-content; }
}
.editing .panel:not(:has(.actions)) { padding-bottom: 14px; }
.preview { display: grid; place-items: center; overflow: hidden; border-radius: 8px; background: var(--theme-surface-muted); }
.preview img { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.capture-info { justify-content: space-between; gap: 12px; padding: 0 2px; color: var(--theme-text-muted); }
.capture-info time { display: inline-flex; align-items: center; gap: 5px; flex: none; }
.status button { width: auto; padding: 0 6px; color: var(--accent); font-size: 12px; height: 22px; }
time, .status, .preview { color: var(--theme-text-muted); font-variant-numeric: tabular-nums; }
.status button { margin-left: auto; }
[role=alert] { color: var(--theme-danger); font-size: 12px; }
textarea {
  field-sizing: content; min-height: 54px; max-height: 81px; overflow-y: auto; overflow-wrap: anywhere;
  width: 100%; padding: 6px 10px; resize: none; border-radius: 8px; border: 1px solid transparent;
  background: var(--theme-field); color: var(--theme-text); font: inherit; font-size: 13px; line-height: 20px; user-select: text;
}
textarea::-webkit-scrollbar { width: 4px; }
textarea::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
textarea::-webkit-scrollbar-track { background: transparent; }
textarea::-webkit-scrollbar-thumb { background: var(--theme-border-strong); border-radius: 4px; }
textarea::-webkit-scrollbar-thumb:hover { background: var(--theme-text-muted); }
textarea::placeholder { color: var(--theme-text-muted); }
textarea:focus { outline: 1px solid var(--accent); outline-offset: -1px; }
.actions button { flex: 1; height: 32px; font-size: 13px; }
.actions .done { margin-left: 0; }
.capture { margin-left: auto; color: var(--theme-text); }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.controls .restore { padding-inline: 8px; }
.panel .game-timer {
  height: 32px; min-width: 0; font-size: 16px;
  background: transparent; color: var(--theme-text);
}
.restore {
  width: auto; height: 32px; margin-left: 3px; padding: 0 10px; font-size: 12px;
  background: var(--theme-action); color: var(--theme-on-action);
}
.restore:hover { background: var(--theme-action-hover); color: var(--theme-on-action); }
.stop { width: 32px; height: 32px; color: var(--theme-danger); background: var(--theme-danger-soft); }
.confirm { grid-template-rows: 30px 32px; align-items: center; font-size: 13px; }
.confirm .line { gap: 8px; }
.confirm button { flex: 1; height: 32px; }
.cancel { background: var(--theme-surface-muted); color: var(--theme-text); }
.stop:hover, .confirm-stop { background: var(--theme-danger-action); color: var(--theme-on-action); }
.confirm-stop:hover { background: var(--theme-danger-hover); color: var(--theme-on-action); }
.confirm button:disabled { opacity: .6; cursor: wait; }
/* 等 Chromium 收到扩窗后的视口再开始滑动，避免在 12px 窗口里播放前几帧。 */
@media (min-width: 200px) {
  .expanded .surface { transform: translate(0, -50%); }
  .expanded .surface::before { inset-block: 0; }
  .expanded .handle { opacity: 0; }
  .expanded .panel { opacity: 1; }
}
@media (min-width: 200px) and (prefers-reduced-motion: no-preference) {
  .surface { transition: transform 180ms cubic-bezier(.42, 0, .58, 1); }
  .expanded .surface { transition: transform 220ms cubic-bezier(.2, .7, .25, 1); }
  .surface::before { transition: inset 180ms ease; }
  .handle { transition: opacity 90ms ease 80ms; }
  .expanded .handle { transition-delay: 0ms; }
  .panel { transition: opacity 150ms ease; }
}
</style>
