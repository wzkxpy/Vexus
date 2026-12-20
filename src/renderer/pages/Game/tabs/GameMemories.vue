<template>
  <section class="memories">
    <header v-if="store.items.length">
      <span>{{ store.items.length }} 张回忆</span>
      <select v-model="aspectRatio" aria-label="游戏画面比例" :disabled="savingRatio">
        <option value="16:9">16 : 9</option>
        <option value="4:3">4 : 3</option>
      </select>
      <button class="add" @click="open(undefined, true)"><Plus :size="16" />添加回忆</button>
    </header>
    <p v-if="ratioError" role="alert">画面比例保存失败，请重新选择。</p>
    <p v-if="store.error || routes.errorByGame[gameId]" role="alert">
      {{ store.error || routes.errorByGame[gameId] }} <button @click="reload">重试</button>
    </p>
    <div v-if="store.items.length" class="grid" :class="{ classic: aspectRatio === '4:3' }">
      <article v-for="item in store.items" :key="item.id">
        <button class="card" @click="open(item)">
          <span class="image">
            <img v-if="!missing.has(item.imagePath)" :key="item.imagePath"
              :src="item.imagePath + '?thumb'" draggable="false" loading="lazy"
              alt="查看回忆" @error="fallbackImage($event, item.imagePath)" />
            <span v-else>图片不可用</span>
          </span>
          <span v-if="item.note" class="note">{{ item.note }}</span>
          <span class="caption">{{ formatDate(item.capturedAt) }}
            <MemoryRoute v-if="item.routeId" :route="byId.get(item.routeId)" />
          </span>
        </button>
        <button class="edit" aria-label="编辑回忆" title="编辑回忆" @click="open(item, true)">
          <Pencil :size="15" />
        </button>
      </article>
    </div>
    <div v-else-if="store.loading" class="empty">正在加载回忆…</div>
    <div v-else-if="!store.error" class="empty">
      <Images :size="38" :stroke-width="1.4" />
      <strong>还没有留下回忆</strong>
      <span v-if="hotkey">游玩时按 <kbd>{{ hotkey }}</kbd> 或点击贴边小窗的相机按钮截图</span>
      <span v-else>游玩时可点击贴边小窗的相机按钮截图，或添加已有的游戏图片</span>
      <button class="add" @click="open(undefined, true)"><Plus :size="16" />添加回忆</button>
    </div>
    <MemoryModal v-if="modal" :game-id="gameId" :initial-id="modal.id" :edit="modal.edit"
      :aspect-ratio="aspectRatio" :routes="routes.getGameRoutes(gameId)" @close="modal = null" />
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { Images, Pencil, Plus } from '@lucide/vue'
import type { Memory } from '@/shared/types/memory'
import type { Game } from '@/shared/types/game'
import { useGameStore } from '@/renderer/stores/game.store'
import MemoryRoute from '../MemoryRoute.vue'
import { useMemoryStore } from '@/renderer/stores/memory.store'
import { useRouteStore } from '@/renderer/stores/route.store'
import { useSettingsStore } from '@/renderer/stores/settings.store'
import MemoryModal from '../MemoryModal.vue'

const { gameId } = defineProps<{ gameId: string }>()
const games = useGameStore()
const aspectRatio = computed<Game['aspectRatio']>({
  get: () => games.getGameById(gameId)?.aspectRatio ?? '16:9',
  set: setRatio
})
const savingRatio = ref(false)
const ratioError = ref(false)

async function setRatio(ratio: Game['aspectRatio']) {
  if (savingRatio.value || ratio === aspectRatio.value) return
  savingRatio.value = true
  ratioError.value = false
  try {
    await games.updateGame(gameId, { aspectRatio: ratio })
  } catch {
    ratioError.value = true
  } finally {
    savingRatio.value = false
  }
}

const store = useMemoryStore()
const routes = useRouteStore()
const settings = useSettingsStore()
const hotkey = computed(() => settings.settings?.screenshotHotkey)
const byId = computed(() => new Map(routes.getGameRoutes(gameId).map(route => [route.id, route])))
const missing = reactive(new Set<string>())
function fallbackImage(event: Event, original: string) {
  const image = event.target as HTMLImageElement
  if (image.getAttribute('src') === original) missing.add(original)
  else image.src = original
}
const modal = ref<{ id?: string, edit: boolean } | null>(null)
const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
function formatDate(time: number) { return date.format(time).replace(/\//g, '.') }
function open(item?: Memory, edit = false) { modal.value = { id: item?.id, edit } }
function reload() {
  void store.load(gameId)
  void routes.loadGameRoutes(gameId)
}
reload()
const unsubscribe = window.memoryAPI.onCapture(id => { if (id === gameId) void store.load(id) })
onBeforeUnmount(unsubscribe)
</script>

<style scoped>
.memories { container-type: inline-size; color: var(--theme-text-secondary); font-size: 14px; }
header, .add, .empty, .image, .edit { display: flex; align-items: center; justify-content: center; }
header { gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
header > span { margin-right: auto; }
button { border: 0; color: inherit; background: none; cursor: pointer; padding: 0; font: inherit; }
select { width: 88px; padding: 7px 10px; color: inherit; font-size: 13px;
  background: var(--theme-surface); border: 1px solid var(--theme-border); border-radius: 9px; }
select:disabled { cursor: progress; opacity: .7; }
.add { gap: 5px; padding: 7px 12px; background: var(--theme-surface); color: var(--theme-text-secondary);
  border: 1px solid var(--theme-border); border-radius: 9px; font-size: 13px; }
.add:hover { background: var(--theme-accent-soft); color: var(--theme-accent); }
.empty { min-height: 260px; flex-direction: column; gap: 12px; text-align: center; line-height: 1.8; }
strong { color: var(--theme-text); font-size: 17px; }
kbd { background: var(--theme-surface-muted); padding: 3px 6px; border: 1px solid var(--theme-border); border-radius: 5px; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px 18px; }
article { position: relative; }
.card { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; text-align: left; }
.image { position: relative; aspect-ratio: 16/9; overflow: hidden; border-radius: 12px; background: var(--theme-surface-muted); }
.classic .image { aspect-ratio: 4/3; }
@media (prefers-reduced-motion: no-preference) { .image { transition: aspect-ratio .2s; } }
img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; transition: transform .2s; }
article:hover .image img { transform: scale(1.035); }
.edit { position: absolute; top: 8px; right: 8px; background: #111b; color: white; width: 30px; height: 30px; border-radius: 50%; opacity: 0; }
/* 弹窗关闭会把焦点还给卡片，只有键盘聚焦编辑按钮本身时才保留图标。 */
article:hover .edit, .edit:focus-visible { opacity: 1; }
.note { color: var(--theme-text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; line-height: 1.5; }
.caption { display: flex; gap: 10px; color: var(--theme-text-muted); font-size: 12px; white-space: nowrap; }
@container (max-width: 680px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (max-width: 400px) { .grid { grid-template-columns: minmax(0, 1fr); } }
/* 4:3 缩略图较高，提前切到四列，使默认窗口下两种比例的行高接近。 */
@container (min-width: 820px) { .grid.classic { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@container (min-width: 1180px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
</style>
