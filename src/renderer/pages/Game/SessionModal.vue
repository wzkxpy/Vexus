<template>
  <Teleport to="body">
    <div class="overlay">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="session-title">
        <header class="header">
          <h2 id="session-title">游玩记录</h2>
          <button class="icon close-btn" aria-label="关闭" :disabled="savingExtra || savingSession" @click="requestClose">
            <X :size="15" />
          </button>
        </header>

        <div ref="sessionList" class="session-list">
          <div v-if="!months.length" class="empty">
            <History :size="32" />
            <strong>暂无游玩记录</strong>
            <span>启动游戏后会自动记录，也可以手动新建或导入。</span>
          </div>
          <section v-for="[month, records] in months" :key="month" class="records">
            <h3 class="month">{{ month.slice(0, 4) }} 年 {{ Number(month.slice(5)) }} 月</h3>
            <template v-for="s in records" :key="s.id">
              <form v-if="editingId === s.id" class="editor" :aria-busy="savingSession" @submit.prevent="save">
                <div class="editor-heading">
                  <strong>{{ draftSession ? '新建记录' : '编辑记录' }}</strong>
                  <div class="mode" role="group" aria-label="记录方式">
                    <button type="button" :aria-pressed="mode === 'time'" :disabled="savingSession" @click="mode = 'time'">起止时间</button>
                    <button type="button" :aria-pressed="mode === 'duration'" :disabled="savingSession" @click="mode = 'duration'">仅时长</button>
                  </div>
                </div>
                <div class="fields" :class="{ 'duration-only': mode === 'duration' }">
                  <label>日期
                    <input type="date" v-model="edit.playDate" required max="2100-12-31" :disabled="savingSession" />
                  </label>
                  <template v-if="mode === 'time'">
                    <label>开始时间
                      <input type="time" step="1" v-model="edit.startTime" required :disabled="savingSession" />
                    </label>
                    <label>结束时间
                      <input type="time" step="1" v-model="edit.endTime" required :disabled="savingSession" />
                    </label>
                  </template>
                  <label v-else>时长（分钟）
                    <input type="number" v-model.number="edit.duration_m" required :disabled="savingSession"
                      @keydown="blockInvalidKeys" @input="fixDuration" min="0" max="1440" />
                  </label>
                  <label>线路
                    <select v-model="edit.routeId" :disabled="savingSession">
                      <option :value="null">未指定</option>
                      <option v-for="item in gameRoutes" :key="item.id" :value="item.id">{{ item.name }}</option>
                    </select>
                  </label>
                </div>
                <div class="editor-actions">
                  <span v-if="mode === 'time' && edit.endTime && edit.startTime && edit.endTime < edit.startTime" class="overnight">结束时间为次日</span>
                  <button type="button" :disabled="savingSession" @click="cancel">取消</button>
                  <button type="submit" class="primary" :disabled="savingSession || savingExtra">{{ savingSession ? '保存中…' : '保存' }}</button>
                </div>
              </form>

              <div v-else class="record">
                <time class="date" :datetime="s.playDate" :aria-label="s.playDate">
                  <strong>{{ s.playDate.slice(-2) }}</strong>
                  {{ weekdayLabel(s.playDate) }}
                </time>
                <div class="details">
                  <div class="period">
                    <template v-if="s.startedAt && s.endedAt">
                      <template v-for="(time, index) in [formatLocalTime(new Date(s.startedAt)), formatLocalTime(new Date(s.endedAt))]" :key="index">
                        <span v-if="index">–</span>
                        <time :datetime="time">{{ time.slice(0, 5) }}<small class="seconds">{{ time.slice(5) }}</small></time>
                      </template>
                      <small v-if="formatLocalDate(new Date(s.startedAt)) !== formatLocalDate(new Date(s.endedAt))">次日</small>
                    </template>
                    <template v-else>仅记录时长</template>
                  </div>
                  <div class="route" :class="{ pending: !s.routeId && s.routeTag }">
                    <GitBranch :size="14" aria-hidden="true" />
                    <span class="route-value" :title="sessionRouteLabel(s)">{{ sessionRouteLabel(s) }}</span>
                  </div>
                </div>
                <span class="duration">
                  <template v-for="(part, index) in durationParts(s.duration)" :key="part.unit">
                    {{ index ? ' ' : '' }}{{ part.value }}<small>{{ part.unit }}</small>
                  </template>
                </span>
                <div class="actions">
                  <button class="icon" title="编辑" :aria-label="`编辑 ${s.playDate} 的记录`"
                    :disabled="recordsBusy" @click="startEdit(s)"><Pencil :size="14" /></button>
                  <button class="icon danger" title="删除" :aria-label="`删除 ${s.playDate} 的记录`"
                    :disabled="recordsBusy" @click="removeSession(s)"><Trash2 :size="14" /></button>
                </div>
              </div>
            </template>
          </section>

          <section v-if="pendingGroups.length" class="pending-tags" :aria-busy="!!bindingTag">
            <strong>待绑定线路</strong>
            <div v-for="group in pendingGroups" :key="group.tag" class="pending-row">
              <span class="pending-tag" :title="group.tag">{{ group.tag }}</span>
              <span>{{ group.count }} 条 · {{ formatDuration(group.duration) }}</span>
              <select :disabled="recordsBusy || !gameRoutes.length"
                :aria-label="`为「${group.tag}」选择线路`" @change="bindTag(group.tag, $event)">
                <option value="" selected disabled>{{ gameRoutes.length ? '选择线路…' : '暂无线路' }}</option>
                <option v-for="item in gameRoutes" :key="item.id" :value="item.id">{{ item.name }}</option>
              </select>
            </div>
            <p v-if="bindingError" role="alert">{{ bindingError }}</p>
          </section>
        </div>

        <footer class="footer-actions">
          <div class="record-actions">
            <button class="primary" :disabled="recordsBusy" @click="createSession">
              <Plus :size="14" />新记录
            </button>
            <button :disabled="recordsBusy" @click="showImportModal = true">
              <Import :size="14" />导入时长
            </button>
            <button :disabled="exporting || !canExport" title="复制游玩记录 JSON 到剪贴板" @click="copyExport">
              <Check v-if="copied" :size="14" /><Copy v-else :size="14" />
              {{ copied ? '已复制' : exporting ? '导出中…' : '复制导出' }}
            </button>
          </div>
          <div class="extra-playtime-editor">
            <label for="extra-playtime">未记录时长</label>
            <input id="extra-playtime" v-model="extraMinutes" type="text" inputmode="numeric"
              :disabled="savingExtra || savingSession" @input="sanitizeExtraMinutes" @keydown="blockExtraInvalidKeys"
              @keydown.enter.prevent="saveExtraPlaytime" @keydown.escape.prevent="cancelExtraPlaytime" />
            <span>分钟</span>
            <template v-if="extraDirty">
              <button class="icon primary" title="保存" aria-label="保存未记录时长" :disabled="savingExtra || savingSession" @click="saveExtraPlaytime">
                <Check :size="14" />
              </button>
              <button class="icon" title="撤销" aria-label="撤销未记录时长修改" :disabled="savingExtra || savingSession" @click="cancelExtraPlaytime">
                <X :size="14" />
              </button>
            </template>
          </div>
          <p v-if="exportError" role="alert">{{ exportError }}</p>
          <p v-if="extraError" role="alert">{{ extraError }}</p>
        </footer>
      </div>
      <SessionImportModal v-if="showImportModal" :game-id="game!.id"
        @close="showImportModal = false" @imported="handleImported" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useSessionStore } from '@/renderer/stores/session.store'
import { useUIStore } from '@/renderer/stores/ui.store'
import { useGameStore } from '@/renderer/stores/game.store'
import { useRouteStore } from '@/renderer/stores/route.store'
import { buildSessionExport } from '@/shared/sessionExport'
import type { Session, SessionSource } from '@/shared/types'
import { useRoute } from 'vue-router'
import { formatLocalDate, formatLocalTime } from '@/shared/utils'
import { Check, Copy, GitBranch, History, Import, Pencil, Plus, Trash2, X } from '@lucide/vue'
import SessionImportModal from './SessionImportModal.vue'

const emit = defineEmits(['close'])

const sessionStore = useSessionStore()
const { confirmDeletion, showError } = useUIStore()
const gameStore = useGameStore()
const routeStore = useRouteStore()
const route = useRoute()
const game = computed(() => {
  const id = route.params.id as string
  return gameStore.getGameById(id)
})
const gameRoutes = computed(() => routeStore.getGameRoutes(game.value!.id))
const routeName = (routeId: string | null) => {
  if (!routeId) return '未指定线路'
  return gameRoutes.value.find(item => item.id === routeId)?.name ?? '未指定线路'
}
const sessionRouteLabel = (session: Session) => {
  if (session.routeId) return routeName(session.routeId)
  return session.routeTag ? `待绑定：${session.routeTag}` : '未指定线路'
}
// 新记录默认归入当前游玩中的线路，与自动记录规则一致。
const defaultRouteId = () =>
  gameRoutes.value.find(item => item.status === 'Playing')?.id ?? null
watch(
  () => game.value?.id,
  id => { if (id) void routeStore.loadGameRoutes(id) },
  { immediate: true }
)
const showImportModal = ref(false)
const savedExtraSeconds = ref(game.value?.record.extraPlaytime ?? 0)
const extraMinutes = ref(formatExtraMinutes(savedExtraSeconds.value))
const savingExtra = ref(false)
const savingSession = ref(false)
const extraError = ref('')

const normalizedExtraSeconds = computed(() => {
  if (extraMinutes.value === '') return 0
  const minutes = Number(extraMinutes.value)
  if (!Number.isFinite(minutes) || minutes < 0) return null
  return Math.round(minutes * 60)
})

const extraDirty = computed(() =>
  extraMinutes.value !== formatExtraMinutes(savedExtraSeconds.value)
)

watch(
  () => game.value?.record.extraPlaytime,
  seconds => {
    if (seconds === undefined || extraDirty.value) return
    savedExtraSeconds.value = seconds
    extraMinutes.value = formatExtraMinutes(seconds)
  }
)

const saveExtraPlaytime = async () => {
  if (!game.value || !extraDirty.value || savingExtra.value) return
  const seconds = normalizedExtraSeconds.value
  if (seconds === null) {
    extraError.value = '请输入不小于 0 的有效数字'
    return
  }

  savingExtra.value = true
  extraError.value = ''
  try {
    await gameStore.updateGame(game.value.id, {
      record: {
        ...game.value.record,
        extraPlaytime: seconds
      }
    })
    savedExtraSeconds.value = seconds
    extraMinutes.value = formatExtraMinutes(seconds)
  } catch (reason) {
    extraError.value = reason instanceof Error ? reason.message : '保存失败，请重试'
  } finally {
    savingExtra.value = false
  }
}

const cancelExtraPlaytime = () => {
  extraMinutes.value = formatExtraMinutes(savedExtraSeconds.value)
  extraError.value = ''
}

const requestClose = () => {
  if (savingExtra.value || savingSession.value) return
  emit('close')
}

const sanitizeExtraMinutes = () => {
  extraMinutes.value = extraMinutes.value.replace(/\D/g, '')
  extraError.value = ''
}

const blockExtraInvalidKeys = (event: KeyboardEvent) => {
  if (event.ctrlKey || event.metaKey) return
  const allowed = [
    'Backspace', 'Delete', 'Tab',
    'ArrowLeft', 'ArrowRight', 'Home', 'End',
    'Enter', 'Escape'
  ]
  if (!/^\d$/.test(event.key) && !allowed.includes(event.key)) {
    event.preventDefault()
  }
}

function formatExtraMinutes(seconds: number) {
  return String(Math.round(seconds / 60))
}

const handleImported = () => {
  showImportModal.value = false
}

/* draft session (未保存) */
const draftSession = ref<Session | null>(null)

const exportSessions = computed(() => sessionStore.getGameSessions(game.value!.id))
// 只在视图层分组，保留导出顺序。每个月的标题在各自的滚动范围内吸顶。
const months = computed(() => {
  const groups = new Map<string, Session[]>()
  const list = draftSession.value ? [...exportSessions.value, draftSession.value] : exportSessions.value
  for (const session of list) {
    const month = session.playDate.slice(0, 7)
    const records = groups.get(month)
    if (records) records.push(session)
    else groups.set(month, [session])
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
})

const canExport = computed(() => exportSessions.value.some(session => session.duration > 0))
const pendingGroups = computed(() => {
  const groups = new Map<string, { tag: string; count: number; duration: number }>()
  for (const session of exportSessions.value) {
    const tag = session.routeTag
    if (session.routeId || !tag) continue
    const group = groups.get(tag)
    if (group) {
      group.count += 1
      group.duration += session.duration
    } else {
      groups.set(tag, { tag, count: 1, duration: session.duration })
    }
  }
  return [...groups.values()]
})
const bindingTag = ref<string | null>(null)
const bindingError = ref('')
const bindTag = async (tag: string, event: Event) => {
  const select = event.target as HTMLSelectElement
  const routeId = select.value
  if (!routeId || bindingTag.value) return
  bindingTag.value = tag
  bindingError.value = ''
  try {
    await sessionStore.assignTagToRoute(game.value!.id, tag, routeId)
  } catch (error) {
    console.error('Failed to bind route tag:', error)
    bindingError.value = '绑定失败，请重试'
    select.value = ''
  } finally {
    bindingTag.value = null
  }
}
const exporting = ref(false)
const copied = ref(false)
const exportError = ref('')
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const copyExport = async () => {
  if (exporting.value || !canExport.value) return
  exporting.value = true
  exportError.value = ''
  copied.value = false
  try {
    // 已绑定记录的标签由当前线路名派生，导出前确保线路列表已加载。
    const gameId = game.value!.id
    if (routeStore.routesByGame[gameId] === undefined) {
      await routeStore.loadGameRoutes(gameId)
    }
    await window.clipboardAPI.writeText(buildSessionExport(exportSessions.value, gameRoutes.value))
    copied.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 1500)
  } catch (error) {
    console.error('Failed to export sessions:', error)
    exportError.value = '复制到剪贴板失败，请重试'
  } finally {
    exporting.value = false
  }
}

onBeforeUnmount(() => {
  if (copiedTimer) clearTimeout(copiedTimer)
})

/* 编辑状态 */
const editingId = ref<string | null>(null)
const originalSession = ref<Session | null>(null)
const recordsBusy = computed(() => !!editingId.value || savingSession.value || !!bindingTag.value || savingExtra.value)
const sessionList = ref<HTMLElement | null>(null)

// 新建和编辑时将展开的表单滚入可视区域。
watch(editingId, id => {
  if (id) sessionList.value?.querySelector('.editor')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

const mode = ref<'time' | 'duration'>('time')

const edit = reactive({
  id: '',
  playDate: '',
  duration_m: 0,
  startTime: '',
  endTime: '',
  routeId: null as string | null,
  routeTag: null as string | null,
  source: 'manual' as SessionSource
})

/* 工具 */
const today = () => formatLocalDate(new Date())
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
function weekdayLabel(playDate: string) {
  const date = new Date(playDate + 'T12:00:00')
  return Number.isFinite(date.getTime()) ? weekday.format(date) : ''
}

const durationParts = (sec: number) => {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const parts: { value: number; unit: 'h' | 'm' | 's' }[] = []
  if (h > 0) parts.push({ value: h, unit: 'h' })
  if (m > 0) parts.push({ value: m, unit: 'm' })
  if (!parts.length) parts.push({ value: sec, unit: 's' })
  return parts
}

const formatDuration = (sec: number) =>
  durationParts(sec).map(({ value, unit }) => `${value}${unit}`).join(' ')

const blockInvalidKeys = (e: KeyboardEvent) => {
  const invalid = ['e', 'E', '+', '-', '.']
  if (invalid.includes(e.key)) {
    e.preventDefault()
  }
}

const fixDuration = () => {
  if (edit.duration_m < 0) { edit.duration_m = 0 }
  else if (edit.duration_m > 1440) { edit.duration_m = 1440 }
}

/* 新建 */
const createSession = () => {
  if (editingId.value) return

  const id = crypto.randomUUID()

  const session: Session = {
    id,
    gameId: game.value!.id,
    playDate: today(),
    duration: 0,
    startedAt: null,
    endedAt: null,
    routeId: defaultRouteId(),
    routeTag: null,
    source: 'manual'
  }
  draftSession.value = session

  editingId.value = id
  originalSession.value = null

  edit.id = id
  edit.playDate = session.playDate
  edit.duration_m = 0
  edit.startTime = ''
  edit.endTime = ''
  edit.routeId = session.routeId
  edit.routeTag = null
  edit.source = 'manual'

  mode.value = 'time'
}

/* 编辑 */
const startEdit = (s: Session) => {
  if (editingId.value) return

  editingId.value = s.id
  originalSession.value = s

  edit.id = s.id
  edit.playDate = s.playDate
  edit.duration_m = Math.round(s.duration / 60)
  edit.startTime = s.startedAt ? formatLocalTime(new Date(s.startedAt)) : ''
  edit.endTime = s.endedAt ? formatLocalTime(new Date(s.endedAt)) : ''
  edit.routeId = s.routeId
  edit.routeTag = s.routeTag
  edit.source = s.source

  mode.value =
    s.startedAt && s.endedAt
      ? 'time'
      : 'duration'
}

/* 取消 */
const cancel = () => {
  draftSession.value = null
  editingId.value = null
  originalSession.value = null
}

/* 保存 */
const save = async () => {
  if (!edit.playDate || savingSession.value) return

  let duration_s = edit.duration_m * 60
  let startedAt: string | null = null
  let endedAt: string | null = null

  if (mode.value === 'time') {
    if (!edit.startTime || !edit.endTime) return

    const original = originalSession.value
    // 时间字段未改动时复用原时间戳，避免仅编辑线路等操作重算会话时间。
    if (
      original &&
      original.startedAt !== null &&
      original.endedAt !== null &&
      edit.playDate === original.playDate &&
      edit.startTime === formatLocalTime(new Date(original.startedAt)) &&
      edit.endTime === formatLocalTime(new Date(original.endedAt))
    ) {
      startedAt = original.startedAt
      endedAt = original.endedAt
      duration_s = original.duration
    } else {
      const start = new Date(`${edit.playDate}T${edit.startTime}`)
      const end = new Date(`${edit.playDate}T${edit.endTime}`)
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return
      if (end.getTime() < start.getTime()) {
        end.setDate(end.getDate() + 1)
      }

      startedAt = start.toISOString()
      endedAt = end.toISOString()
      duration_s = Math.round((end.getTime() - start.getTime()) / 1000)
    }
  }

  const session: Session = {
    id: edit.id,
    gameId: game.value!.id,
    playDate: edit.playDate,
    duration: duration_s,
    startedAt,
    endedAt,
    routeId: edit.routeId,
    routeTag: edit.routeId ? null : edit.routeTag,
    source: edit.source
  }

  savingSession.value = true
  try {
    const result = draftSession.value
      ? await sessionStore.addSession(session)
      : await sessionStore.updateSession(session)
    if (!result.success) {
      showError('无法保存游玩记录', result.message)
      return
    }
    cancel()
    await gameStore.refreshGame(session.gameId)
  } catch (error) {
    const message = error instanceof Error
      ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
      : '请稍后重试。'
    showError('处理游玩记录时出错', message)
  } finally {
    savingSession.value = false
  }
}

/* 删除 */
const removeSession = async (s: Session) => {
  const ok = await confirmDeletion('删除游玩记录', `确定删除 ${s.playDate} 的这条游玩记录（${formatDuration(s.duration)}）吗？`)
  if (!ok) return
  savingSession.value = true
  try {
    await sessionStore.deleteSession(s.id, s.gameId)
    await gameStore.refreshGame(s.gameId)  // 数据库触发器已重算总时长，同步刷新前端缓存
  } catch (error) {
    showError('处理游玩记录时出错', error instanceof Error ? error.message : '请稍后重试。')
  } finally {
    savingSession.value = false
  }
}
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  background: var(--theme-scrim);
  backdrop-filter: blur(4px);
}

.modal {
  --inset: 28px;
  display: flex;
  flex-direction: column;
  width: min(840px, calc(100vw - 48px));
  max-height: min(780px, calc(100vh - 96px));
  overflow: hidden;
  border: 1px solid var(--theme-border);
  border-radius: 16px;
  background: var(--theme-surface);
  box-shadow: 0 24px 70px var(--theme-shadow-strong);
  color: var(--theme-text);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.header, .actions, .editor-heading, .editor-actions,
.footer-actions, .record-actions, .extra-playtime-editor {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header, .footer-actions {
  flex: none;
  padding: 12px var(--inset);
}
h2 { margin: 0 auto 0 0; font-size: 18px; }
.empty, .extra-playtime-editor { color: var(--theme-text-muted); }
.extra-playtime-editor { font-size: 13px; gap: 6px; }

button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 15px;
  height: 38px;
  border: 0;
  border-radius: 8px;
  background: var(--theme-surface-muted);
  color: var(--theme-text-secondary);
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
button:enabled:hover { background: var(--theme-accent-soft); color: var(--theme-accent); }
button:disabled { opacity: .45; cursor: default; }
button:focus-visible { outline: 2px solid var(--theme-focus); outline-offset: 2px; }
.icon { width: 30px; height: 30px; padding: 0; background: transparent; color: var(--theme-text-muted); }
.close-btn {
  background: var(--theme-surface-muted);
  color: var(--theme-text-secondary);
}
.primary { background: var(--theme-action); color: var(--theme-on-action); }
.primary:enabled:hover { background: var(--theme-action-hover); color: var(--theme-on-action); }
.danger:enabled:hover { background: var(--theme-danger-soft); color: var(--theme-danger); }

.session-list {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding: 46px 0 12px;
  border-block: 1px solid var(--theme-divider);
  background: var(--theme-page);
}
.session-list::-webkit-scrollbar { width: 4px; }
.session-list::-webkit-scrollbar-button { display: none; height: 0; }
.session-list::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: var(--theme-border-strong);
}
.records { padding: 0 var(--inset); }
.records:last-child { padding-bottom: 16px; }
.month {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0;
  padding: 12px 0 10px;
  background: var(--theme-page);
  color: var(--theme-text-secondary);
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
}
.record, .editor {
  background: var(--theme-surface);
  border: 1px solid var(--theme-divider);
  border-radius: 13px;
  box-shadow: 0 2px 5px var(--theme-shadow);
}
.record + .record, .record + .editor, .editor + .record { margin-top: 6px; }
.record {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 16px;
  padding: 11px 18px;
}
.record:hover, .record:focus-within { border-color: var(--theme-accent-border); }
.date {
  display: grid;
  place-content: center;
  text-align: center;
  gap: 2px;
  height: 48px;
  border-radius: 10px;
  background: var(--theme-accent-soft);
  color: var(--theme-accent);
  font-size: 12px;
  line-height: 1.2;
}
.date strong { font-size: 19px; font-weight: 650; }
.period, .duration { font-size: 16px; font-weight: 600; }
.period { line-height: 1.35; }
.period span { margin-inline: 7px; color: var(--theme-text-muted); font-weight: 400; }
.period time { white-space: nowrap; }
.seconds { font-size: 11px; font-weight: 400; color: var(--theme-text-muted); }
.period > small { margin-left: 5px; font-size: 13px; color: var(--theme-accent); }
.route {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-size: 13px;
  color: var(--theme-text-muted);
}
.route svg { flex: none; }
.duration { color: var(--theme-accent); white-space: nowrap; }
.duration small { font-size: 12px; font-weight: 400; }
.actions { padding-left: 16px; border-left: 1px solid var(--theme-divider); gap: 4px; }
.actions .icon { border-radius: 6px; }
.route-value, .pending-tag { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pending, .overnight { color: var(--theme-warning); }
.empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 46px 20px;
  text-align: center;
  line-height: 1.6;
}
.empty strong { color: var(--theme-text); font-size: 15px; }

.editor {
  padding: 20px var(--inset);
  border-color: var(--theme-accent-border);
}
.editor-heading { justify-content: space-between; }
.mode { display: flex; padding: 3px; background: var(--theme-surface-muted); border-radius: 8px; }
.mode button { height: 30px; padding: 0 10px; font-size: 14px; border-radius: 6px; }
.mode [aria-pressed="true"] {
  background: var(--theme-surface);
  box-shadow: 0 1px 4px var(--theme-shadow);
  color: var(--theme-accent);
  font-weight: 600;
}
.fields {
  display: grid;
  grid-template-columns: 1.1fr 1fr 1fr 1.25fr;
  gap: 12px;
  margin: 20px 0;
}
.fields.duration-only { grid-template-columns: 1fr 1fr 1.5fr; }
.fields label { display: grid; gap: 6px; min-width: 0; color: var(--theme-text-secondary); font-size: 14px; }
input, select {
  width: 100%;
  min-width: 0;
  height: 38px;
  padding: 0 8px;
  border: 1px solid var(--theme-border-strong);
  border-radius: 7px;
  background: var(--theme-surface);
  color: var(--theme-text);
  font-size: 15px;
}
input:focus, select:focus-visible {
  outline: none;
  border-color: var(--theme-focus);
  box-shadow: 0 0 0 3px var(--theme-focus-ring);
}
.editor-actions { justify-content: flex-end; flex-wrap: wrap; }
.editor-actions button { min-width: 80px; height: 36px; }
.overnight { margin-right: auto; font-size: 14px; }

.pending-tags {
  margin: 12px var(--inset);
  padding: 12px;
  border: 1px solid var(--theme-warning-border);
  border-radius: 10px;
  color: var(--theme-warning);
  background: var(--theme-warning-soft);
}
.pending-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(120px, 36%);
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}
.pending-row span:nth-child(2) { font-size: 14px; color: var(--theme-text-muted); }
.footer-actions { flex-wrap: wrap; justify-content: space-between; }
.record-actions { flex-wrap: wrap; }
.record-actions button { height: 32px; padding: 0 12px; gap: 5px; font-size: 13px; }
/* 补偿中文按钮文字与图标的视觉中心偏差。 */
.record-actions button svg { transform: translateY(1.5px); }
.extra-playtime-editor input { width: 80px; height: 32px; font-size: 13px; text-align: right; }
[role="alert"] { flex-basis: 100%; margin: 6px 0 0; color: var(--theme-danger); font-size: 14px; }

@media (max-width: 800px) {
  .modal { --inset: 18px; width: calc(100vw - 32px); }
  .record { gap: 14px; padding-inline: 14px; }
  .fields, .fields.duration-only { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .duration-only label:last-child { grid-column: 1 / -1; }
}
@media (max-width: 740px) {
  .extra-playtime-editor { flex-basis: 100%; flex-wrap: wrap; }
}
@media (max-width: 640px) {
  .record { grid-template-columns: 48px minmax(0, 1fr) auto; gap: 8px 10px; }
  .details { grid-column: 2 / -1; }
  .duration { grid-column: 2; }
  .actions { padding: 0; border: 0; }
  .pending-row { grid-template-columns: minmax(0, 1fr) auto; }
  .pending-row select { grid-column: 1 / -1; }
}
@media (max-width: 460px) {
  .fields, .fields.duration-only { grid-template-columns: minmax(0, 1fr); }
}
</style>
