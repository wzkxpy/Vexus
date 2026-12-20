<template>
  <div v-if="game" class="game-overview">

    <!-- 线路 -->
    <div class="section routes-section">
      <h3>线路
        <span v-if="!routeLoading && !routeError && routeProgress.total" class="route-progress"
          role="progressbar" aria-label="线路完成进度" :aria-valuenow="routeProgress.completed"
          :aria-valuemax="routeProgress.total" :title="`已完成 ${routeProgress.completed} 条，共 ${routeProgress.total} 条`">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke-width="2.75" aria-hidden="true">
            <circle cx="7.5" cy="7.5" r="6" stroke="var(--theme-border)" />
            <circle v-if="routeProgress.completed" cx="7.5" cy="7.5" r="6" stroke="var(--theme-accent)" stroke-opacity="0.75" stroke-linecap="round"
              transform="rotate(-90 7.5 7.5)" pathLength="1" :stroke-dasharray="`${routeProgress.completed / routeProgress.total} 1`" />
          </svg>
        </span>
      </h3>
      <button class="edit-btn" aria-label="编辑线路" title="编辑线路" :disabled="routeLoading || !!routeError" @click="uiStore.activeModal = 'route-editor'"><Pencil :size="12" /></button>
      <div v-if="routeLoading" class="route-message">正在加载线路…</div>
      <div v-else-if="routeError" class="route-message error">{{ routeError }}</div>
      <RouteTree v-else :routes="gameRoutes" :tree="routeTree" :update-status="routeStore.updateRouteStatus" />
    </div>

    <!-- 角色 -->
    <div class="section characters-section">
      <h3>角色</h3>
      <button class="edit-btn" aria-label="编辑角色" title="编辑" @click="uiStore.activeModal = 'character-sort'"><Pencil :size="12" /></button>
      <p v-if="!game.characters?.length" class="section-empty">暂无角色</p>
      <div v-else class="character-grid">
        <div
          class="character-card"
          v-for="c in game.characters"
          :key="c.name"
        >
          <img
            :src="c.avatarPath || defaultCharacterAvatar"
            :alt="c.name"
            class="character-avatar"
            draggable="false"
            @error="handleAvatarError"
          />

          <div class="character-info">
            <div class="character-name">{{ c.name }}</div>
            <div class="character-va">{{ c.voiceActor }}</div>
          </div>

        </div>
      </div>
    </div>
    
    <!-- 基础信息 -->
    <div class="section basic-section">
      <h3>基础信息</h3>
      <button class="edit-btn" aria-label="编辑基础信息" title="编辑" @click="openEdit('basicInfo')"><Pencil :size="12" /></button>
      <div class="info-grid">
        <div v-if="game.basicInfo?.developer">
          <span class="label">开发：</span>{{ game.basicInfo.developer }}
        </div>
        <div v-if="game.basicInfo?.publisher">
          <span class="label">发行：</span>{{ game.basicInfo.publisher }}
        </div>
        <div v-if="game.basicInfo?.releaseDate">
          <span class="label">发售日：</span>{{ game.basicInfo.releaseDate }}
        </div>
        <div v-if="game.basicInfo?.estimatedTime">
          <span class="label">预计时长：</span>{{ game.basicInfo.estimatedTime }}
        </div>
      </div>
    </div>

    <!-- Staff -->
    <div class="section staff-section" v-if="game.staff">
      <h3>制作人员</h3>
      <button class="edit-btn" aria-label="编辑制作人员" title="编辑" @click="openEdit('staff')"><Pencil :size="12" /></button>
      <div class="info-grid">
        <div v-if="game.staff.planner"><span class="label">企划：</span>{{ game.staff.planner }}</div>
        <div v-if="game.staff.scenario"><span class="label">剧本：</span>{{ game.staff.scenario }}</div>
        <div v-if="game.staff.artist"><span class="label">原画：</span>{{ game.staff.artist }}</div>
        <div v-if="game.staff.music"><span class="label">音乐：</span>{{ game.staff.music }}</div>
      </div>
    </div>

    <!-- 标签 -->
    <div class="section tags-section">
      <h3>游戏标签</h3>
      <button class="edit-btn" aria-label="编辑标签" title="编辑" @click="openEdit('tags')"><Pencil :size="12" /></button>
      <p v-if="!game.tags?.length" class="section-empty">暂无标签</p>
      <div v-else class="tags">
        <span v-for="tag in game.tags" :key="tag" class="tag">
          {{ tag }}
        </span>
      </div>
    </div>

    <!-- 游戏简介 -->
    <div class="section description">
      <h3>故事简介</h3>
      <button class="edit-btn" aria-label="编辑游戏简介" title="编辑" @click="openEdit('description')"><Pencil :size="12" /></button>
      <p>{{ game.description || '暂无介绍内容。' }}</p>
    </div>
    
  </div>

  <CharacterSortModal
    v-if="uiStore.activeModal === 'character-sort' && game?.characters"
    :game-id="game.id"
    :characters="game.characters"
    @close="uiStore.activeModal = null"
  />

  <RouteEditorModal
    :key="gameId"
    :title="game.originalTitle"
    v-if="uiStore.activeModal === 'route-editor' && game"
    :game-id="game.id"
    :routes="gameRoutes"
    :tree="routeTree"
    @close="uiStore.activeModal = null"
  />
</template>

<script setup lang="ts">
import type { GameEditType } from '../gameEditForm'
import { useGameStore } from '@/renderer/stores/game.store'
import { computed, defineAsyncComponent, onBeforeUnmount, watch } from 'vue';
import { treeRouteIds } from '@/shared/routeTree'
import { Pencil } from '@lucide/vue'
import CharacterSortModal from '../CharacterSortModal.vue'
import { useRoute } from 'vue-router'
import { useUIStore } from '@/renderer/stores/ui.store';
import defaultCharacterAvatar from '@/renderer/assets/images/akarin.webp'
import { useRouteStore } from '@/renderer/stores/route.store'
import RouteTree from '../routes/RouteTree.vue'

const RouteEditorModal = defineAsyncComponent(() => import('../routes/RouteEditorModal.vue'))

const route = useRoute()
const gameStore = useGameStore()
const game = computed(() => {
  const id = route.params.id as string
  return gameStore.getGameById(id)
})
const uiStore = useUIStore()
// 弹窗随标签页卸载，同步清除全局状态，避免切回后重新弹出。
onBeforeUnmount(() => {
  if (uiStore.activeModal === 'route-editor' || uiStore.activeModal === 'character-sort') {
    uiStore.activeModal = null
  }
})
const routeStore = useRouteStore()
const gameId = computed(() => route.params.id as string)
const gameRoutes = computed(() => routeStore.getGameRoutes(gameId.value))
const routeTree = computed(() => routeStore.getGameTree(gameId.value))
const routeProgress = computed(() => {
  // 旧存档可能有未放入线路图的记录，进度与画布上的线路保持一致。
  const ids = treeRouteIds(routeTree.value)
  const visible = gameRoutes.value.filter(route => ids.has(route.id))
  return { completed: visible.filter(route => route.status === 'Completed').length, total: visible.length }
})
const routeLoading = computed(() => routeStore.loadingByGame[gameId.value] ?? false)
const routeError = computed(() => routeStore.errorByGame[gameId.value] ?? null)
watch(gameId, id => {
  if (id) void routeStore.loadGameRoutes(id)
}, { immediate: true })

// 路径为空或本地头像文件丢失时，统一回退到应用内置头像。
const handleAvatarError = (event: Event) => {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.fallbackApplied) return

  image.dataset.fallbackApplied = 'true'
  image.src = defaultCharacterAvatar
}

// 编辑模式
const openEdit = (type: GameEditType) => {
  uiStore.activeModal = 'edit-' + type
}
</script>

<style scoped>
/* ===== 概览网格 ===== */
.game-overview {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding-bottom: 24px;
  gap: 16px;
}

.section {
  position: relative;
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--theme-border);
  border-radius: 14px;
  background: var(--theme-surface-glass);
  box-shadow: 0 7px 25px var(--theme-shadow);
}

.routes-section,
.characters-section,
.tags-section,
.description {
  grid-column: 1 / -1;
}

.routes-section { min-height: 180px; }
.routes-section h3 { display: flex; align-items: center; gap: 6px; }
/* 中文字形的视觉中心略低于行框中心。 */
.route-progress { display: inline-flex; transform: translateY(1px); }
.route-message { display: grid; min-height: 116px; place-items: center; color: var(--theme-text-muted); font-size: 13px; }
.route-message.error { color: var(--theme-danger); }
.section-empty { margin: 0; color: var(--theme-text-muted); font-size: 13px; }

.section h3 {
  margin: 0 0 12px;
  color: var(--theme-text);
  font-size: 15px;
  font-weight: 600;
}

/* 基础信息与制作人员卡片内部保持单列。 */
.basic-section .info-grid,
.staff-section .info-grid {
  grid-template-columns: 1fr;
}

/* ===== 编辑按钮 ===== */
.edit-btn {
  position: absolute;
  top: 16px;
  right: 17px;
  display: grid;
  place-items: center;
  width: 25px;
  height: 25px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  color: var(--theme-text-muted);
  background: var(--theme-surface-muted);
  font-size: 14px;
  cursor: pointer;
  transition: 0.2s ease;
}

.edit-btn:hover:not(:disabled) {
  color: var(--theme-accent);
  background: var(--theme-accent-soft);
}

.edit-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

/* ===== 角色 ===== */
.character-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 20px 20px;
}

.character-card {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 12px;
}

.character-avatar {
  flex-shrink: 0;
  width: 60px;
  height: 60px;
  border-radius: 10px;
  object-fit: cover;
  -webkit-user-drag: none;
}

.character-info {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
}

.character-name {
  overflow: hidden;
  color: var(--theme-text);
  font-size: 14px;
  font-weight: 550;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.character-va {
  overflow: hidden;
  margin-top: 3px;
  color: var(--theme-text-muted);
  font-size: 12px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ===== 基础信息与制作人员 ===== */
.info-grid {
  display: grid;
  gap: 13px 20px;
  color: var(--theme-text-secondary);
  font-size: 15px;
}

.label {
  margin-right: 6px;
  color: var(--theme-text-muted);
  font-weight: 400;
}

/* ===== Tag ===== */
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.tag {
  padding: 5px 10px;
  border-radius: 999px;
  color: var(--theme-accent);
  background: var(--theme-accent-soft);
  font-size: 13px;
  font-weight: 450;
}

/* ===== 游戏简介 ===== */
.description p {
  margin: 0;
  color: var(--theme-text-secondary);
  font-size: 15px;
  line-height: 1.85;
  white-space: pre-wrap;
}

/* ===== 窄窗口适配 ===== */
@media (max-width: 760px) {
  .game-overview {
    grid-template-columns: 1fr;
  }

  .routes-section,
  .characters-section,
  .tags-section,
  .description {
    grid-column: auto;
  }
}
</style>
