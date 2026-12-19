<!-- src/renderer/pages/Game/EditModal.vue -->
<template>
  <Teleport to="body">
  <div class="overlay" @click.self="close">
    <div class="modal">
      <header class="modal-header">
        <h3>{{ title }}</h3>
        <CloseButton @click="close" />
      </header>

      <div class="modal-body">
        <template v-if="type === 'exePath'">
          <div class="field">
            <div class="path-picker">
              <input v-model="form.exePath" placeholder="请输入游戏可执行文件路径" />
              <button
                type="button"
                class="path-picker-btn"
                aria-label="选择可执行文件"
                title="选择可执行文件"
                @click="pickExecutable"
              >
                <FolderOpen :size="16" />
              </button>
            </div>
            <input
              ref="exeInputRef"
              type="file"
              accept=".exe"
              hidden
              @change="onSelectExecutable"
            />
          </div>
        </template>

        <template v-else-if="type === 'description'">
          <label class="field">
            <textarea
              v-model="form.description"
              class="large"
              placeholder="请输入游戏简介"
            />
          </label>
        </template>

        <template v-else-if="type === 'externalScore'">
          <div class="score-fields">
            <label class="score-field">
              <span class="field-label">批评空间</span>
              <input v-model="form.externalScore!.erogame" placeholder="0 – 100" />
            </label>
            <label class="score-field">
              <span class="field-label">Bangumi</span>
              <input v-model="form.externalScore!.bgm" placeholder="0 – 10" />
            </label>
            <label class="score-field">
              <span class="field-label">VNDB</span>
              <input v-model="form.externalScore!.vndb" placeholder="0 – 10" />
            </label>
          </div>
        </template>

        <template v-else-if="type === 'personalScore'">
          <label class="field">
            <input
              v-model="form.personalScore"
              type="number"
              inputmode="decimal"
              min="1"
              max="10"
              step="any"
              placeholder="1 – 10，支持小数"
            />
          </label>
        </template>

        <template v-else-if="type === 'basicInfo'">
          <div class="field-grid">
            <label class="field full">
              <span class="field-label">原名</span>
              <input v-model="form.originalTitle" placeholder="请输入游戏原名" />
            </label>
            <label class="field full">
              <span class="field-label">中文名</span>
              <input v-model="form.localizedTitle" placeholder="留空表示未设置" />
            </label>
            <label class="field full">
              <span class="field-label">系列</span>
              <input v-model="form.series" placeholder="留空表示未加入系列" />
            </label>
            <label class="field">
              <span class="field-label">开发商</span>
              <input v-model="form.basicInfo!.developer" placeholder="请输入开发商" />
            </label>
            <label class="field">
              <span class="field-label">发行商</span>
              <input v-model="form.basicInfo!.publisher" placeholder="请输入发行商" />
            </label>
            <label class="field">
              <span class="field-label">发售日期</span>
              <input v-model="form.basicInfo!.releaseDate" placeholder="yyyy-mm-dd" />
            </label>
            <label class="field">
              <span class="field-label">预计时长</span>
              <input v-model="form.basicInfo!.estimatedTime" placeholder="-h-m" />
            </label>
          </div>
        </template>

        <template v-else-if="type === 'tags'">
          <label class="field">
            <textarea
              v-model="tagsInput"
              placeholder="多个标签用逗号分隔"
            />
          </label>
        </template>

        <template v-else-if="type === 'staff'">
          <div class="field-grid">
            <label class="field">
              <span class="field-label">企划</span>
              <input v-model="form.staff!.planner" placeholder="请输入企划" />
            </label>
            <label class="field">
              <span class="field-label">剧本</span>
              <input v-model="form.staff!.scenario" placeholder="请输入剧本" />
            </label>
            <label class="field">
              <span class="field-label">原画</span>
              <input v-model="form.staff!.artist" placeholder="请输入原画" />
            </label>
            <label class="field">
              <span class="field-label">音乐</span>
              <input v-model="form.staff!.music" placeholder="请输入音乐" />
            </label>
          </div>
        </template>

        <p v-if="errorMessage" class="error-message" role="alert">{{ errorMessage }}</p>
        <div v-if="type === 'externalScore' && pageImportError" class="score-notice" role="status">
          <div>
            <strong>批评空间评分未更新</strong>
            <p>{{ pageImportError }}</p>
          </div>
          <button type="button" class="btn import-score" :disabled="fetching || saving" @click="importScore">
            <ExternalLink :size="14" aria-hidden="true" />
            从官网导入
          </button>
        </div>
        <p v-if="hintMessage" class="hint-message">{{ hintMessage }}</p>
      </div>

      <footer class="modal-footer">
        <div v-if="canUpdate" class="update-group">
          <div v-if="type !== 'externalScore'" class="source-switch" role="group" aria-label="更新数据源">
            <button
              v-for="provider in availableSources"
              :key="provider"
              :class="{ active: updateSource === provider }"
              :disabled="fetching || saving"
              @click="updateSource = provider"
            >
              {{ provider === 'bangumi' ? 'Bangumi' : 'VNDB' }}
            </button>
          </div>
          <button
            class="btn update"
            :disabled="fetching || saving"
            @click="handleUpdate"
          >
            {{ fetching ? '正在获取…' : '更新' }}
          </button>
        </div>
        <div class="footer-actions">
          <button class="btn ghost" :disabled="fetching || saving" @click="close">取消</button>
          <button class="btn primary" :disabled="fetching || saving" @click="handleSave">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </footer>
    </div>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { reactive, computed, ref } from 'vue'
import type {
  ExternalScoreKey,
  Game,
  GameMetadataSection,
  ProviderSectionResult,
  ProviderSource
} from '@/shared/types'
import { useGameStore } from '@/renderer/stores/game.store'
import { useRoute } from 'vue-router'
import CloseButton from '@/renderer/components/CloseButton.vue'
import { ExternalLink, FolderOpen } from '@lucide/vue'
import { computeTitleSplit } from '@/shared/utils/title'

const route = useRoute()
const gameStore = useGameStore()
const game = computed(() => {
  const id = route.params.id as string
  return gameStore.getGameById(id)
})

const props = defineProps<{ type: keyof Game | 'personalScore' }>()
const emit = defineEmits(['close'])

const form = reactive<Record<string, any>>({})
const fetching = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const hintMessage = ref('')
const pageImportError = ref('')
const updatableSections: GameMetadataSection[] = ['basicInfo', 'staff', 'tags', 'description']
const availableSources = computed<ProviderSource[]>(() => {
  const current = game.value
  if (!current) return []
  const sources: ProviderSource[] = []
  if (current.externalIds.bgmId) sources.push('bangumi')
  if (current.externalIds.vndbId) sources.push('vndb')
  return sources
})
const updateSource = ref<ProviderSource>(game.value?.externalIds.bgmId ? 'bangumi' : 'vndb')

const scoreLabels: Record<ExternalScoreKey, string> = {
  erogame: '批评空间',
  bgm: 'Bangumi',
  vndb: 'VNDB'
}
const scoreIdFields: Record<ExternalScoreKey, keyof Game['externalIds']> = {
  erogame: 'erogameId',
  bgm: 'bgmId',
  vndb: 'vndbId'
}
const scoreKeys = Object.keys(scoreLabels) as ExternalScoreKey[]

const canUpdate = computed(() => {
  if (props.type === 'externalScore') {
    return scoreKeys.some(key => Boolean(game.value?.externalIds[scoreIdFields[key]]))
  }
  return (
    updatableSections.includes(props.type as GameMetadataSection) &&
    availableSources.value.length > 0
  )
})

// 初始化 form 数据
if (game.value) {
  if (props.type === 'personalScore') {
    const score = game.value.record.personalScore
    form.personalScore = score == null ? '' : String(score)
  } else {
    const value = game.value[props.type]
    if (typeof value === 'object' && value !== null) {
      form[props.type] = Array.isArray(value)
        ? [...value]
        : { ...value }
    } else {
      form[props.type] = value
    }
  }

  if (props.type === 'basicInfo') {
    form.originalTitle = game.value.originalTitle
    form.localizedTitle = game.value.localizedTitle ?? ''
    form.series = game.value.series ?? ''
  }
}

const tagsInput = computed({
  get: () =>
    (form.tags as string[] | undefined)?.join(', ') ?? '',
  set: (val: string) => {
    form.tags = val.split(',').map(t => t.trim())
  }
})

const title = computed(() => {
  const map: Record<string, string> = {
    exePath: '游戏路径',
    description: '游戏简介',
    basicInfo: '基础信息',
    externalScore: '网站评分',
    personalScore: '我的评分',
    tags: '标签',
    staff: '制作人员'
  }
  return map[props.type] || ''
})

function close() {
  if (!fetching.value && !saving.value) emit('close')
}

// 复用渲染进程的文件输入：选中后取系统绝对路径，输入框仍可手动粘贴修改。
const exeInputRef = ref<HTMLInputElement | null>(null)

function pickExecutable() {
  exeInputRef.value?.click()
}

async function onSelectExecutable(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 清空以便再次选择同一个文件也能触发 change。
  input.value = ''
  if (!file) return
  try {
    form.exePath = await window.fileAPI.getFilePath(file)
  } catch (error) {
    console.error('Failed to read executable path:', error)
    errorMessage.value = '读取文件路径失败，请重试。'
  }
}

function applySection(result: ProviderSectionResult) {
  switch (result.section) {
    case 'basicInfo':
      form.basicInfo = {
        ...result.value,
        publisher: result.value.publisher ?? form.basicInfo?.publisher,
        estimatedTime: result.value.estimatedTime ?? form.basicInfo?.estimatedTime
      }
      break
    case 'staff':
      form.staff = { ...result.value }
      break
    case 'tags':
      form.tags = [...result.value]
      break
    case 'description':
      form.description = result.value
      break
  }
}

function getErrorMessage(error: unknown) {
  if (!(error instanceof Error)) return '获取失败，请重试。'
  return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

async function updateFromProvider() {
  if (!game.value || fetching.value || saving.value || !canUpdate.value) return
  fetching.value = true
  errorMessage.value = ''
  try {
    const result = await window.providerAPI.fetchGameSection(
      game.value.id,
      props.type as GameMetadataSection,
      updateSource.value
    )
    applySection(result)
  } catch (error) {
    errorMessage.value = getErrorMessage(error)
  } finally {
    fetching.value = false
  }
}

async function importScore() {
  if (!game.value || fetching.value || saving.value) return
  fetching.value = true
  try {
    const score = await window.providerAPI.importErogameScore(game.value.id)
    if (score !== null) {
      form.externalScore.erogame = score
      pageImportError.value = ''
    }
  } catch (error) {
    pageImportError.value = getErrorMessage(error)
  } finally {
    fetching.value = false
  }
}

async function updateScores() {
  if (!game.value || fetching.value || saving.value || !canUpdate.value) return
  fetching.value = true
  errorMessage.value = ''
  hintMessage.value = ''
  try {
    pageImportError.value = ''
    const result = await window.providerAPI.fetchGameScores(game.value.id)
    form.externalScore = { ...form.externalScore, ...result.scores }

    if (result.errors.length > 0) {
      pageImportError.value = result.errors.find(error => error.key === 'erogame')?.message ?? ''
      errorMessage.value = result.errors.filter(error => error.key !== 'erogame')
        .map(error => `${scoreLabels[error.key]}：${error.message}`)
        .join('；')
    }
    if (result.skipped.length > 0) {
      const labels = result.skipped.map(key => scoreLabels[key]).join('、')
      hintMessage.value = `未设置 ${labels} ID，已跳过`
    }
  } catch (error) {
    errorMessage.value = getErrorMessage(error)
  } finally {
    fetching.value = false
  }
}

async function handleUpdate() {
  if (props.type === 'externalScore') {
    await updateScores()
    return
  }
  await updateFromProvider()
}

function parseScore(value: unknown, label: string, max: number): number | undefined {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  const score = Number(text)
  if (!Number.isFinite(score) || score < 0 || score > max) {
    throw new Error(`${label}评分应为 0–${max} 的数字。`)
  }
  return score
}

const handleSave = async () => {
  if (!game.value || fetching.value || saving.value) return
  saving.value = true
  errorMessage.value = ''
  try {
    // personalScore 不是 Game 顶层字段，payload 需单独组装避免污染游戏对象
    const payload: Partial<Game> = props.type === 'personalScore' ? {} : { ...form } as Partial<Game>
    if (props.type === 'basicInfo') {
      const originalTitle = String(form.originalTitle ?? '').trim()
      if (!originalTitle) {
        errorMessage.value = '游戏原名不能为空。'
        return
      }

      const localizedTitle = String(form.localizedTitle ?? '').trim() || undefined
      payload.originalTitle = originalTitle
      payload.localizedTitle = localizedTitle
      payload.series = String(form.series ?? '').trim() || undefined
      if (
        originalTitle !== game.value.originalTitle ||
        localizedTitle !== (game.value.localizedTitle || undefined)
      ) {
        payload.titleSplit = computeTitleSplit(originalTitle, localizedTitle)
      }
    }

    if (props.type === 'externalScore') {
      const scores = form.externalScore ?? {}
      try {
        payload.externalScore = {
          erogame: parseScore(scores.erogame, '批评空间', 100),
          bgm: parseScore(scores.bgm, 'Bangumi', 10),
          vndb: parseScore(scores.vndb, 'VNDB', 10)
        }
      } catch (error) {
        errorMessage.value = error instanceof Error ? error.message : '评分格式不正确。'
        return
      }
    }

    if (props.type === 'personalScore') {
      const raw = String(form.personalScore ?? '').trim()
      let score: number | undefined
      if (raw !== '') {
        const parsed = Number(raw)
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10) {
          errorMessage.value = '评分应为 1–10 的数字。'
          return
        }
        score = parsed
      }
      payload.record = {
        ...game.value.record,
        personalScore: score
      }
    }

    await gameStore.updateGame(game.value.id, payload)
    emit('close')
  } catch (error) {
    console.error('Failed to save game metadata:', error)
    errorMessage.value = '保存失败，请重试。'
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
  backdrop-filter: blur(4px);
}

.modal {
  display: flex;
  flex-direction: column;
  width: min(520px, 100%);
  max-height: min(720px, calc(100vh - 48px));
  border: 1px solid var(--theme-border);
  border-radius: 16px;
  background: var(--theme-surface);
  color: var(--theme-text);
  box-shadow: 0 24px 70px var(--theme-shadow-strong);
  overflow: hidden;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 24px 16px;
  border-bottom: 1px solid var(--theme-divider);
}

.modal-header h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: var(--theme-text);
}

.modal-body {
  flex: 1;
  min-height: 0;
  padding: 22px 24px;
  overflow-y: auto;
}

.modal-body::-webkit-scrollbar {
  width: 6px;
}

.modal-body::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: var(--theme-border-strong);
}

.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.score-fields {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.score-field {
  display: flex;
  align-items: center;
  gap: 14px;
}

.score-field .field-label {
  flex: 0 0 68px;
  white-space: nowrap;
}

.score-field input {
  flex: 1;
  min-width: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.field.full {
  grid-column: 1 / -1;
}

.path-picker {
  display: flex;
  gap: 8px;
}

.path-picker input {
  flex: 1;
  min-width: 0;
}

.path-picker-btn {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 39px;
  border: 1px solid var(--theme-border);
  border-radius: 9px;
  background: var(--theme-field);
  color: var(--theme-text-secondary);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}

.path-picker-btn:hover {
  border-color: var(--theme-border-strong);
  background: var(--theme-surface-muted);
  color: var(--theme-accent);
}

.path-picker-btn:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 2px;
}

.field-label {
  font-size: 13px;
  font-weight: 550;
  color: var(--theme-text-secondary);
}

input,
textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--theme-border);
  border-radius: 9px;
  background: var(--theme-field);
  color: var(--theme-text);
  font: inherit;
  font-size: 14px;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

input::placeholder,
textarea::placeholder {
  color: var(--theme-text-muted);
}

input[type='number']::-webkit-inner-spin-button,
input[type='number']::-webkit-outer-spin-button {
  margin: 0;
  -webkit-appearance: none;
}

input:hover,
textarea:hover {
  border-color: var(--theme-border-strong);
}

input:focus,
textarea:focus {
  outline: none;
  border-color: var(--theme-focus);
  background: var(--theme-surface);
  box-shadow: 0 0 0 3px var(--theme-focus-ring);
}

textarea {
  min-height: 120px;
  resize: vertical;
  line-height: 1.6;
}

textarea.large {
  min-height: 200px;
}

.modal-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 24px 20px;
  border-top: 1px solid var(--theme-divider);
  background: var(--theme-field);
}

.update-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.source-switch {
  display: inline-flex;
  padding: 2px;
  border-radius: 8px;
  background: var(--theme-surface-muted);
}

.source-switch button {
  padding: 5px 9px;
  border: 0;
  border-radius: 6px;
  color: var(--theme-text-secondary);
  background: transparent;
  font-size: 12px;
  cursor: pointer;
}

.source-switch button.active {
  color: var(--theme-accent);
  background: var(--theme-surface);
  box-shadow: 0 1px 3px var(--theme-shadow);
}

.source-switch button:disabled {
  opacity: 0.5;
  cursor: default;
}

.footer-actions {
  display: flex;
  gap: 10px;
  margin-left: auto;
}

.error-message {
  margin: 16px 0 0;
  color: var(--theme-danger);
  font-size: 13px;
}

.hint-message {
  margin: 16px 0 0;
  color: var(--theme-text-muted);
  font-size: 13px;
}

.score-notice {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--theme-accent-soft);
  font-size: 14px;
}

.score-notice > div {
  flex: 1 1 200px;
  overflow-wrap: anywhere;
}

.score-notice p {
  margin: 4px 0 0;
  color: var(--theme-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.btn.import-score {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  color: var(--theme-surface);
  background: var(--theme-accent);
  font-size: 13px;
  white-space: nowrap;
}

.btn.import-score:hover:not(:disabled) {
  background: color-mix(in srgb, var(--theme-accent) 88%, var(--theme-surface));
}

.btn.import-score:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 3px;
}

.error-message + .hint-message, .score-notice + .hint-message {
  margin-top: 8px;
}

.btn {
  min-width: 84px;
  padding: 9px 18px;
  border: none;
  border-radius: 9px;
  font-size: 14px;
  font-weight: 550;
  cursor: pointer;
  transition: background 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
}

.btn:active {
  transform: translateY(1px);
}

.btn.ghost {
  color: var(--theme-text-secondary);
  background: var(--theme-surface-muted);
}

.btn.ghost:hover {
  background: var(--theme-surface-muted);
}

.btn.primary {
  color: var(--theme-on-action);
  background: var(--theme-action);
  box-shadow: 0 4px 12px var(--theme-focus-ring);
}

.btn.primary:hover {
  background: var(--theme-action);
}

.btn.update {
  color: var(--theme-accent);
  background: var(--theme-accent-soft);
}

.btn.update:hover:not(:disabled) {
  background: var(--theme-accent-soft);
}

.btn:disabled {
  opacity: 0.5;
  cursor: default;
}

@media (max-width: 560px) {
  .field-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
