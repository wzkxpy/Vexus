<template>
  <main class="settings-page">
    <!-- 无边框窗口的顶部拖拽区域 -->
    <div class="drag-region" />

    <div class="settings-body">
      <div v-if="loading" class="loading-card"><span class="spinner" />正在载入设置…</div>
      <template v-else>
        <!-- 分组独立显示，仅通过标签切换。 -->
        <nav class="settings-tabs" aria-label="设置分组">
          <button v-for="section in sections" :key="section.id" type="button"
            :class="{ active: activeSection === section.id }"
            :aria-current="activeSection === section.id ? 'page' : undefined"
            @click="activeSection = section.id">
            {{ section.label }}
          </button>
        </nav>

        <!-- 切换时重建滚动容器，使新分组从顶部开始；表单值保留在 form 中。 -->
        <div :key="activeSection" class="settings-content">
          <!-- 常规设置 -->
          <section v-if="activeSection === 'general'" class="setting-section">
            <div class="setting-card">
              <SettingRow title="开机自启">
                <label class="switch"><input aria-label="开机自启" v-model="form.autoLaunch" type="checkbox"
                    @change="save('autoLaunch')"><span /></label>
              </SettingRow>
              <SettingRow title="界面主题">
                <div class="segmented">
                  <button v-for="item in themeOptions" :key="item.value" type="button"
                    :class="{ active: form.theme === item.value }" :aria-pressed="form.theme === item.value"
                    @click="setValue('theme', item.value)">
                    <component :is="item.icon" :size="14" />{{ item.label }}
                  </button>
                </div>
              </SettingRow>
              <SettingRow title="日志">
                <button class="file-btn" type="button" :disabled="openingLogs" @click="openLogsFolder">
                  <FolderOpen :size="15" />{{ openingLogs ? '打开中…' : '打开目录' }}
                </button>
              </SettingRow>
            </div>
            <p v-if="logsError" class="status-error" role="alert">{{ logsError }}</p>
          </section>

          <!-- 游戏标题显示偏好 -->
          <section v-if="activeSection === 'display'" class="setting-section">
            <div class="setting-card">
              <SettingRow title="优先显示标题">
                <div class="segmented">
                  <button type="button" :class="{ active: form.gameTitle === 'Local' }"
                    :aria-pressed="form.gameTitle === 'Local'" @click="setValue('gameTitle', 'Local')">译名</button>
                  <button type="button" :class="{ active: form.gameTitle === 'Orig' }"
                    :aria-pressed="form.gameTitle === 'Orig'" @click="setValue('gameTitle', 'Orig')">原名</button>
                </div>
              </SettingRow>
              <SettingRow title="区分主副标题">
                <label class="switch"><input v-model="form.subTitle" type="checkbox" aria-label="区分主副标题"
                    @change="save('subTitle')"><span /></label>
              </SettingRow>
              <SettingRow title="忽略短暂记录（0 为关闭）">
                <label class="seconds-field">
                  <input aria-label="忽略短暂记录时长（秒），0 为关闭" v-model.number="form.ignoreShortSessionSeconds"
                    type="number" min="0" max="86400" step="1" @blur="saveIgnoreThreshold" @keydown.enter="blurInput">
                  <span>秒</span>
                </label>
              </SettingRow>
              <SettingRow title="声优马甲映射">
                <button class="file-btn" type="button" :disabled="openingFile" @click="openVoiceActorAliasesFile">
                  <FileText :size="15" />{{ openingFile ? '打开中…' : '配置' }}
                </button>
              </SettingRow>
              <SettingRow title="数据备份">
                <button class="file-btn" type="button" :disabled="exporting" @click="exportBackup">
                  <Download :size="15" />{{ exporting ? exportLabel : '导出' }}
                </button>
              </SettingRow>
            </div>
            <p v-if="aliasError" class="status-error" role="alert">{{ aliasError }}</p>
            <p v-if="backupMessage" class="status-success" role="status">{{ backupMessage }}</p>
            <p v-if="backupError" class="status-error" role="alert">{{ backupError }}</p>
          </section>

          <!-- Bangumi 凭据及请求代理 -->
          <section v-if="activeSection === 'network'" class="setting-section">
            <div class="setting-card">
              <SettingRow title="Bangumi Access Token">
                <div class="token-field">
                  <input aria-label="Bangumi Access Token" autocomplete="off" spellcheck="false"
                    v-model="form.bangumiToken" :type="showToken ? 'text' : 'password'" @blur="save('bangumiToken')"
                    @keydown.enter="blurInput">
                  <button type="button" :aria-label="showToken ? '隐藏 Token' : '显示 Token'" :aria-pressed="showToken"
                    @click="showToken = !showToken">
                    <EyeOff v-if="showToken" :size="16" />
                    <Eye v-else :size="16" />
                  </button>
                </div>
              </SettingRow>
              <SettingRow title="使用代理">
                <label class="switch"><input v-model="form.proxy.enabled" type="checkbox" aria-label="使用代理"
                    @change="saveProxy"><span /></label>
              </SettingRow>
              <div class="proxy-grid" :class="{ disabled: !form.proxy.enabled }">
                <label><span>协议</span><select v-model="form.proxy.protocol" :disabled="!form.proxy.enabled"
                    @change="saveProxy">
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select></label>
                <label><span>主机地址</span><input v-model.trim="form.proxy.host" :disabled="!form.proxy.enabled"
                    @blur="saveProxy"></label>
                <label><span>端口</span><input v-model.number="form.proxy.port" :disabled="!form.proxy.enabled"
                    type="number" min="1" max="65535" @blur="saveProxy"></label>
              </div>
            </div>
          </section>

          <!-- 第三方辅助工具配置 -->
          <section v-if="activeSection === 'tools'" class="setting-section">
            <h2 class="section-title">Magpie</h2>
            <div class="setting-card">
              <SettingRow title="程序路径">
                <div class="path-picker">
                  <input aria-label="Magpie 程序路径" v-model.trim="form.magpiePath" @blur="save('magpiePath')"
                    @keydown.enter="blurInput">
                  <button type="button" class="path-picker-btn" aria-label="选择 Magpie 程序"
                    @click="pickMagpieExecutable">
                    <FolderOpen :size="16" />
                  </button>
                </div>
                <input ref="magpieInputRef" type="file" accept=".exe" hidden @change="onSelectMagpieExecutable">
              </SettingRow>
              <SettingRow title="快捷键">
                <button type="button" class="hotkey-btn"
                  :class="{ recording: recordingHotkey, empty: !form.magpieHotkey && !recordingHotkey }"
                  aria-label="设置 Magpie 快捷键" @click="toggleHotkeyRecording" @keydown="captureHotkey"
                  @blur="recordingHotkey = false">
                  {{ recordingHotkey ? '请按下快捷键…' : (form.magpieHotkey || '点击设置') }}
                </button>
              </SettingRow>
            </div>
          </section>

          <!-- 版本与反馈 -->
          <section v-if="activeSection === 'about'" class="setting-section">
            <div class="setting-card">
              <div class="about-hero">
                <span class="about-mark"><Gamepad2 :size="22" :stroke-width="1.9" /></span>
                <div class="about-meta">
                  <strong>Vexus</strong>
                  <span>版本 {{ appInfo?.version ?? '—' }}</span>
                </div>
              </div>
              <SettingRow title="GitHub">
                <button class="repo-link" type="button" @click="openRepository">
                  {{ appInfo?.repositoryUrl ?? '—' }}<ExternalLink :size="13" />
                </button>
              </SettingRow>
              <SettingRow title="反馈">
                <button class="repo-link" type="button" @click="openIssues">
                  Issues<ExternalLink :size="13" />
                </button>
              </SettingRow>
            </div>
            <p v-if="repositoryError" class="status-error" role="alert">{{ repositoryError }}</p>
            <p v-if="feedbackError" class="status-error" role="alert">{{ feedbackError }}</p>
          </section>
        </div>
      </template>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, onBeforeUnmount, onMounted, reactive, ref, toRaw } from 'vue'
import { Download, ExternalLink, Eye, EyeOff, FileText, FolderOpen, Gamepad2, Monitor, Moon, Sun } from '@lucide/vue'
import type { AppInfo, Settings } from '@/shared/types'
import { useSettingsStore } from '@/renderer/stores/settings.store'

// 页面内复用的“标题 + 控件”设置行。
const SettingRow = defineComponent({
  props: { title: String, stacked: Boolean },
  setup: (props, { slots }) => () => h('div', { class: ['setting-row', { stacked: props.stacked }] }, [h('span', { class: 'setting-title' }, props.title), h('div', { class: 'setting-control' }, slots.default?.())])
})
const sections = [
  { id: 'general', label: '常规' },
  { id: 'display', label: '游戏' },
  { id: 'network', label: '数据与网络' },
  { id: 'tools', label: '外部工具' },
  { id: 'about', label: '关于' }
]
const themeOptions = [
  { label: '浅色', value: 'light', icon: Sun },
  { label: '深色', value: 'dark', icon: Moon },
  { label: '跟随系统', value: 'system', icon: Monitor }
] as const

const settingsStore = useSettingsStore()

// 与主进程 Settings 保持相同结构；默认值仅用于加载期间兜底。
const form = reactive<Settings>({ autoLaunch: false, theme: 'system', gameTitle: 'Local', subTitle: true, playtimeFormat: 'detail', bangumiToken: '', magpiePath: '', magpieHotkey: '', proxy: { enabled: false, protocol: 'http', host: '', port: 7890 }, gameSortType: 'addedAt', gameSortOrder: 'asc', librarySeriesMode: false, ignoreShortSessionSeconds: 0 })
const loading = ref(true), showToken = ref(false), activeSection = ref('general')
const aliasError = ref(''), openingFile = ref(false)
const openingLogs = ref(false), logsError = ref('')
const exporting = ref(false), backupPercent = ref<number | null>(null)
const backupMessage = ref(''), backupError = ref('')
const appInfo = ref<AppInfo | null>(null)
const repositoryError = ref(''), feedbackError = ref('')
let disposeBackupProgress: (() => void) | undefined
const exportLabel = computed(() =>
  backupPercent.value === null ? '导出中…' : `导出中 ${backupPercent.value}%`
)
// 进度只在导出期间订阅；取消或失败时回到普通状态。
async function exportBackup() {
  if (exporting.value) return
  exporting.value = true
  backupPercent.value = null
  backupMessage.value = ''
  backupError.value = ''
  disposeBackupProgress = window.backupAPI.onProgress(progress => {
    if (progress.totalBytes <= 0) return
    backupPercent.value = Math.min(100, Math.round(progress.processedBytes / progress.totalBytes * 100))
  })
  try {
    const result = await window.backupAPI.exportBackup()
    if (!result.canceled && result.path) {
      backupMessage.value = `已保存到 ${result.path}`
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    backupError.value = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '导出备份失败'
  } finally {
    disposeBackupProgress?.()
    disposeBackupProgress = undefined
    exporting.value = false
    backupPercent.value = null
  }
}
onBeforeUnmount(() => {
  disposeBackupProgress?.()
  disposeBackupProgress = undefined
})
// 主进程确保文件存在后交给系统默认程序打开；映射只影响之后新增或更新的角色数据。
async function openVoiceActorAliasesFile() {
  if (openingFile.value) return
  openingFile.value = true
  aliasError.value = ''
  try {
    await window.settingsAPI.openVoiceActorAliasesFile()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    aliasError.value = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '打开声优马甲映射文件失败'
  } finally {
    openingFile.value = false
  }
}
async function openLogsFolder() {
  if (openingLogs.value) return
  openingLogs.value = true
  logsError.value = ''
  try {
    await window.logsAPI.openFolder()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    logsError.value = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '打开日志目录失败'
  } finally {
    openingLogs.value = false
  }
}
async function openRepository() {
  repositoryError.value = ''
  try {
    await window.settingsAPI.openRepository()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    repositoryError.value = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '打开 GitHub 仓库失败'
  }
}
async function openIssues() {
  feedbackError.value = ''
  try {
    await window.settingsAPI.openIssues()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    feedbackError.value = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '打开 GitHub Issue 页面失败'
  }
}
// 页面打开时一次性读取设置；常规保存不显示额外提示。
onMounted(async () => {
  window.settingsAPI.getAppInfo()
    .then(info => { appInfo.value = info })
    .catch(error => { console.error('读取版本信息失败', error) })
  try {
    Object.assign(form, structuredClone(toRaw(await settingsStore.load())))
  } catch {
    console.error('设置读取失败')
  } finally {
    loading.value = false
  }
})
// 嵌套设置会被 Vue 包装为响应式 Proxy，先取原始值再克隆才能传过 IPC。
async function save(key: keyof Settings) {
  try {
    const value = structuredClone(toRaw(form[key]))
    await settingsStore.save(key, value)
  } catch {
    if (settingsStore.settings) Object.assign(form, { [key]: structuredClone(toRaw(settingsStore.settings[key])) })
    // 不记录设置值，避免 Token 等敏感信息进入日志。
    console.error('设置保存失败：', key)
  }
}
function setValue<K extends keyof Settings>(key: K, value: Settings[K]) { form[key] = value; save(key) }
// 阈值以秒保存，0 为关闭；失焦时取整并夹取到合法范围，空值或非法输入回退为已保存值。
function saveIgnoreThreshold() {
  const current = form.ignoreShortSessionSeconds
  const stored = settingsStore.settings?.ignoreShortSessionSeconds ?? 0
  const value = typeof current === 'number' ? Math.round(current) : NaN
  form.ignoreShortSessionSeconds = Number.isFinite(value)
    ? Math.min(86400, Math.max(0, value))
    : stored
  save('ignoreShortSessionSeconds')
}
// Proxy 是嵌套对象，任一字段变化后保存整个对象。
function saveProxy() { save('proxy') }
function blurInput(event: KeyboardEvent) { (event.target as HTMLInputElement).blur() }
// 文件名输入框只能返回文件名，需通过渲染进程文件输入取系统绝对路径；选中后立即保存。
const magpieInputRef = ref<HTMLInputElement | null>(null)
function pickMagpieExecutable() { magpieInputRef.value?.click() }
async function onSelectMagpieExecutable(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 清空以便再次选择同一个文件也能触发 change。
  input.value = ''
  if (!file) return
  try {
    form.magpiePath = await window.fileAPI.getFilePath(file)
    await save('magpiePath')
  } catch (error) {
    console.error('读取 Magpie 程序路径失败：', error)
  }
}
// 快捷键点击后进入录入状态并直接识别按键组合；Esc 取消，Delete/Backspace 清除。
const recordingHotkey = ref(false)
const HOTKEY_MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta'])
const HOTKEY_KEY_NAMES: Record<string, string> = {
  ' ': 'Space', 'Enter': 'Enter', 'Tab': 'Tab',
  'Backspace': 'Backspace', 'Delete': 'Delete', 'Insert': 'Insert',
  'Home': 'Home', 'End': 'End', 'PageUp': 'PageUp', 'PageDown': 'PageDown',
  'ArrowUp': 'Up', 'ArrowDown': 'Down', 'ArrowLeft': 'Left', 'ArrowRight': 'Right'
}
function toggleHotkeyRecording() { recordingHotkey.value = !recordingHotkey.value }
// 录入结束后主动失焦，避免空格等按键在 keyup 时再次激活按钮、重新进入录入状态。
function finishHotkeyRecording(event: KeyboardEvent) {
  recordingHotkey.value = false
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.blur()
}
function captureHotkey(event: KeyboardEvent) {
  if (!recordingHotkey.value || event.repeat) return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Escape') {
    recordingHotkey.value = false
    return
  }
  // 只按修饰键或未知按键时继续等待主键。
  if (HOTKEY_MODIFIER_KEYS.has(event.key) || event.key === 'Unidentified' || event.key === 'Dead') return
  const hasModifier = event.ctrlKey || event.altKey || event.shiftKey || event.metaKey
  if (!hasModifier && (event.key === 'Backspace' || event.key === 'Delete')) {
    if (form.magpieHotkey) { form.magpieHotkey = ''; save('magpieHotkey') }
    finishHotkeyRecording(event)
    return
  }
  const parts: string[] = []
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  if (event.metaKey) parts.push('Win')
  // 命名按键（方向键、F 键等）按映射保存，普通字符统一大写。
  const key = event.key.length === 1
    ? (event.key === '+' ? 'Plus' : event.key.toUpperCase())
    : (HOTKEY_KEY_NAMES[event.key] ?? event.key)
  parts.push(key)
  form.magpieHotkey = parts.join('+')
  save('magpieHotkey')
  finishHotkeyRecording(event)
}
</script>

<style scoped>
.settings-page {
  --accent: #3156b4;
  --accent-soft: #edf2fc;
  --page-inset: clamp(20px, 4vw, 32px);
  --card-border: #e7eaf1;
  --divider: #eef0f5;
  --text-primary: #26324b;
  --text-label: #2b3648;
  --text-muted: #8a94a7;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding-top: 52px;
  overflow: hidden;
  background: #f5f6fa;
  color: var(--text-primary);
  font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  -webkit-font-smoothing: antialiased;
}
/* 无边框窗口的顶部拖拽区域。 */
.drag-region {
  position: fixed;
  inset: 0 0 auto 0;
  z-index: 20;
  height: 52px;
  -webkit-app-region: drag;
}
button, input, select { font: inherit; }
button { cursor: pointer; }
select { cursor: pointer; }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid #94abe4; outline-offset: 2px; }
.settings-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  min-height: 0;
  max-width: 824px;
  margin: 0 auto;
  padding: 0 var(--page-inset);
}
.settings-tabs {
  display: flex;
  flex-shrink: 0;
  gap: 30px;
  padding-top: 10px;
  border-bottom: 1px solid #e1e6ef;
}
.settings-tabs button {
  position: relative;
  padding: 10px 0 13px;
  border: 0;
  background: transparent;
  color: #8b95a7;
  font-size: 14px;
  white-space: nowrap;
  transition: color .15s;
}
.settings-tabs button:hover { color: var(--accent); }
.settings-tabs button.active { color: var(--accent); font-weight: 600; }
.settings-tabs button.active::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 3px;
  border-radius: 3px;
  background: var(--accent);
}
/* 滚动仅作用于当前分组；切换标签时内容容器重建，滚动位置归零。 */
.settings-content {
  flex: 1;
  min-height: 0;
  margin-top: 20px;
  padding-bottom: 120px;
  overflow-y: auto;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  scrollbar-color: #cbd2df transparent;
}
.settings-content::-webkit-scrollbar { width: 6px; }
.settings-content::-webkit-scrollbar-thumb { background: #cbd2df; border-radius: 999px; }
.section-title { margin: 0 0 10px 2px; color: var(--text-label); font-size: 14px; font-weight: 600; line-height: 1.4; }
.setting-card {
  overflow: hidden;
  border: 1px solid var(--card-border);
  border-radius: 16px;
  background: white;
  box-shadow: 0 12px 30px #273e630f;
}
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  min-height: 62px;
  padding: 14px 20px;
  border-top: 1px solid var(--divider);
}
.setting-row:first-child { border-top: 0; }
.setting-row.stacked { display: block; padding: 16px 20px; }
/* 行内容由本地子组件渲染，穿透作用域以保证标题与控件布局生效。 */
:deep(.setting-title) { font-size: 14px; font-weight: 500; line-height: 1.6; color: var(--text-label); }
:deep(.setting-control) { display: flex; align-items: center; justify-content: flex-end; flex-shrink: 0; min-width: 0; max-width: 100%; }
:deep(.stacked .setting-control) { display: block; width: 100%; margin-top: 10px; }
.switch { position: relative; display: block; flex-shrink: 0; width: 38px; height: 22px; }
.switch input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.switch span { position: absolute; inset: 0; border-radius: 999px; background: #cfd6e2; cursor: pointer; transition: background .18s; }
.switch span::before { content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: white; box-shadow: 0 1px 3px #26354c26; transition: transform .18s; }
.switch input:checked + span { background: var(--accent); }
.switch input:checked + span::before { transform: translateX(16px); }
.switch input:focus-visible + span { outline: 2px solid #94abe4; outline-offset: 2px; }
.seconds-field { display: flex; align-items: center; gap: 8px; }
.seconds-field input { width: 110px; text-align: right; }
.seconds-field span { color: var(--text-muted); font-size: 13px; }
.segmented { display: flex; gap: 2px; padding: 3px; border-radius: 10px; background: #f1f3f8; }
.segmented button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 30px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: #67748a; font-size: 13px; white-space: nowrap; }
.segmented button:hover { color: #4c6287; }
.segmented button.active { background: white; color: var(--accent); font-weight: 600; box-shadow: 0 1px 4px #273e631f; }
.settings-page input:not([type=checkbox]), .settings-page select {
  min-width: 0;
  height: 40px;
  padding: 0 12px;
  border: 1px solid #d7deeb;
  border-radius: 10px;
  background: #fbfcfe;
  color: var(--text-primary);
  font-size: 14px;
  transition: border-color .15s, box-shadow .15s, background .15s;
}
.settings-page input:not([type=checkbox]):focus, .settings-page select:focus { border-color: #8099d8; background: white; outline: none; box-shadow: 0 0 0 3px #e8eefb; }
.settings-page input:disabled, .settings-page select:disabled { border-color: #e3e7ef; background: #f1f3f7; color: #9aa4b5; cursor: not-allowed; }
.token-field { position: relative; width: 360px; max-width: 100%; }
.token-field input { width: 100%; padding-right: 44px !important; }
.token-field button { position: absolute; top: 5px; right: 5px; display: grid; place-items: center; width: 30px; height: 30px; border: 0; border-radius: 8px; background: transparent; color: #7c8aa1; }
.token-field button:hover { background: var(--accent-soft); color: var(--accent); }
.proxy-grid { display: grid; grid-template-columns: 108px minmax(0, 1fr) 96px; gap: 12px; margin: 2px 20px 18px; padding: 14px; border: 1px solid #e9edf4; border-radius: 12px; background: #f8f9fc; }
.proxy-grid label { display: flex; flex-direction: column; gap: 7px; min-width: 0; color: #5f6c80; font-size: 12px; }
.proxy-grid input, .proxy-grid select { width: 100%; background: white !important; }
.proxy-grid.disabled input, .proxy-grid.disabled select { background: #f1f3f7 !important; }
.file-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-width: 96px; height: 36px; padding: 0 13px; border: 1px solid #dbe2ee; border-radius: 10px; background: white; color: #354966; font-size: 13px; font-weight: 500; white-space: nowrap; transition: color .15s, background .15s, border-color .15s; }
.file-btn:hover:not(:disabled) { border-color: #c8d4e9; background: #f5f8fd; color: var(--accent); }
.file-btn:disabled { opacity: .55; cursor: default; }
.file-btn svg { color: #7c8aa1; transition: color .15s; }
.file-btn:hover:not(:disabled) svg { color: inherit; }
.path-picker { display: flex; gap: 8px; width: 420px; max-width: 100%; }
.path-picker input { flex: 1; min-width: 0; }
.path-picker-btn { display: grid; flex-shrink: 0; place-items: center; width: 40px; height: 40px; border: 1px solid #d7deeb; border-radius: 10px; background: #fbfcfe; color: #7c8aa1; transition: color .15s, background .15s, border-color .15s; }
.path-picker-btn:hover { border-color: #c8d4e9; background: #f5f8fd; color: var(--accent); }
.hotkey-btn { width: 150px; max-width: 100%; height: 40px; padding: 0 12px; border: 1px solid #d7deeb; border-radius: 10px; background: #fbfcfe; color: var(--text-primary); font-size: 14px; font-variant-numeric: tabular-nums; text-align: center; transition: color .15s, background .15s, border-color .15s, box-shadow .15s; }
.hotkey-btn:hover { border-color: #c8d4e9; background: #f5f8fd; }
.hotkey-btn.empty { color: var(--text-muted); }
.hotkey-btn.recording { border-color: #8099d8; background: white; color: var(--accent); box-shadow: 0 0 0 3px #e8eefb; }
.about-hero { display: flex; align-items: center; gap: 14px; padding: 18px 20px; }
.about-mark { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; border-radius: 12px; background: #e9dcc3; color: #2b2b30; }
.about-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.about-meta strong { color: #26324b; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.about-meta span { color: var(--text-muted); font-size: 12px; }
.repo-link { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; max-width: 100%; padding: 0; border: 0; background: transparent; color: var(--text-primary); font-size: 14px; line-height: 1.6; text-align: right; overflow-wrap: anywhere; }
.repo-link:hover { text-decoration: underline; }
.repo-link svg { flex-shrink: 0; opacity: .75; }
.status-error { margin: 10px 2px 0; color: #c84d5a; font-size: 13px; }
.status-success { margin: 10px 2px 0; color: #3f6b4f; font-size: 13px; word-break: break-all; }
.loading-card { display: flex; flex: 1; align-items: center; justify-content: center; gap: 10px; padding-bottom: 80px; color: #7b879a; font-size: 14px; }
.loading-card .spinner { width: 16px; height: 16px; border: 2px solid #dbe2f0; border-top-color: #6289e5; border-radius: 50%; }
.spinner { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 760px) {
  .setting-row { gap: 16px; padding: 13px 16px; }
  .proxy-grid { margin: 2px 16px 16px; grid-template-columns: 96px minmax(0, 1fr) 88px; }
}
@media (max-width: 620px) {
  .settings-tabs { gap: 22px; overflow-x: auto; scrollbar-width: none; }
  .settings-tabs::-webkit-scrollbar { display: none; }
  .settings-content { margin-top: 16px; padding-bottom: 100px; }
  .setting-row { flex-wrap: wrap; row-gap: 10px; }
  .proxy-grid { grid-template-columns: 1fr; }
  .hotkey-btn { width: 140px; }
  /* 窄窗口为应用导航保留底部空间，避免悬浮按钮遮挡表单。 */
  :global(.app:has(.settings-page) .navigator) {
    flex-direction: row;
    left: 50%;
    bottom: 12px;
    transform: translateX(-50%);
  }
}
@media (max-width: 520px) {
  :deep(.setting-control) { justify-content: flex-start; }
  .segmented { width: 100%; }
  .segmented button { flex: 1; }
  .repo-link { justify-content: flex-start; text-align: left; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
</style>
