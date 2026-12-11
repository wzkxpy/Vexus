<template>
  <Teleport to="body">
  <div class="overlay">
    <div class="modal">
      <!-- Header -->
      <header class="header">
        <div class="title">
          <h2>添加游戏</h2>
        </div>
        <CloseButton @click="close" />
      </header>

      <!-- Source Tabs -->
      <div class="sources">
        <button
          v-for="s in sources"
          :key="s.key"
          :class="['source', { active: source === s.key }]"
          @click="source = s.key"
        >
          {{ s.label }}
        </button>
      </div>

      <!-- Content -->
      <section class="content">
        <div class="search-box">
          <input
            v-model="query"
            type="text"
            :placeholder="placeholder"
            @keyup.enter="handleSearch"
          />

          <button
            class="search-btn"
            :disabled="!query.trim() || loading"
            @click="handleSearch"
          >
            {{ loading ? '加载中...' : '搜索' }}
          </button>
        </div>

        <!-- Result -->

        <div class="result-placeholder">
          <!-- loading -->
          <template v-if="loading">
            <div class="empty-state">正在获取数据...</div>
          </template>

          <template v-else-if="error">
            <div class="empty-state error">{{ error }}</div>
          </template>

          <!-- 名称搜索结果列表 -->
          <template v-else-if="results.length">
            <div class="list">
              <div
                v-for="item in results"
                :key="item.sourceId"
                class="list-item"
              >
                <img
                  v-if="item.coverUrl"
                  :src="item.coverUrl"
                  class="cover small"
                />
                <div class="list-info">
                  <div class="name" v-if="item.localizedTitle">
                    {{ item.localizedTitle }}
                  </div>
                  <div v-else class="name">
                    {{ item.originalTitle }}
                  </div>

                  <div class="meta" v-if="item.developer">
                     {{ item.developer }}
                  </div>

                  <div class="meta" v-if="item.releaseDate">
                      {{ item.releaseDate }}
                  </div>
                </div>

                <button
                  class="add-btn"
                  :disabled="isAdded(item) || savingId === item.sourceId"
                  @click="handleAddGame(item)"
                >
                  {{
                    isAdded(item)
                      ? '已添加'
                      : savingId === item.sourceId
                      ? '添加中...'
                      : '添加'
                  }}
                </button>
              </div>
            </div>
          </template>

          <!-- ID 搜索单卡片 -->
          <template v-else-if="result">
            <div class="result-card">
              <img
                v-if="result.coverUrl"
                :src="result.coverUrl"
                class="cover"
              />

              <div class="result-message">
                <div class="name">{{ result.originalTitle }}</div>

                <div class="meta" v-if="result.localizedTitle">
                  {{ result.localizedTitle }}
                </div>

                <div class="meta" v-if="result.developer">
                    {{ result.developer }}
                </div>

                <div class="meta" v-if="result.releaseDate">
                    {{ result.releaseDate }}
                </div>
              </div>

              <button
                class="add-btn"
                :disabled="isAdded(result) || savingId === result.sourceId"
                @click="handleAddGame(result)"
              >
                {{
                  isAdded(result)
                    ? '已添加'
                    : savingId === result.sourceId
                    ? '添加中...'
                    : '添加'
                }}
              </button>
            </div>
          </template>

          <!-- empty -->
          <template v-else>
            <div class="empty-state" role="status">{{ emptyMessage || '搜索结果将在此显示' }}</div>
          </template>
        </div>

      </section>
    </div>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import CloseButton from '@/renderer/components/CloseButton.vue'
import { computed, ref, watch } from 'vue'
import { useUIStore } from '@/renderer/stores/ui.store'
import { useGameStore } from '@/renderer/stores/game.store'
import type { GameCandidate, ProviderSource } from '@/shared/types'
import { normalizeVndbId } from '@/shared/utils/vndb'

const { showError } = useUIStore()
const gameStore = useGameStore()

const emit = defineEmits<{ (e: 'close'): void }>()

const sources: ReadonlyArray<{ key: ProviderSource; label: string }> = [
  { key: 'bangumi', label: 'Bangumi' },
  { key: 'vndb', label: 'VNDB' }
]

const source = ref<ProviderSource>('bangumi') // 数据源 默认选中 Bangumi
const query = ref('') // 搜索输入框绑定的文本

const loading = ref(false) // 是否正在加载数据
const error = ref<string | null>(null) // 错误信息
const emptyMessage = ref('')
let searchVersion = 0

const result = ref<GameCandidate | null>(null) // ID 搜索的结果（单个游戏）
const results = ref<GameCandidate[]>([]) // 名称搜索的结果（可能有多个游戏）

const savingId = ref<string | null>(null) // 正在添加的游戏的 sourceId，用于禁用对应的添加按钮
const addedVndbIds = ref(new Set<string>())

function isAdded(item: GameCandidate) {
  return item.source === 'bangumi'
    ? gameStore.bangumiIds.has(item.sourceId)
    : addedVndbIds.value.has(item.sourceId)
}

// 切换数据源后旧结果不再有对应 ID，必须清空，避免用 Bangumi ID 去请求 VNDB。
watch(source, () => {
  // 切回同一数据源时，先前的请求也不能覆盖当前搜索。
  searchVersion++
  loading.value = false
  emptyMessage.value = ''
  result.value = null
  results.value = []
  error.value = null
  savingId.value = null
  addedVndbIds.value.clear()
})

const placeholder = computed(() => {
  switch (source.value) {
    case 'bangumi':
      return '输入游戏名或 Subject ID'
    case 'vndb':
      return '输入游戏名或 VNDB ID'
  }
})

function getErrorMessage(error: unknown) {
  if (!(error instanceof Error)) return '获取失败，请重试。'
  return error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

// 点击或回车搜索
async function handleSearch() {
  const q = query.value.trim()
  if (!q || loading.value) return

  const provider = source.value
  const version = ++searchVersion

  loading.value = true
  emptyMessage.value = ''
  error.value = null
  result.value = null
  results.value = []

  try {
    const isId = provider === 'vndb' ? /^v?\d+$/i.test(q) : /^\d+$/.test(q)
    if (isId) {  // ID 查询
      const candidate = await window.providerAPI.fetchGame(provider, q)
      if (version !== searchVersion) return
      result.value = candidate
      if (!candidate) {
        const label = provider === 'vndb' ? 'VNDB' : 'Bangumi'
        const id = provider === 'vndb' ? normalizeVndbId(q) : q
        emptyMessage.value = `未找到 ${label} ID ${id} 对应的条目`
      }
    } else {  // 名称搜索
      const candidates = await window.providerAPI.searchGames(provider, q)
      if (version !== searchVersion) return
      results.value = candidates
      if (!candidates.length) emptyMessage.value = '未找到匹配的游戏'
    }
  } catch (e: unknown) {
    if (version === searchVersion) error.value = getErrorMessage(e)
  } finally {
    if (version === searchVersion) loading.value = false
  }
}

// 点击添加游戏
async function handleAddGame(item: GameCandidate) {
  if (isAdded(item) || savingId.value === item.sourceId) return

  try {
    savingId.value = item.sourceId
    const newGame = await window.providerAPI.buildGame(item.source, item.sourceId)
    await gameStore.addGame(newGame)
    if (item.source === 'vndb' && source.value === item.source) addedVndbIds.value.add(item.sourceId)
  } catch (e: unknown) {
    showError('无法添加游戏', getErrorMessage(e))
  } finally {
    savingId.value = null
  }
}

function close() {
  emit('close')
}
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: var(--theme-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal {
  width: 560px;
  background: var(--theme-surface);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 20px 40px var(--theme-shadow);
}

.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 18px;
  border-bottom: 1px solid var(--theme-border);
}

.title h2 {
  font-size: 16px;
}

.close {
  background: none;
  border: none;
  cursor: pointer;
}

.sources {
  display: flex;
  gap: 6px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--theme-border);
}

.source {
  padding: 6px 12px;
  border-radius: 999px;
  border: none;
  background: var(--theme-surface-muted);
  cursor: pointer;
}

.source.active {
  background: var(--theme-action);
  color: var(--theme-on-action);
}

.content {
  padding: 16px;
}

.search-box {
  display: flex;
  gap: 8px;
}

.search-box input {
  flex: 1;
  padding: 8px 10px;
  border: 1px solid var(--theme-border-strong);
  border-radius: 6px;
}

.search-btn,
.add-btn {
  padding: 8px 14px;
  border: none;
  border-radius: 6px;
  background: var(--theme-action);
  color: var(--theme-on-action);
  cursor: pointer;
}

.search-btn:disabled,
.add-btn:disabled {
  opacity: .45;
}

.search-btn:disabled {
  cursor: not-allowed;
}

.add-btn:disabled {
  cursor: default;
}

.result-placeholder {
  min-height: 120px;
  margin-top: 14px;
  max-height: 380px;
  border: 1px dashed var(--theme-border-strong);
  border-radius: 8px;
  overflow-y: auto;
  padding: 14px;
  background-color: var(--theme-field);
}
.result-placeholder::-webkit-scrollbar {
  width: 4px;
}
.result-placeholder::-webkit-scrollbar-thumb {
  background: var(--theme-border-strong);
  border-radius: 6px;
}

.empty-state {
  min-height: 120px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  font-size: 14px;
  color: var(--theme-text-muted);
}
.empty-state.error {
  color: var(--theme-danger);
}
/* 单卡片 */
.result-card {
  display: flex;
  align-items: center;
  gap: 20px;
}

.cover {
  width: 110px;
  border-radius: 6px;
}
.cover.small {
  width: 60px;
  border-radius: 4px;
}

.result-message {
  flex: 1;
}

/* 列表 */
.list {
  display: flex;
  flex-direction: column;

}

.list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--theme-border);
}

.list-info {
  flex: 1;
  min-width: 0;
}

.name {
  font-weight: 600;
  color: var(--theme-text);
}

.meta {
  display: flex;
  gap: 10px;
  font-size: 12px;
  color: var(--theme-text-muted);
  margin-top: 6px;
}
</style>
