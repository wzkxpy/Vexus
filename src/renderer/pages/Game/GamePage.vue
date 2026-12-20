<!-- src/renderer/pages/Game/GamePage.vue -->
<template>
  <div v-if="game" ref="pageElement" class="game-page" :class="{ 'modal-open': uiStore.activeModal !== null }" @scroll.passive="handlePageScroll">
    <div class="drag-area"></div>
    <Transition name="compact-header">
      <header v-if="showCompactHeader" class="compact-header" :class="{ 'with-dock': runtimeStore.isRunning }" aria-label="游戏快捷操作">
        <div class="compact-title" :class="{ 'compact-title-hidden': !titleScrolledPast }" :title="[displayTitleParts.main, displayTitleParts.sub].filter(Boolean).join(' ')">
          <strong>{{ displayTitleParts.main }}</strong>
          <span v-if="displayTitleParts.sub">{{ displayTitleParts.sub }}</span>
        </div>
        <span v-if="playtimeScrolledPast" class="compact-playtime">{{ formattedPlaytime }}</span>
        <button v-if="launchScrolledPast" class="launch-btn compact-launch" :class="{ running: isRunning }" :disabled="launchPending || launchBlocked"
          :aria-busy="launchPending"
          :aria-label="isRunning ? '停止游戏' : launchBlocked ? '已有游戏在运行中，无法启动' : launchLabel"
          @click="handleLaunchToggle">
          <Square v-if="isRunning" :size="13" fill="currentColor" />
          <FolderOpen v-else-if="needsPath" :size="16" />
          <Play v-else :size="15" fill="currentColor" />
        </button>
      </header>
    </Transition>
    <button class="back-btn" aria-label="返回" title="返回" @click="handleBack()"><ArrowLeft :size="19" /></button>

    <div class="page-content" :class="{ 'has-series-switch': seriesSwitchItems.length > 1 }">
      <nav v-if="seriesSwitchItems.length > 1" class="series-switch" aria-label="系列作品切换">
        <button
          v-for="item in seriesSwitchItems"
          :key="item.id"
          type="button"
          class="series-segment"
          :class="{ active: item.id === game.id }"
          :title="getGameDisplayTitle(item)"
          :aria-label="`切换到 ${getGameDisplayTitle(item)}`"
          :aria-current="item.id === game.id ? 'page' : undefined"
          @click="switchSeriesGame(item.id)"
        />
      </nav>

      <div class="top-section">
        <!-- 封面 -->
        <div class="right">
          <img
            v-if="coverImage"
            :src="coverImage"
            :alt="`${displayTitleParts.main} 封面`"
            @error="failedCover = coverImage"
            class="cover-img"
          />
          <div v-else class="cover-placeholder"><Gamepad2 :size="42" :stroke-width="1.4" /></div>
        </div>

        <div class="left">
          <h1 ref="titleElement" class="title">
            <span class="title-main">
              <span ref="mainText" class="title-text" :title="displayTitleParts.main">{{ displayTitleParts.main }}</span>
              <span v-if="game.isFanDisc" class="fd-badge" title="Fan Disc">FD</span>
            </span>
            <span v-if="displayTitleParts.sub" ref="subText" class="title-sub" :title="displayTitleParts.sub">
              {{ displayTitleParts.sub }}
            </span>
          </h1>
          
          <div class="action-row">
            <div ref="launchElement" class="launch-control">
              <template v-if="isRunning && runtimeStore.startedAtMs !== null">
                <GameTimer :started-at-ms="runtimeStore.startedAtMs" />
                <button class="launch-btn running stop-btn" :disabled="launchPending" :aria-busy="launchPending"
                  aria-label="停止游戏" title="停止游戏" @click="handleLaunchToggle">
                  <Square :size="15" fill="currentColor" aria-hidden="true" />
                </button>
              </template>
              <button v-else class="launch-btn" :disabled="launchPending || launchBlocked" :aria-busy="launchPending" @click="handleLaunchToggle">
                <FolderOpen v-if="needsPath" :size="16" />
                <Play v-else :size="15" fill="currentColor" />
                {{ launchLabel }}
              </button>
            </div>
            
            <OptionsMenu :items="menuItems" :context="game">
              <template #button>
                <button class="settings-btn" aria-label="更多操作" title="更多操作">
                  <Settings :size="16" />
                </button>
              </template>
            </OptionsMenu>
            <OptionsMenu :items="websiteItems" class="website-menu">
              <template #button="{ expanded }">
                <button class="settings-btn website-btn" type="button" title="外部网站"
                  aria-label="外部网站" aria-haspopup="menu" :aria-expanded="expanded"
                  :aria-busy="openingEntry !== null">
                  <Globe :size="17" />
                </button>
              </template>
            </OptionsMenu>
          </div>

          <!-- 游玩数据 -->
          <div class="stats-row">
            <div class="stat-item">
              <span class="stat-label" title="游玩状态"><CircleDot :size="14" aria-hidden="true" /></span>
              <OptionsMenu :items="statusItems" :context="game" :selected="game.record.playStatus">
                <template #button>
                  <button class="status-btn">{{ currentStatus }}</button>
                </template>
              </OptionsMenu>
            </div>
            <div class="stat-item">
              <span class="stat-label" title="游玩时长"><Clock :size="14" aria-hidden="true" /></span>
              <button type="button"
                ref="playtimeElement"
                class="playtime"
                @click="uiStore.activeModal = 'session'"
                @contextmenu.prevent="togglePlaytimeFormat"
              >
                {{ formattedPlaytime }}
              </button>
            </div>
            <div class="score-section" v-if="game.externalScore">
              <span class="score-title" title="网站评分"><Star :size="14" aria-hidden="true" /></span>
              <button type="button" class="score-values" title="编辑网站评分"
                :aria-label="`编辑网站评分：${scoreLine}`" @click="openEdit('externalScore')">
                {{ scoreLine }}
              </button>
            </div>
            <div class="score-section">
              <span class="score-title" title="我的评分"><Star :size="14" fill="#e0a92e" stroke="#e0a92e" aria-hidden="true" /></span>
              <button class="my-score-btn" :class="{ unset: game.record.personalScore == null }" :aria-label="`我的评分：${personalScoreText}`" @click="openEdit('personalScore')">
                {{ personalScoreText }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 标签栏的吸附范围随正文延伸，避免受固定页面高度限制。 -->
      <div class="tab-section">
        <div class="tabs">
          <button :class="{ active: activeTab === 'overview' }" @click="activeTab = 'overview'">概览</button>
          <button :class="{ active: activeTab === 'stats' }" @click="activeTab = 'stats'">统计</button>
          <button :class="{ active: activeTab === 'memories' }" @click="activeTab = 'memories'">回忆</button>
        </div>

        <div class="tab-content">
          <GameOverview v-if="activeTab === 'overview'" />
          <GameStats v-if="activeTab === 'stats'" />
          <GameMemories v-if="activeTab === 'memories'" :key="game.id" :game-id="game.id" />
          <GameGuide v-if="activeTab === 'guide'" />
        </div>
      </div>
    </div>

    <SessionModal
      v-if="uiStore.activeModal === 'session'"
      @close="uiStore.activeModal = null"
    />

    <EditModal
      v-if="uiStore.activeModal?.startsWith('edit-')"
      :type="uiStore.activeModal.replace('edit-', '') as keyof Game | 'personalScore'"
      @close="uiStore.activeModal = null"
    />

    <MediaModal
      v-if="uiStore.activeModal === 'media'"
      @close="uiStore.activeModal = null"
     />

    <ExternalIdsModal
      v-if="uiStore.activeModal === 'external-ids'"
      :game="game"
      @close="uiStore.activeModal = null"
    />

    <TitleSplitModal
      v-if="uiStore.activeModal === 'titleSplit'"
      :original-title="game?.originalTitle || ''"
      :localized-title="game?.localizedTitle"
      :initial-split="game?.titleSplit || [null, null, null, null]"
      @close="uiStore.activeModal = null"
      @save="handleSaveTitleSplit"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, watchEffect } from 'vue'
import { useGameStore } from '@/renderer/stores/game.store'
import { useSessionStore } from '@/renderer/stores/session.store'
import { useGameActions } from '@/renderer/composables/useGameActions'
import { useRuntimeStore } from '@/renderer/stores/runtime.store'
import { useUIStore } from '@/renderer/stores/ui.store'
import { useSettingsStore } from '@/renderer/stores/settings.store'
import OptionsMenu from '@/renderer/components/OptionsMenu.vue'
import EditModal from './EditModal.vue'
import SessionModal from './SessionModal.vue'
import GameMemories from './tabs/GameMemories.vue'
import GameStats from './tabs/GameStats.vue'
import GameTimer from './GameTimer.vue'
import GameOverview from './tabs/GameOverview.vue'
import GameGuide from './tabs/GameGuide.vue'
import { Game, TitleSplit } from '@/shared/types'
import { useRoute } from 'vue-router'
import { ArrowLeft, CircleDot, Clock, FolderOpen, Gamepad2, Globe, Play, Settings, Square, Star } from '@lucide/vue'
import { GAME_ENTRY_SITES, type GameEntrySite } from '@/shared/types'
import { gameEntryUrl } from '@/shared/utils/gameLinks'
import router from '@/renderer/router'
import MediaModal from './MediaModal.vue'
import ExternalIdsModal from './ExternalIdsModal.vue'
import TitleSplitModal from './TitleSplitModal.vue'
import { splitTitle } from '@/shared/utils/title'
import { getGameDisplayTitle, sortSeriesGames } from '@/shared/utils/series'

const route = useRoute()
const gameStore = useGameStore()
const sessionStore = useSessionStore()
const runtimeStore = useRuntimeStore()
const gameActions = useGameActions()
const game = computed(() => {
  const id = route.params.id as string
  return gameStore.getGameById(id)
})

// 系列内没有手工顺序，按发售日升序排列；仅一部作品时不显示切换栏。
const seriesSwitchItems = computed(() => {
  const series = game.value?.series
  if (!series) return []
  const members = sortSeriesGames(
    gameStore.games.filter(item => item.series === series)
  )
  return members.some(item => item.id === game.value?.id) ? members : []
})

function switchSeriesGame(id: string) {
  if (id === game.value?.id) return
  // 系列切换视为同一页面内换作品，不累积历史记录；保留来源标记供返回使用。
  router.replace({ path: `/game/${id}`, query: route.query })
}
const uiStore = useUIStore()
const openingEntry = ref<GameEntrySite | null>(null)
const websiteItems = computed(() => {
  const ids = game.value?.externalIds
  if (!ids) return []
  const sites = GAME_ENTRY_SITES.map(({ source, label }) => {
    const url = gameEntryUrl(ids, source)
    return {
      label,
      title: url ?? `请先填写有效的 ${label} ID`,
      external: true,
      disabled: !url || openingEntry.value !== null,
      action: () => openEntry(source, label)
    }
  })
  return [...sites, {
    label: '编辑数据源 ID',
    dividerBefore: true,
    action: () => { uiStore.activeModal = 'external-ids' }
  }]
})

async function openEntry(source: GameEntrySite, label: string) {
  if (!game.value || openingEntry.value) return
  openingEntry.value = source
  try {
    await window.providerAPI.openGameEntry(game.value.id, source)
  } catch {
    uiStore.showError(`无法打开 ${label} 条目`, '请检查数据源 ID 和系统默认浏览器设置。')
  } finally {
    openingEntry.value = null
  }
}

const pageElement = ref<HTMLElement | null>(null)
const titleElement = ref<HTMLElement | null>(null)
const launchElement = ref<HTMLElement | null>(null)
const playtimeElement = ref<HTMLElement | null>(null)
const titleScrolledPast = ref(false)
const launchScrolledPast = ref(false)
const playtimeScrolledPast = ref(false)

// 直接比较底边，快速滚动跳过整个元素时也能正确更新顶栏。
function updateCompactContent() {
  const root = pageElement.value
  if (!root) return

  const visibleTop = root.getBoundingClientRect().top + 68
  const hasScrolledPast = (element: HTMLElement | null) =>
    element !== null && element.getBoundingClientRect().bottom <= visibleTop

  titleScrolledPast.value = hasScrolledPast(titleElement.value)
  launchScrolledPast.value = hasScrolledPast(launchElement.value)
  playtimeScrolledPast.value = hasScrolledPast(playtimeElement.value)
}

watchEffect(onCleanup => {
  const root = pageElement.value
  const title = titleElement.value
  const launch = launchElement.value
  const playtime = playtimeElement.value
  if (!root || !title || !launch || !playtime) return

  const observer = new ResizeObserver(() => {
    fitTitleLines()
    updateCompactContent()
  })
  observer.observe(root)
  observer.observe(title)
  observer.observe(launch)
  observer.observe(playtime)
  updateCompactContent()
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })

// 从主题字号重新测量，窗口变宽或切换到短标题时可恢复原字号。
function fitTitle(el: HTMLElement, minimum: number) {
  el.style.removeProperty('font-size')
  if (!el.clientWidth || el.scrollWidth <= el.clientWidth) return
  let low = minimum
  let high = Math.floor(parseFloat(getComputedStyle(el).fontSize))
  while (low < high) {
    const size = Math.ceil((low + high) / 2)
    el.style.fontSize = `${size}px`
    if (el.scrollWidth > el.clientWidth) high = size - 1
    else low = size
  }
  el.style.fontSize = `${low}px`
}

const mainText = ref<HTMLElement | null>(null)
const subText = ref<HTMLElement | null>(null)

function fitTitleLines() {
  if (mainText.value) fitTitle(mainText.value, 18)
  if (subText.value) fitTitle(subText.value, 12)
}

const pageScrollTop = ref(0)
// 在原返回按钮离开窗口前接管导航，不改变正文高度，避免顶栏出现时跳动。
const showCompactHeader = computed(() => pageScrollTop.value > 12)
const handlePageScroll = (event: Event) => {
  pageScrollTop.value = (event.currentTarget as HTMLElement).scrollTop
  updateCompactContent()
}

// 返回来源页；从统计页进入时回到统计页，其余仍固定回到游戏库（不回到系列内的上一部作品）。
const handleBack = () => {
  const from = typeof route.query.from === 'string' ? route.query.from : ''
  router.replace(from === 'dashboard' ? '/dashboard' : '/library')
}

const settingsStore = useSettingsStore()
const gameTitleSetting = computed(() => settingsStore.settings?.gameTitle ?? 'Local')
const subTitleSetting = computed(() => settingsStore.settings?.subTitle ?? true)

// 标题拆分显示
const displayTitleParts = computed(() => {
  if (!game.value) {
    return { main: '', sub: null }
  }
  // 根据设置选择使用原名还是译名
  const useLocal = gameTitleSetting.value === 'Local' && game.value.localizedTitle
  const title = useLocal
      ? game.value.localizedTitle as string
      : game.value.originalTitle as string
  // 如果不区分主副标题，直接返回完整标题
  if (!subTitleSetting.value) {
    return {
      main: title,
      sub: null
    }
  }

  const split = game.value.titleSplit
  const mainEnd = useLocal ? split[2] : split[0]
  const subStart = useLocal ? split[3] : split[1]
  return splitTitle(title, mainEnd, subStart)
})

// 固定按批评空间 / Bangumi / VNDB 的顺序展示；Bangumi 与 VNDB 保留一位小数。
const scoreLine = computed(() => {
  const score = game.value?.externalScore
  if (!score) return ''

  const format = (value: number | null | undefined, digits: number) => {
    if (value == null) return '-'
    const numeric = Number(value)
    return Number.isFinite(numeric) ? numeric.toFixed(digits) : String(value)
  }

  return [
    format(score.erogame, 0),
    format(score.bgm, 1),
    format(score.vndb, 1)
  ].join('/')
})

// 我的评分（1–10，点击数值打开编辑框）；整数展示一位小数
const personalScoreText = computed(() => {
  const score = game.value?.record.personalScore
  if (score == null) return '暂无'
  return Number.isInteger(score) ? score.toFixed(1) : String(score)
})

// 游戏启动 / 停止
const isRunning = computed(() => runtimeStore.isGameRunning(game.value?.id || ''))
const needsPath = computed(() => !isRunning.value && !game.value?.exePath?.trim())
// 其他游戏运行时仍可配置路径，只限制实际启动。
const launchBlocked = computed(() => runtimeStore.isRunning && !isRunning.value && !needsPath.value)
const launchPending = ref(false)
const launchLabel = computed(() => needsPath.value ? '配置路径' : launchPending.value ? '启动中…' : '启动游戏')
const handleLaunchToggle = async () => {
  if (!game.value || launchPending.value || launchBlocked.value) return
  if (needsPath.value) return openEdit('exePath')
  launchPending.value = true
  try {
    if (isRunning.value) await gameActions.stopGame(game.value)
    else await gameActions.launchGame(game.value)
  } finally {
    launchPending.value = false
  }
}

// 封面加载失败时退回占位图，新地址不受旧失败记录影响。
const failedCover = ref('')
watch([displayTitleParts, () => game.value?.isFanDisc], fitTitleLines, { flush: 'post' })

const coverImage = computed(() => {
  const path = game.value?.media?.coverPath
  return path && path !== failedCover.value ? path : ''
})
watch(() => game.value?.id, () => {
  failedCover.value = ''
})

// 设置菜单项
const menuItems = computed(() => [
  { label: '配置游戏路径', action: () => openEdit('exePath') },
  { label: '浏览本地文件', action: () => gameActions.browseFolder(game.value!) },
  { label: '划分主副标题', action: () => uiStore.activeModal = 'titleSplit' },
  { label: '标记为 FD', action: () => gameActions.toggleFanDisc(game.value!), checked: game.value?.isFanDisc },
  { label: '标记 NSFW', action: () => gameActions.toggleNSFW(game.value!), checked: game.value?.settings?.nsfw },
  { label: '启用 Magpie', action: () => gameActions.toggleMagpie(game.value!), checked: game.value?.settings?.magpie },
  { label: '配置媒体文件', action: () => uiStore.activeModal = 'media' },
  { label: '移除游戏', action: () => gameActions.removeGame(game.value!), danger: true, disabled: isRunning.value }
])

// 游玩状态
const statusMap = {
  'NotStarted': '未开始',
  'Playing':    '游玩中',
  'OnHold':     '搁置中',
  'Completed':  '已完成'
} as const;
const statusItems = [
  { label: '未开始', value: 'NotStarted', action: () => gameActions.updatePlayStatus(game.value!, 'NotStarted') },
  { label: '游玩中', value: 'Playing', action: () => gameActions.updatePlayStatus(game.value!, 'Playing') },
  { label: '搁置中', value: 'OnHold', action: () => gameActions.updatePlayStatus(game.value!, 'OnHold') },
  { label: '已完成', value: 'Completed', action: () => gameActions.updatePlayStatus(game.value!, 'Completed') }
]
const currentStatus = computed(() => {
  const status = game.value?.record.playStatus as keyof typeof statusMap;
  return statusMap[status] || '未知';
});

// 游玩时长
const playtimeFormat = computed(() => settingsStore.settings?.playtimeFormat ?? 'detail')
const totalPlaytime = computed(() =>
  game.value
    ? game.value.record.sessionPlaytime +
      game.value.record.extraPlaytime
    : 0
)
const formattedPlaytime = computed(() => {
  const sec = totalPlaytime.value
  if (sec <= 0) return '0m'
  if (sec < 60) return '<1m'
  if (playtimeFormat.value === 'decimal') {
    return `${(sec / 3600).toFixed(1)}h`
  }
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h > 0) return `${h}h${m}m`
  return `${m}m`
})
const togglePlaytimeFormat = async () => {
  try {
    await settingsStore.save(
      'playtimeFormat',
      playtimeFormat.value === 'detail' ? 'decimal' : 'detail'
    )
  } catch (error) {
    console.error('Failed to save playtime format:', error)
  }
}

// 用于手动标题划分保存
const handleSaveTitleSplit = (titleSplit: TitleSplit) => {
  gameActions.updateTitleSplit(game.value!.id, titleSplit)
  uiStore.activeModal = null
}

// Tab栏切换
const activeTab = ref<'overview' | 'stats' | 'guide' | 'memories'>('overview')

// 编辑框
// const editType = ref<keyof Game | null>(null)
const openEdit = (type: keyof Game | 'personalScore') => {
  // editType.value = type
  uiStore.activeModal = 'edit-' + type
}

// 装载 sessions
watch(
  () => game.value?.id,
  async (id) => { if (id) {
    await sessionStore.loadGameSessions(id);
    // console.log(sessionStore.getGameSessions(id));
    // console.log(uiStore.currentPage);
   }},
  { immediate: true }
)
</script>


<style scoped>
.game-page {
  --accent: var(--theme-accent);
  --compact-header-height: 68px;
  --page-inset: clamp(20px, 4vw, 64px);
  --page-top: 24px;
  --back-size: 36px;
  --back-gap: 6px;
  width: 100%;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  color: var(--theme-text);
  background: var(--theme-page);
  user-select: none;
}
.page-content {
  /* 返回按钮固定定位，正文通过顶部内边距预留空间。 */
  padding: calc(var(--page-top) + var(--back-size) + var(--back-gap)) var(--page-inset) 48px;
}
.page-content.has-series-switch {
  padding-top: calc(var(--page-top) + var(--back-size) + var(--back-gap) - 8px);
}
.series-switch {
  display: flex;
  gap: 6px;
  width: 100%;
  max-width: 320px;
  height: 10px;
  margin: 0 auto 6px;
}
.series-segment {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 10px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.series-segment::after {
  content: '';
  position: absolute;
  top: 3px;
  right: 0;
  left: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--theme-border-strong);
}
.series-segment:hover::after { background: var(--theme-border-strong); }
.series-segment.active::after { background: var(--accent); }
.drag-area { position: fixed; top: 0; right: 138px; left: 0; z-index: 99; height: 52px; -webkit-app-region: drag; }
/* 拖动区域不遵循弹窗的层级，弹窗打开时必须关闭，否则重叠处只能拖动窗口。 */
.game-page.modal-open .drag-area,
.game-page.modal-open .compact-header { -webkit-app-region: no-drag; }
button { font: inherit; cursor: pointer; transition: background .18s, color .18s, box-shadow .18s; }
button:focus-visible { outline: 3px solid var(--theme-focus); outline-offset: 4px; }
.back-btn {
  position: fixed;
  top: calc((var(--compact-header-height) - 1px - var(--back-size)) / 2);
  left: var(--page-inset);
  z-index: 111;
  display: grid;
  place-items: center;
  width: var(--back-size);
  height: var(--back-size);
  padding: 0;
  border: 1px solid var(--theme-border-strong);
  border-radius: 10px;
  background: var(--theme-surface);
  color: var(--theme-text-secondary);
  -webkit-app-region: no-drag;
}
.back-btn:hover { color: var(--theme-accent); background: var(--theme-accent-soft); }
.top-section {
  /* 封面在卡片外，卡片高度只由信息区决定，不受封面高度牵制。 */
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 24px;
  margin: 0;
}
.right { flex: 0 0 144px; width: 144px; margin-top: 0; }
.cover-img, .cover-placeholder { display: block; width: 144px; height: 198px; border: 4px solid var(--theme-on-action); border-radius: 12px; box-shadow: 0 10px 24px var(--theme-shadow); object-fit: cover; -webkit-user-drag: none; }
.cover-placeholder { display: grid; place-items: center; color: var(--theme-text-muted); background: linear-gradient(145deg, var(--theme-surface-muted), var(--theme-accent-soft)); }
.left {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-evenly;
  gap: 10px;
  padding: 12px 24px;
  border: 1px solid var(--theme-border);
  border-radius: 18px;
  background: var(--theme-surface);
  box-shadow: 0 12px 35px var(--theme-shadow);
}
.title { display: flex; flex-direction: column; gap: 2px; margin: 0; }
.title-main { display: flex; align-items: center; color: var(--theme-text); font-size: clamp(23px, 2.4vw, 34px); font-weight: 600; line-height: 1.3; letter-spacing: -.025em; }
.title-text, .title-sub { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.title-text { flex: 0 1 auto; min-width: 0; }
.fd-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  margin-left: 8px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--theme-surface-muted);
  color: var(--theme-text-muted);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.6;
  letter-spacing: .04em;
  vertical-align: middle;
}
.title-sub { color: var(--theme-text-muted); font-size: 15px; font-weight: 400; line-height: 1.35; }
.action-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.launch-control { display: flex; gap: 6px; }
.launch-btn { display: inline-flex; align-items: center; justify-content: center; gap: 9px; min-width: 148px; height: 42px; padding: 0 23px; border: 0; border-radius: 10px; background: var(--theme-action); color: var(--theme-on-action); font-size: 13px; font-weight: 600; box-shadow: 0 5px 14px var(--theme-accent-shadow); }
.launch-btn:hover { background: var(--theme-action-hover); box-shadow: 0 6px 18px var(--theme-accent-shadow); }
.launch-btn.running { background: var(--theme-danger-action); }
.launch-btn.stop-btn { width: 42px; min-width: 42px; padding: 0; box-shadow: none; }
.stop-btn:hover:not(:disabled) { filter: brightness(1.1); }
.launch-btn:disabled { background: var(--theme-surface-muted); color: var(--theme-text-muted); box-shadow: none; cursor: default; }
.settings-btn { display: grid; place-items: center; width: 42px; height: 42px; border: 1px solid var(--theme-border); border-radius: 10px; color: var(--theme-text-muted); background: var(--theme-field); }
.website-btn[aria-expanded="true"], .settings-btn:hover { background: var(--theme-accent-soft); color: var(--accent); }
.website-btn[aria-busy="true"] { cursor: progress; }
.stats-row { display: flex; flex-wrap: wrap; gap: 16px 24px; padding-top: 12px; border-top: 1px solid var(--theme-divider); }
.stat-item, .score-section { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.stat-label, .score-title { display: inline-flex; align-items: center; color: var(--theme-text-muted); }
.status-btn { padding: 4px 9px; border: 0; border-radius: 6px; background: var(--theme-accent-soft); color: var(--accent); font-size: 12px; }
.playtime { border: 0; padding: 3px 0; background: transparent; color: var(--theme-text-secondary); font-size: 13px; font-weight: 600; }
.score-values, .my-score-btn { border: 0; padding: 3px 0; background: transparent; color: var(--theme-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.score-values:hover, .score-values:focus-visible { color: var(--accent); }
.my-score-btn { font-weight: 600; }
.my-score-btn.unset { color: var(--theme-text-muted); font-weight: 400; }
.tabs {
  position: sticky;
  top: var(--compact-header-height);
  z-index: 10;
  display: flex;
  gap: 26px;
  margin: 16px 0;
  border-bottom: 1px solid var(--theme-border);
  background: var(--theme-page);
}
.tabs button { position: relative; padding: 12px 7px 15px; border: 0; background: transparent; color: var(--theme-text-muted); font-size: 14px; }
.tabs button:hover { color: var(--accent); }
.tabs button.active { color: var(--accent); font-weight: 600; }
.tabs button.active::after { content: ''; position: absolute; bottom: -1px; left: 6px; right: 6px; height: 3px; border-radius: 3px; background: var(--accent); }
.tab-content { min-height: 200px; }
.game-page::-webkit-scrollbar { width: 6px; }
.game-page::-webkit-scrollbar-thumb { background: var(--theme-border-strong); border-radius: 6px; }
@media (max-width: 900px) {
  .top-section { gap: 20px; }
  .left { padding: 8px 20px; gap: 8px; }
  .right { flex-basis: 122px; width: 122px; }
  .cover-img, .cover-placeholder { width: 122px; height: 170px; }
}
@media (max-width: 600px) {
  .game-page { --page-inset: 16px; --page-top: 20px; }
  .page-content { padding-bottom: 32px; }
  .page-content.has-series-switch {
    padding-top: calc(var(--page-top) + var(--back-size) + var(--back-gap) - 4px);
  }
  .top-section { flex-direction: column; align-items: flex-start; gap: 12px; }
  .right { flex-basis: auto; margin-top: 0; }
  .cover-img, .cover-placeholder { width: 90px; height: 124px; }
  .left { width: 100%; padding: 14px 18px; }
  .stats-row { gap: 14px; }
  .score-section { flex-basis: 100%; }
  .tabs { margin-top: 16px; }
}
/* 极窄窗口下右侧空间不足，沿按钮右边缘收回菜单，避免超出窗口。 */
@media (max-width: 430px) {
  .website-menu :deep(.dropdown-menu) { left: auto; right: 0; transform-origin: top right; }
}
.compact-header {
  position: fixed;
  inset: 0 0 auto;
  z-index: 110;
  display: flex;
  align-items: center;
  gap: 16px;
  height: var(--compact-header-height);
  padding: 0 160px 0 calc(var(--page-inset) + 72px);
  border-bottom: 1px solid var(--theme-border-strong);
  background: var(--theme-page-glass);
  box-shadow: 0 4px 18px var(--theme-shadow);
  backdrop-filter: blur(18px);
  -webkit-app-region: drag;
}
.compact-header button { flex-shrink: 0; -webkit-app-region: no-drag; }
.compact-header.with-dock { padding-right: 198px; }
.compact-title { flex: 1; min-width: 0; display: flex; flex-direction: row; align-items: baseline; gap: 8px; }
.compact-title-hidden { visibility: hidden; }
.compact-title strong, .compact-title span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.compact-title strong { font-size: 16px; font-weight: 600; color: var(--theme-text); }
.compact-title span { font-size: 12px; color: var(--theme-text-secondary); }
.compact-playtime { color: var(--theme-text-secondary); font-size: 13px; white-space: nowrap; }
.compact-launch { width: 36px; min-width: 36px; height: 36px; padding: 0; box-shadow: none; }
.compact-header-enter-active, .compact-header-leave-active { transition: opacity .16s ease, transform .16s ease; }
.compact-header-enter-from, .compact-header-leave-to { opacity: 0; transform: translateY(-8px); }
@media (max-width: 900px) {
  .compact-playtime { display: none; }
}
@media (max-width: 600px) {
  .compact-header { gap: 10px; padding-right: 154px; }
  .compact-header.with-dock { padding-right: 192px; }
  .compact-title strong { font-size: 14px; }
  .compact-title span { font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) {
  .compact-header-enter-active, .compact-header-leave-active { transition: none; }
}
</style>
