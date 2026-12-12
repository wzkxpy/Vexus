<template>
  <dialog ref="dialog" aria-labelledby="recovery-title" @cancel.prevent="close">
    <header>
      <History :size="20" />
      <h2 id="recovery-title">恢复游玩记录</h2>
      <span v-if="items.length > 1">剩余 {{ items.length }} 条</span>
    </header>
    <p v-if="loading">正在查找未完成的记录…</p>
    <template v-else-if="item">
      <h3>{{ item.title }}</h3>
      <p>这次游玩尚未计入统计。可按最后保存的时间恢复，或调整后再保存。</p>
      <div class="details">
        <label>开始时间
          <input v-if="editing" v-model="start" type="datetime-local" step="1" :disabled="busy" />
          <span v-else>{{ localTime(item.startedAt).replace('T', ' ') }}</span>
        </label>
        <label>{{ editing ? '结束时间' : '最后保存' }}
          <input v-if="editing" v-model="end" type="datetime-local" step="1" :disabled="busy" />
          <span v-else>{{ localTime(item.endedAt).replace('T', ' ') }}</span>
        </label>
        <label>线路
          <select v-if="editing" v-model="routeId" :disabled="busy">
            <option :value="null">未绑定</option>
            <option v-for="r in item.routes" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
          <span v-else>{{ item.routes.find(r => r.id === item?.routeId)?.name || '未绑定' }}</span>
        </label>
        <div>游玩时长 <strong>{{ duration }}</strong></div>
      </div>
      <p v-if="item.short && !editing">低于当前的短时游玩阈值，仅在你确认恢复后计入。</p>
    </template>
    <p v-else-if="!error">没有待恢复的游玩记录。</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <footer>
      <button :disabled="busy" autofocus @click="close">{{ item ? '稍后处理' : '关闭' }}</button>
      <template v-if="item && !loading">
        <button class="error" :disabled="busy" @click="resolve(true)">放弃</button>
        <button :disabled="busy" @click="toggleEdit">{{ editing ? '取消编辑' : '编辑' }}</button>
        <button class="primary" :disabled="busy" @click="resolve(false)">{{ busy ? '处理中…' : '恢复记录' }}</button>
      </template>
      <button v-else-if="error" @click="load(true)">重试</button>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { History } from '@lucide/vue'
import type { PendingSession, RecoveryEdit } from '@/shared/types'
import { useUIStore } from '../stores/ui.store'
import { useSessionStore } from '../stores/session.store'
import { useRouteStore } from '../stores/route.store'
import { useGameStore } from '../stores/game.store'

const ui = useUIStore()
const dialog = ref<HTMLDialogElement>()
const items = ref<PendingSession[]>([])
const item = computed(() => items.value[0])
const busy = ref(false)
const loading = ref(false)
const error = ref('')
const editing = ref(false)
const start = ref('')
const end = ref('')
const routeId = ref<string | null>(null)

function localTime(iso: string) {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}

const duration = computed(() => {
  const seconds = editing.value
    ? Math.floor((Date.parse(end.value) - Date.parse(start.value)) / 1000)
    : item.value?.duration ?? 0
  if (!Number.isFinite(seconds) || seconds < 0) return '时间无效'
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':')
})

function toggleEdit() {
  editing.value = !editing.value
  error.value = ''
  start.value = localTime(item.value.startedAt)
  end.value = localTime(item.value.endedAt)
  routeId.value = item.value.routeId
}

function close() {
  if (busy.value) return
  ui.recoveryOpen = false
  dialog.value?.close()
  editing.value = false
  error.value = ''
}

async function load(manual: boolean) {
  if (loading.value || busy.value) return
  loading.value = true
  error.value = ''
  items.value = []
  if (manual) dialog.value?.showModal()
  try {
    items.value = await window.databaseAPI.getPendingSessions()
  } catch {
    error.value = '读取待恢复记录失败，请重试。'
  } finally {
    loading.value = false
    if (!manual && (item.value || error.value || ui.recoveryOpen)) dialog.value?.showModal()
  }
}

async function resolve(discard: boolean) {
  if (busy.value) return
  const point = item.value
  busy.value = true
  error.value = ''
  try {
    if (discard) {
      if (!await ui.confirmDeletion('放弃游玩记录', '将永久删除这条未完成的记录，确定继续吗？')) return
      await window.databaseAPI.discardSession(point.id)
    } else {
      let edit: RecoveryEdit | undefined
      if (editing.value) {
        if (!start.value || !end.value) throw new Error('请填写开始和结束时间。')
        // 只更换线路时保留检查点的毫秒精度。
        edit = {
          startedAt: start.value === localTime(point.startedAt) ? point.startedAt : new Date(start.value).toISOString(),
          endedAt: end.value === localTime(point.endedAt) ? point.endedAt : new Date(end.value).toISOString(),
          routeId: routeId.value
        }
      }
      await window.databaseAPI.recoverSession(point.id, edit)
    }
    items.value.shift()
    editing.value = false
    if (!discard) {
      try {
        await Promise.all([
          useGameStore().refreshGame(point.gameId),
          useSessionStore().refreshGameSessions(point.gameId),
          useRouteStore().refreshGameRoutes(point.gameId)
        ])
      } catch {
        ui.showError('记录已恢复', '界面刷新失败，请重新打开应用查看。')
      }
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '操作失败，请重试。'
  } finally {
    busy.value = false
    if (!items.value.length) close()
  }
}

watch(() => ui.recoveryOpen, open => { if (open) void load(true) })
let unsubscribe: (() => void) | undefined
onMounted(() => {
  unsubscribe = window.databaseAPI.onCheckpointError(message => ui.showError('游玩记录保存异常', message))
  void load(false)
})
onUnmounted(() => unsubscribe?.())
</script>

<style scoped>
dialog {
  box-sizing: border-box;
  width: min(460px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  margin: auto;
  padding: 22px;
  border: 1px solid var(--theme-border);
  border-radius: 16px;
  background: var(--theme-surface);
  color: var(--theme-text);
  box-shadow: 0 14px 44px var(--theme-shadow-strong);
  -webkit-app-region: no-drag;
}
dialog::backdrop { background: var(--theme-scrim); }
header, footer { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
header span { margin-left: auto; font-size: 12px; }
h2 { margin: 0; font-size: 17px; }
h3 { margin: 18px 0 0; font-size: 15px; }
p, h3, span { overflow-wrap: anywhere; }
p { color: var(--theme-text-secondary); line-height: 1.6; font-size: 13px; }
.details { display: grid; gap: 12px; padding: 14px; background: var(--theme-surface-muted); border-radius: 12px; font-size: 13px; }
.details > * { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; gap: 8px; }
.details span, strong { text-align: right; font-variant-numeric: tabular-nums; }
input, select { min-width: 0; color: inherit; background: var(--theme-field); border: 1px solid var(--theme-border); border-radius: 6px; padding: 6px; }
footer { margin-top: 20px; justify-content: flex-end; }
button { color: inherit; background: var(--theme-surface-muted); border: 0; padding: 8px 13px; border-radius: 8px; }
button:disabled { opacity: .6; }
.error { color: var(--theme-danger); }
.primary { background: var(--theme-action); color: var(--theme-on-action); }
</style>
