<template>
  <Teleport to="body">
    <div class="overlay" :class="{ maximized }">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="route-editor-title">
        <header>
          <h3 id="route-editor-title">{{ preview ? '对比在线线路' : '编辑线路' }}</h3>
          <button :title="maximized ? '还原' : '最大化'" @click="maximized = !maximized">
            <Minimize2 v-if="maximized" :size="16" /><Maximize2 v-else :size="16" />
          </button>
          <button aria-label="关闭" :disabled="saving" @click="preview ? preview = null : emit('close')"><X :size="17" /></button>
        </header>
        <RouteComparison v-if="preview" :title="title" :routes="draftRoutes" :tree="draftTree" :online="preview"
          :running="running" :has-local="!!routes.length" @cancel="preview = null" @apply="applyPreview" />
        <div v-show="!preview" class="workspace" :inert="saving || fetching">
          <div class="toolbar" @pointerdown="edgeMenu = undefined">
            <template v-if="picking">
              <strong>选择前置线路</strong>
              <span class="summary">{{ selected?.name || '未命名线路' }} · 已选 {{ selected?.lockCondition?.preRouteIds.length ?? 0 }} 条</span>
            </template>
            <template v-else>
              <div class="tool-group" role="group" aria-label="编辑历史">
                <button title="撤销" :disabled="!history.canUndo.value" @click="restore(-1)"><Undo2 :size="16" /></button>
                <button title="重做" :disabled="!history.canRedo.value" @click="restore(1)"><Redo2 :size="16" /></button>
              </div>
              <div class="tool-group" role="group" aria-label="布局">
                <button title="自动整理" :disabled="!routeNodes.length" @click="autoArrange"><Network :size="15" /><span>自动整理</span></button>
              </div>
              <div class="tool-group community-tools" role="group" aria-label="在线线路">
                <button class="fetch-online" :disabled="fetching" @click="fetchOnline">
                  <CloudDownload :size="16" />{{ fetching ? '获取中…' : '获取在线线路' }}
                </button>
                <button class="contribute" :disabled="!community.account || !draftRoutes.length" @click="openContribution"
                  :title="!community.account ? '请先在设置 → VexusDB 登录' : !draftRoutes.length ? '请先创建线路' : '以 ' + community.account.name + ' 的身份投稿'">
                  <CloudUpload :size="16" />贡献线路<Lock v-if="!community.account" :size="12" />
                </button>
              </div>
            </template>
            <div class="tool-group zoom" role="group" aria-label="缩放">
              <button title="缩小" @click="zoomOut">−</button>
              <button title="重置缩放" @click="resetZoom">{{ Math.round(scale * 100) }}%</button>
              <button title="放大" @click="zoomIn">+</button>
            </div>
          </div>

          <div class="body">
            <div class="canvas-column">
              <div class="tree-scroll" @click="clearSelection" @dblclick="createRootAt" @scroll="edgeMenu = undefined">
                <div v-if="!routeNodes.length" class="canvas-empty">
                  <Network :size="30" />
                  <strong>双击空白处创建线路</strong>
                </div>
                <div class="tree-zoom" :style="{ width: canvasLayout.width * scale + 'px', height: canvasLayout.height * scale + 'px' }">
                  <div class="tree-canvas" ref="canvasElement" :style="{ transform: 'scale(' + scale + ')', '--node-padding': canvasLayout.padding + 'px' }">
                    <svg class="edge-layer" :width="canvasLayout.width" :height="canvasLayout.height">
                      <defs>
                        <marker :id="dependencyMarker" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto">
                          <polygon points="0,0 10,5 0,10" fill="var(--theme-focus)" />
                        </marker>
                      </defs>
                      <path class="wire" :d="wirePath" :opacity="dependencies.length ? .35 : 1" />
                      <g v-if="!picking">
                        <path v-for="edge in canvasLayout.edges" :key="edge.to.id" class="edge-hit"
                          :d="routeTreeEdgePath(edge)" @click.stop="showEdge(edge, $event)" @dblclick.stop>
                          <title>点击插入线路、分叉点或断开连接</title>
                        </path>
                      </g>
                      <path v-for="wire in dependencies" :key="`halo-${wire.id}`" class="dependency-halo" :d="wire.path" />
                      <path v-for="wire in dependencies" :key="`dep-${wire.id}`" class="dependency" :d="wire.path"
                        :marker-end="wire.arrow ? `url(#${dependencyMarker})` : undefined" />
                    </svg>
                    <div v-for="node in canvasLayout.nodes" :key="node.id"
                      :data-point="node.id"
                      :class="[node.isFork ? 'editor-fork' : 'editor-node', {
                        selected: selectedNode?.id === node.id, dragging: dragState?.pointId === node.id,
                        'drop-parent': dragParentTargetId === node.id,
                        prerequisite: picking && node.route && selected?.lockCondition?.preRouteIds.includes(node.route.id),
                        blocked: picking && node.id !== selectedNode?.id && (!node.route || blocked.has(node.route.id))
                      }]"
                      :style="{ left: node.x + 'px', top: node.y + 'px', width: node.width + 'px', height: node.height + 'px', '--route-color': nodeColor(node) }"
                      @pointerdown="startNodeDrag(node, $event)" @click.stop @dblclick.stop="rename(node)">
                      <span v-if="node.isFork" class="fork-diamond"></span>
                      <template v-else-if="node.route">
                        <input v-if="editing === node.route.id" v-model="node.route.name" maxlength="80" class="inline-name"
                          aria-label="重命名线路" @pointerdown.stop @dblclick.stop @blur="editing = ''" />
                        <div v-else class="editor-node-copy">
                          <strong><span v-for="(line, index) in node.nameLines" :key="index">{{ line }}</span></strong>
                          <small>{{ routeTypeLabel(node.route.type) }}</small>
                        </div>
                      </template>
                      <template v-if="selectedNode?.id === node.id">
                        <button v-if="picking" class="node-action finish-picking primary" title="完成" aria-label="完成前置线路选择"
                          @pointerdown.stop @dblclick.stop @click.stop="setPicking(false)">
                          <Check :size="14" :stroke-width="2.5" />
                        </button>
                        <button v-else class="node-action child" title="添加子线路" @pointerdown.stop @dblclick.stop @click.stop="addRoute(node)">
                          <Plus :size="14" />
                        </button>
                      </template>
                    </div>
                  </div>
                </div>
              </div>
              <div v-if="notice" class="canvas-notice" :class="notice.kind">
                <span :role="notice.kind === 'fetch-error' ? 'alert' : 'status'" :title="notice.text">{{ notice.text }}</span>
                <button v-if="notice.kind === 'delete-notice'" :disabled="!history.canUndo.value" @click="restore(-1)"><Undo2 :size="14" />撤销</button>
                <button aria-label="关闭提示" @click="dismissNotice"><X :size="15" /></button>
              </div>
              <div v-if="edgeMenu" class="edge-menu" :style="edgeMenu.style">
                <button @click="addRoute(edgeMenu.edge.from, undefined, edgeMenu.edge)">插入线路</button>
                <button @click="insertFork(edgeMenu.edge)">插入分叉点</button>
                <button @click="disconnect(edgeMenu.edge)">断开连接</button>
              </div>
            </div>
            <aside v-if="!picking && (selected || selectedNode)" :key="selectedId || forkId">
              <header>
                <h4><span v-if="selected" class="route-mark" :style="{ background: selected.color }"></span>{{ selected ? '线路属性' : '分叉点' }}</h4>
                <button title="收起属性" @click="clearSelection"><X :size="16" /></button>
              </header>
              <template v-if="selected">
                <div class="fields">
                  <label>名称<input ref="nameInput" v-model="selected.name" class="name-input" aria-label="线路名称" maxlength="80" placeholder="输入线路名称" @input="errorMessage = ''" /></label>
                  <label>类型
                    <select v-model="selected.type" aria-label="线路类型" @change="handleTypeChange(selected)">
                      <option v-for="option in ROUTE_TYPE_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                  </label>
                  <div class="color-row">
                    颜色
                    <div class="colors" role="group" aria-label="线路颜色">
                      <button v-for="color in palette" :key="color" :title="color" :aria-pressed="selected.color.toLowerCase() === color"
                        :style="{ background: color }" @click="selected.color = color"></button>
                      <label class="custom-color" title="自定义线路颜色"
                        :style="isCustomColor ? { outline: '2px solid ' + selected.color, outlineOffset: '1px' } : undefined">
                        <Plus :size="12" />
                        <input v-model="selected.color" type="color" aria-label="自定义线路颜色" />
                      </label>
                    </div>
                  </div>
                  <label class="description">描述<textarea v-model="selected.description" aria-label="线路描述" rows="2" placeholder="添加描述（可选）"></textarea></label>
                  <section v-if="selected.type !== 'common'">
                    <header><h4><Lock :size="14" />剧情锁</h4>
                      <button v-if="canResetLock(selected)" @click="resetLock(selected)">重新上锁</button>
                      <button v-if="selected.lockCondition" @click="selected.lockCondition = null">清除</button>
                    </header>
                    <div v-if="prerequisiteTags.length" class="lock-row">
                      解锁条件
                      <div class="lock-mode" role="radiogroup" aria-label="解锁条件">
                        <label v-for="mode in lockOptions" :key="mode.value">
                          <input type="radio" name="lock-mode" :value="mode.value"
                            :checked="(selected.lockCondition?.mode ?? lockModes[selected.id] ?? 'all') === mode.value"
                            @change="setLockMode(selected, mode.value)" />
                          <span>{{ mode.label }}</span>
                        </label>
                      </div>
                    </div>
                    <div class="lock-row">
                      前置线路
                      <button class="pick" :title="hasCandidates ? '从画布选择前置线路' : '暂无可选前置线路'" :disabled="!hasCandidates" @click="setPicking(true)">
                        <Plus :size="13" />添加
                      </button>
                    </div>
                    <ul v-if="prerequisiteTags.length" class="prerequisite-tags" aria-label="已选前置线路">
                      <li v-for="tag in prerequisiteTags" :key="tag.id">
                        <span>{{ tag.name }}</span>
                        <button type="button" :aria-label="`移除前置线路：${tag.name}`" title="移除前置线路"
                          @click="togglePrerequisite(selected, tag.id)">
                          <X :size="12" aria-hidden="true" />
                        </button>
                      </li>
                    </ul>
                  </section>
                </div>
                <div class="actions">
                  <button class="danger" @click="removeRoute(selected)"><Trash2 :size="14" />删除线路</button>
                </div>
              </template>
              <template v-else-if="selectedNode">
                <button @click="addRoute(selectedNode)">添加子线路</button>
                <button @click="removeFork(selectedNode)">移除分叉点</button>
              </template>
            </aside>
          </div>
        </div>
        <RouteContributionDialog v-if="contributing" :title="title" :game-id="gameId" :routes="draftRoutes.map(copyRoute)"
          :tree="draftTree" @close="contributing = false" @submitted="submitted" />
        <p v-if="!preview && errorMessage" role="alert" class="error-message">{{ errorMessage }}</p>
        <footer v-if="!preview">
          <span v-if="applied" class="save-impact">已载入在线版本 v{{ applied.revision }}。{{ running ? '退出游戏后可保存。' : routes.length ? '保存后重置线路进度并解除旧关联，游玩记录保留。' : '保存后生效。' }}</span>
          <span v-else-if="removedCount" class="save-impact">保存后将删除 {{ removedCount }} 条线路，关联的游玩记录会保留。</span>
          <span v-else>双击节点重命名 · 拖动节点调整分支 · 点击连线插入分叉点</span>
          <button :disabled="saving" @click="emit('close')">取消</button>
          <button class="primary save-btn" :disabled="saving || fetching || (!!applied && running)" @click="saveRoutes">{{ saving ? '保存中…' : '保存' }}</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId } from 'vue'
import { Check, CloudDownload, CloudUpload, Lock, Maximize2, Minimize2, Network, Plus, Redo2, Undo2, Trash2, X } from '@lucide/vue'
import { communityError, useCommunityStore } from '@/renderer/stores/community.store'
import { useRuntimeStore } from '@/renderer/stores/runtime.store'
import RouteComparison from './RouteComparison.vue'
import RouteContributionDialog from './RouteContributionDialog.vue'
import { getRouteLockState } from '@/shared/routeLocks'
import { getRouteColor, nextRouteColor, ROUTE_COLOR_PALETTE } from '@/shared/routeColors'
import {
  ROUTE_TYPE_OPTIONS,
  type CommunityUpdate,
  type Route,
  type RouteTree,
  type RouteType
} from '@/shared/types'
import { useRouteStore } from '@/renderer/stores/route.store'
import { useSessionStore } from '@/renderer/stores/session.store'
import {
  autoLayoutRouteTree,
  buildRouteLayout,
  findChildSlot,
  measureRouteNode,
  routeTreeEdgePath,
  type RouteLayoutNode,
  type RouteTreeEdge
} from './routeTree'
import {
  addForkOnEdge,
  addRootRoute,
  addRouteAsChild,
  cloneTree,
  createRoutePoint,
  disconnectPoint,
  findPointContext,
  movePoint,
  movePointSubtree,
  movePointTo,
  pointSubtreeIds,
  removePoint,
  removeRouteFromTree
} from './routeEditorModel'

import { useRouteHistory } from './useRouteHistory'
import { buildDependencyBus } from './routeDependencyPath'

const props = defineProps<{ gameId: string; title: string; routes: Route[]; tree: RouteTree }>()
const emit = defineEmits<{ close: [] }>()
const routeStore = useRouteStore()
const sessionStore = useSessionStore()
const routeColor = getRouteColor
const palette = ROUTE_COLOR_PALETTE.slice(0, 7)

// 嵌套条件也必须复制，取消编辑不能修改 store 中的原始数据。
const copyRoute = (route: Route): Route => ({
  ...route,
  lockCondition: route.type !== 'common' && route.lockCondition?.preRouteIds.length ? {
    mode: route.lockCondition.mode,
    unlocked: route.lockCondition.unlocked,
    preRouteIds: [...route.lockCondition.preRouteIds]
  } : null
})

const draftRoutes = ref<Route[]>(props.routes.map(copyRoute))
const draftTree = ref<RouteTree>(cloneTree(props.tree))
const community = useCommunityStore()
const runtime = useRuntimeStore()
const running = computed(() => runtime.isGameRunning(props.gameId))
const preview = shallowRef<CommunityUpdate | null>(null)
const applied = shallowRef<Pick<CommunityUpdate, 'source' | 'revision'> | null>(null)
const fetching = ref(false)
const contributing = ref(false)
type NoticeKind = 'delete-notice' | 'receipt' | 'fetch-error'
const notice = ref<{ kind: NoticeKind; text: string } | null>(null)
let noticeTimer: number | undefined
function dismissNotice() {
  window.clearTimeout(noticeTimer)
  notice.value = null
}
function showNotice(kind: NoticeKind, text: string) {
  dismissNotice()
  notice.value = { kind, text }
  noticeTimer = window.setTimeout(dismissNotice, 5000)
}
onBeforeUnmount(dismissNotice)
onMounted(() => community.sync())

async function fetchOnline() {
  if (fetching.value || saving.value) return
  fetching.value = true
  dismissNotice()
  errorMessage.value = ''
  try {
    preview.value = await window.databaseAPI.previewCommunityRoutes(props.gameId)
  } catch (cause) {
    showNotice('fetch-error', communityError(cause))
  } finally {
    fetching.value = false
  }
}

function applyPreview() {
  if (!preview.value || running.value) return
  const { routes, tree, source, revision } = preview.value
  history.endInputGroup()
  clearSelection()
  draftRoutes.value = routes
  draftTree.value = tree
  resetLockIds.value = []
  lockModes.value = {}
  applied.value = { source, revision }
  preview.value = null
  resetZoom()
  nextTick(() => canvasElement.value?.closest('.tree-scroll')?.scrollTo(0, 0))
}

function openContribution() {
  if (!community.account || !draftRoutes.value.length) return
  dismissNotice()
  errorMessage.value = ''
  const invalid = draftRoutes.value.find(route => !route.name.trim())
  if (invalid) {
    choose(invalid)
    reveal()
    errorMessage.value = '投稿前请填写每条线路的名称。'
    return
  }
  contributing.value = true
}

function submitted(id: number) {
  contributing.value = false
  showNotice('receipt', '投稿 #' + id + ' 已提交，可在设置 → VexusDB 查看审核进度。')
}
const routesById = computed(() => new Map(draftRoutes.value.map(route => [route.id, route])))
const removedCount = computed(() => props.routes.filter(route => !routesById.value.has(route.id)).length)

const routeTypeLabel = (type?: RouteType) =>
  ROUTE_TYPE_OPTIONS.find(option => option.value === type)?.label ?? ''

const selectedId = ref('')
const forkId = ref('')
const editing = ref('')
const picking = ref(false)
const maximized = ref(false)
const nameInput = ref<HTMLInputElement>()
const selected = computed(() => routesById.value.get(selectedId.value))
const prerequisiteTags = computed(() => (selected.value?.lockCondition?.preRouteIds ?? []).map(id => ({
  id, name: routesById.value.get(id)?.name.trim() || '未命名线路'
})))
const isCustomColor = computed(() => !palette.some(color => color === selected.value?.color.toLowerCase()))
const selectedNode = computed(() => canvasLayout.value.nodes.find(node =>
  node.isFork ? node.id === forkId.value : node.route?.id === selectedId.value))
const hasCandidates = computed(() => draftRoutes.value.some(route => route.id !== selectedId.value && route.type !== 'common'))

// 从目标沿反向依赖查找，所有间接依赖目标的线路都不能作为它的前置。
const blocked = computed(() => {
  const dependents = new Map<string, string[]>()
  const ids = new Set([selectedId.value])
  for (const route of draftRoutes.value) {
    if (route.type === 'common') ids.add(route.id)
    for (const id of route.lockCondition?.preRouteIds ?? []) {
      if (!dependents.has(id)) dependents.set(id, [])
      dependents.get(id)!.push(route.id)
    }
  }
  for (const id of ids) {
    for (const child of dependents.get(id) ?? []) ids.add(child)
  }
  return ids
})
const dependencyMarker = `route-dependency-${useId()}`
const dependencies = computed(() => {
  const to = selectedNode.value
  if (!picking.value || !to) return []
  const ids = new Set(selected.value?.lockCondition?.preRouteIds)
  const edges = routeNodes.value.filter(node => node.route && ids.has(node.route.id))
    .map(from => ({ from, to, completed: false }))
  return buildDependencyBus(edges, canvasLayout.value, false).paths
})

const edgeMenu = shallowRef<{ edge: RouteTreeEdge; style: { left: string; top: string } }>()
function clearSelection() {
  if (picking.value) return
  selectedId.value = forkId.value = editing.value = ''
  edgeMenu.value = undefined
}
function choose(route: Route) {
  if (picking.value && selected.value) {
    togglePrerequisite(selected.value, route.id)
    return
  }
  clearSelection()
  selectedId.value = route.id
}
function reveal() {
  nextTick(() => canvasElement.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
function setPicking(active: boolean) {
  picking.value = active
  // 属性面板切换会改变可视宽度，确保节点右侧的操作按钮仍在视口内。
  nextTick(() => canvasElement.value?.querySelector('.selected .node-action')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
function rename(node: RouteLayoutNode) {
  if (!node.route || picking.value) return
  choose(node.route)
  editing.value = node.route.id
  nextTick(() => canvasElement.value?.querySelector<HTMLInputElement>('.inline-name')?.select())
}

function placeRoot(route: Route, position?: { x: number; y: number }) {
  const slot = position ?? { x: 32, y: canvasLayout.value.height + 32 }
  addRootRoute(draftTree.value, route.id, slot.x, slot.y)
  reveal()
}
function addRoute(parent?: RouteLayoutNode, target?: { x: number; y: number }, edge?: RouteTreeEdge) {
  const route: Route = {
    id: crypto.randomUUID(), gameId: props.gameId, name: '', description: null,
    color: nextRouteColor(draftRoutes.value.map(route => route.color)),
    type: !draftRoutes.value.length ? 'common' : parent?.route?.type === 'character' ? 'ending' : 'character',
    lockCondition: null, status: 'NotStarted', playtime: 0
  }
  draftRoutes.value.push(route)
  if (edge) {
    const child = edge.to
    const point = createRoutePoint(crypto.randomUUID(), route.id, child.x, child.y, [child.point])
    edge.from.point.children[edge.childIndex] = point
    movePointSubtree(draftTree.value, child.id, child.x + measureRouteNode(route, measureName).width + 72, child.y)
  } else if (parent) {
    attachChild(parent, route)
  } else placeRoot(route, target)
  choose(route)
  reveal()
  errorMessage.value = ''
  nextTick(() => nameInput.value?.focus())
}
function createRootAt(event: MouseEvent) {
  if (picking.value) return
  const pos = clientToWorld(event.clientX, event.clientY)
  addRoute(undefined, { x: Math.max(0, pos.x - 48), y: Math.max(0, pos.y - 24) })
}
function removeFork(node: RouteLayoutNode) {
  removePoint(draftTree.value, node.id)
  clearSelection()
}
function showEdge(edge: RouteTreeEdge, event: MouseEvent) {
  const bounds = (event.currentTarget as Element).closest('.canvas-column')!.getBoundingClientRect()
  clearSelection()
  edgeMenu.value = { edge, style: {
    left: Math.max(0, Math.min(bounds.width - 135, event.clientX - bounds.left)) + 'px',
    top: Math.max(0, Math.min(bounds.height - 126, event.clientY - bounds.top)) + 'px'
  } }
}
function insertFork(edge: RouteTreeEdge) {
  const { from, to, childIndex } = edge
  clearSelection()
  forkId.value = addForkOnEdge(draftTree.value, from.id, childIndex,
    (from.x + from.width + to.x) / 2 - 10, (from.y + from.height / 2 + to.y + to.height / 2) / 2 - 10) ?? ''
  reveal()
}
function disconnect(edge: RouteTreeEdge) {
  disconnectPoint(draftTree.value, edge.to.id)
  clearSelection()
}

function dismissDeletion() {
  if (notice.value?.kind === 'delete-notice') dismissNotice()
}

const removeRoute = async (route: Route) => {
  dismissDeletion()
  const dependents = draftRoutes.value.filter(item => item.lockCondition?.preRouteIds.includes(route.id))
  if (dependents.length) {
    errorMessage.value = `无法删除：${dependents.map(item => `「${item.name || '未命名线路'}」`).join('、')}仍依赖此线路，请先修改剧情锁条件。`
    return
  }
  history.endInputGroup()
  clearSelection()
  removeRouteFromTree(draftTree.value, route.id)
  draftRoutes.value = draftRoutes.value.filter(item => item.id !== route.id)
  // 已排除被引用的线路，只需清理当前线路的临时设置。
  resetLockIds.value = resetLockIds.value.filter(id => id !== route.id)
  delete lockModes.value[route.id]
  errorMessage.value = ''
  // 等删除快照写入后再展示，后续编辑或撤销会立即使这条提示失效。
  await nextTick()
  showNotice('delete-notice', '已删除线路「' + (route.name.trim() || '未命名线路') + '」')
}

const saving = ref(false)
const resetLockIds = ref<string[]>([])
const prerequisiteStates = computed(() => {
  const latest = new Map(props.routes.map(route => [route.id, route.status]))
  return new Map(draftRoutes.value.map(route => [route.id, { ...route, status: latest.get(route.id) ?? route.status }]))
})
// 已解锁与当前满足条件是两件事；只有条件不满足时重锁才有意义。
const canResetLock = (route: Route) => Boolean(!resetLockIds.value.includes(route.id) && route.lockCondition?.unlocked &&
  !getRouteLockState(route, prerequisiteStates.value)?.conditionsMet)
const resetLock = (route: Route) => {
  if (!canResetLock(route)) return
  resetLockIds.value.push(route.id)
}
const errorMessage = ref('')
// 模式属于未保存草稿；未选前置时更改模式不应创建剧情锁。
const lockModes = ref<Record<string, 'all' | 'any'>>({})
const lockOptions = [{ value: 'all', label: '全部满足' }, { value: 'any', label: '任一满足' }] as const
const setLockMode = (route: Route, mode: 'all' | 'any') => {
  lockModes.value[route.id] = mode
  if (route.lockCondition) route.lockCondition.mode = mode
  errorMessage.value = ''
}
const togglePrerequisite = (route: Route, id: string) => {
  if (blocked.value.has(id)) return
  const mode = route.lockCondition?.mode ?? lockModes.value[route.id] ?? 'all'
  const ids = new Set(route.lockCondition?.preRouteIds ?? [])
  if (!ids.has(id)) ids.add(id)
  else ids.delete(id)
  lockModes.value[route.id] = mode
  route.lockCondition = ids.size ? { mode, preRouteIds: [...ids], unlocked: route.lockCondition?.unlocked ?? false } : null
  errorMessage.value = ''
}
const handleTypeChange = (route: Route) => {
  if (route.type === 'common') route.lockCondition = null
  cleanPrerequisites()
  errorMessage.value = ''
}
const cleanPrerequisites = () => {
  draftRoutes.value.forEach(route => {
    const condition = route.lockCondition
    if (!condition) return
    const valid = condition.preRouteIds.filter(id => {
      const prerequisite = routesById.value.get(id)
      return prerequisite && id !== route.id && prerequisite.type !== 'common'
    })
    if (valid.length !== condition.preRouteIds.length) condition.preRouteIds = valid
    if (!condition.preRouteIds.length) {
      lockModes.value[route.id] = condition.mode
      route.lockCondition = null
    }
  })
  resetLockIds.value = resetLockIds.value.filter(id => {
    const route = routesById.value.get(id)
    return route?.lockCondition && !getRouteLockState(route, prerequisiteStates.value)?.conditionsMet
  })
}

const editorFont = typeof document === 'undefined' ? 'sans-serif' : getComputedStyle(document.documentElement).fontFamily
const textContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
const measureName = (text: string, size: number) => {
  if (!textContext) return Array.from(text).length * size
  textContext.font = `500 ${size}px ${editorFont}`
  return textContext.measureText(text).width
}

const canvasElement = ref<HTMLElement | null>(null)
const canvasLayout = computed(() => buildRouteLayout(draftTree.value, routesById.value, measureName))
const routeNodes = computed(() => canvasLayout.value.nodes.filter(node => !node.isFork))
const wirePath = computed(() => canvasLayout.value.edges.map(routeTreeEdgePath).join(' '))
const nodeColor = (node: RouteLayoutNode) => node.route ? routeColor(node.route) : undefined

const scale = ref(1)
const zoomIn = () => { scale.value = Math.min(2, Math.round((scale.value + 0.1) * 10) / 10) }
const zoomOut = () => { scale.value = Math.max(0.5, Math.round((scale.value - 0.1) * 10) / 10) }
const resetZoom = () => { scale.value = 1 }

const autoArrange = () => {
  if (saving.value || !draftTree.value.roots.length) return
  autoLayoutRouteTree(draftTree.value, routesById.value, measureName)
  errorMessage.value = ''
}

const clientToWorld = (clientX: number, clientY: number) => {
  const canvas = canvasElement.value
  if (!canvas) return { x: 0, y: 0 }
  const rect = canvas.getBoundingClientRect()
  return {
    x: (clientX - rect.left) / scale.value,
    y: (clientY - rect.top) / scale.value
  }
}


function attachChild(node: RouteLayoutNode, route: Route) {
  const size = measureRouteNode(route, measureName)
  const slot = findChildSlot(node, size.width, size.height, canvasLayout.value.nodes)
  const id = addRouteAsChild(draftTree.value, node.id, route.id)
  if (id) movePoint(draftTree.value, id, slot.x, slot.y)
}

const dragState = ref<{
  pointId: string
  parentId: string | null
  startX: number
  startY: number
  originX: number
  originY: number
  moved: boolean
  subtreeIds: Set<string>
} | null>(null)
const dragParentTargetId = ref<string | null>(null)

const findDragTarget = (worldX: number, worldY: number, excludeIds: Set<string>,
  excludeId: string | null = null) => {
  let best: RouteLayoutNode | null = null
  for (const node of canvasLayout.value.nodes) {
    if (excludeIds.has(node.id) || node.id === excludeId) continue
    if (worldX < node.x || worldX > node.x + node.width || worldY < node.y || worldY > node.y + node.height) continue
    if (!best || node.width * node.height < best.width * best.height) best = node
  }
  return best
}

const handleNodeDragMove = (event: PointerEvent) => {
  const state = dragState.value
  if (!state) return
  const dx = (event.clientX - state.startX) / scale.value
  const dy = (event.clientY - state.startY) / scale.value
  // 仅拖动其他节点时收起属性，移动当前节点不打断编辑。
  if (!state.moved) {
    if (Math.hypot(dx, dy) < 3) return
    state.moved = true
    if (selectedNode.value?.id !== state.pointId) clearSelection()
  }
  const world = clientToWorld(event.clientX, event.clientY)
  dragParentTargetId.value = findDragTarget(world.x, world.y, state.subtreeIds, state.parentId)?.id ?? null
  movePoint(draftTree.value, state.pointId, state.originX + dx, state.originY + dy)
}

const handleNodeDragEnd = (event: PointerEvent) => {
  const state = dragState.value
  if (state?.moved) {
    const world = clientToWorld(event.clientX, event.clientY)
    const target = findDragTarget(world.x, world.y, state.subtreeIds, state.parentId)
    if (target && movePointTo(draftTree.value, state.pointId, target.id)) {
      const sourceNode = canvasLayout.value.nodes.find(node => node.id === state.pointId)
      if (sourceNode) {
        const slot = findChildSlot(target, sourceNode.width, sourceNode.height,
          canvasLayout.value.nodes, state.subtreeIds)
        movePointSubtree(draftTree.value, state.pointId, slot.x, slot.y)
      }
    }
  } else if (state) {
    const node = canvasLayout.value.nodes.find(item => item.id === state.pointId)
    if (node?.route) choose(node.route)
    else if (node) {
      clearSelection()
      forkId.value = node.id
    }
    reveal()
  }
  stopNodeDrag()
}

const handleNodeDragCancel = () => stopNodeDrag()

const stopNodeDrag = () => {
  dragState.value = null
  dragParentTargetId.value = null
  window.removeEventListener('pointermove', handleNodeDragMove)
  window.removeEventListener('pointerup', handleNodeDragEnd)
  window.removeEventListener('pointercancel', handleNodeDragCancel)
}

const startNodeDrag = (node: RouteLayoutNode, event: PointerEvent) => {
  if (saving.value || event.button !== 0) return
  edgeMenu.value = undefined
  editing.value = ''
  if (picking.value) {
    if (node.route) choose(node.route)
    return
  }
  const context = findPointContext(draftTree.value, node.id)
  const subtreeIds = context ? pointSubtreeIds(context.point) : new Set<string>([node.id])
  dragState.value = {
    pointId: node.id,
    parentId: context?.parent?.id ?? null,
    startX: event.clientX,
    startY: event.clientY,
    originX: node.x,
    originY: node.y,
    moved: false,
    subtreeIds
  }
  window.addEventListener('pointermove', handleNodeDragMove)
  window.addEventListener('pointerup', handleNodeDragEnd)
  window.addEventListener('pointercancel', handleNodeDragCancel)
}

onBeforeUnmount(stopNodeDrag)
const history = useRouteHistory(() => ({
  routes: draftRoutes.value, tree: draftTree.value, reset: resetLockIds.value, modes: lockModes.value,
  applied: applied.value
}), () => !!dragState.value, dismissDeletion)
function restore(direction: -1 | 1) {
  picking.value = false
  const snapshot = history.step(direction)
  draftRoutes.value = snapshot.routes
  draftTree.value = snapshot.tree
  resetLockIds.value = snapshot.reset
  lockModes.value = snapshot.modes
  applied.value = snapshot.applied
  edgeMenu.value = undefined
  errorMessage.value = ''
  reveal()
}

const saveRoutes = async () => {
  if (saving.value) return
  picking.value = false
  const invalid = draftRoutes.value.find(route => !route.name.trim())
  if (invalid) {
    choose(invalid)
    reveal()
    nextTick(() => nameInput.value?.focus())
    errorMessage.value = '请填写每条线路的名称。'
    return
  }
  cleanPrerequisites()
  saving.value = true
  errorMessage.value = ''
  try {
    await routeStore.saveGameRoutes(
      props.gameId,
      draftRoutes.value.map(copyRoute),
      cloneTree(draftTree.value),
      [...resetLockIds.value],
      applied.value?.source
    )
    // 删除线路会由外键清空记录的 routeId，同步缓存避免继续提交已失效的线路。
    try {
      await sessionStore.refreshGameSessions(props.gameId)
    } catch {
      window.alert('线路已保存，但游玩记录刷新失败，请重新打开游戏详情。')
    }
    emit('close')
  } catch (error) {
    console.error('Failed to save routes:', error)
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes('游戏标识已变化') || message.includes('游戏不存在或正在运行')) {
      errorMessage.value = communityError(error)
      return
    }
    errorMessage.value = message.includes('Missing route in route tree')
      ? '部分线路缺少画布节点，请重新打开编辑器。'
      : message.includes('Circular route prerequisites')
      ? '剧情锁存在循环依赖，请检查前置线路，不能互相等待解锁。'
      : message.includes('Prerequisite route must exist in the same game')
        ? '前置线路不存在，请重新选择剧情锁条件。'
        : message.includes('Route color required')
          ? '请为每条线路选择颜色。'
          : message.includes('Route appears more than once in the route tree')
            ? '同一条线路在树中出现多次。'
            : message.includes('Route tree root must be a route point')
              ? '线路树的根必须是线路节点。'
              : message.includes('Invalid route tree coordinates')
                ? '线路位置数据无效，请重试。'
                : message.includes('Unsupported route tree version')
                  ? '线路树版本不受支持，请重新创建线路树。'
                  : message.includes('Route tree references an unknown route')
                    ? '线路树引用了不存在的线路。'
                    : '保存失败，原有线路未改变，请重试。'
  } finally {
    saving.value = false
  }
}
</script>

<style scoped src="./routeNode.css"></style>
<style scoped>
.overlay { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; background: var(--theme-scrim); }
.modal {
  /* 只缩短画布约 10%，补回标题、工具栏和页脚占用的固定高度。 */
  display: flex; flex-direction: column; box-sizing: border-box; width: 94vw; height: calc(83.7vh + 17px);
  border-radius: 16px; padding: 18px 22px; color: var(--theme-text); font-size: 13px;
  background: var(--theme-surface); box-shadow: 0 24px 70px var(--theme-shadow-strong);
}
.maximized .modal { width: 100vw; height: 100vh; border-radius: 0; }
header, footer, .toolbar, .zoom, .actions, .colors, h4 { display: flex; align-items: center; gap: 8px; }
h3, h4 { margin: 0; }
h3 { font-size: 18px; margin-right: auto; }
h4 { font-size: 14px; margin-right: auto; }
.summary, footer span { flex: 1; color: var(--theme-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 7px 10px;
  border-radius: 7px; background: transparent; color: var(--theme-text-secondary); border: 0;
  font: inherit; cursor: pointer; white-space: nowrap;
}
.modal > header > button { flex: none; width: 32px; height: 32px; padding: 0; }
button:hover:not(:disabled), button.active { background: var(--theme-accent-soft); color: var(--theme-focus); }
button:disabled { opacity: .42; cursor: default; }
button.primary { background: var(--theme-action); color: var(--theme-on-action); }
button.primary:hover:not(:disabled) { background: var(--theme-action); color: var(--theme-on-action); filter: brightness(1.1); }
.error-message { color: var(--theme-danger); }
.error-message { margin: 6px 0; max-height: 10vh; overflow: auto; overflow-wrap: anywhere; }
.workspace, .canvas-column { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.toolbar { margin: 12px 0; flex-wrap: wrap; gap: 4px; }
.tool-group { display: flex; align-items: center; gap: 2px; }
.tool-group + .tool-group::before {
  content: ''; width: 1px; height: 16px; margin: 0 6px; background: var(--theme-border);
}
.toolbar button { height: 30px; padding: 0 9px; }
.zoom { margin-left: auto; gap: 0; font-variant-numeric: tabular-nums; }
.zoom button:first-child, .zoom button:last-child { width: 30px; font-size: 16px; }
.zoom button:nth-child(2) { min-width: 54px; font-size: 12px; }
.body { flex: 1; display: flex; min-height: 0; border: 1px solid var(--theme-border); border-radius: 12px; overflow: hidden; position: relative; }
.canvas-column { position: relative; }
.canvas-notice {
  position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); z-index: 3;
  display: flex; align-items: center; gap: 4px; width: max-content; max-width: calc(100% - 24px); box-sizing: border-box;
  padding: 5px 6px 5px 14px; border: 1px solid var(--theme-border); border-radius: 10px;
  background: var(--theme-surface); box-shadow: 0 4px 16px var(--theme-shadow-strong);
}
.delete-notice span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.receipt span, .fetch-error span { overflow-wrap: anywhere; line-height: 1.5; }
.canvas-notice button { flex: none; color: var(--theme-focus); }
.tree-scroll { flex: 1; min-height: 0; position: relative; overflow: auto;
  background-color: var(--theme-field);
  background-image: radial-gradient(color-mix(in srgb, var(--theme-border) 55%, transparent) 1px, transparent 1px);
  background-size: 20px 20px; background-attachment: local; }
.canvas-empty { pointer-events: none; position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; color: var(--theme-text-muted); }
.canvas-empty strong { font-size: 15px; color: var(--theme-text-secondary); }
.tree-zoom { position: relative; overflow: clip; }
.tree-canvas { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.edge-layer { position: absolute; inset: 0; overflow: visible; pointer-events: none; fill: none; }
.edge-hit { stroke: transparent; stroke-width: 16; pointer-events: stroke; cursor: pointer; }
.edge-hit:hover { stroke: var(--theme-focus); stroke-opacity: .25; }
.dependency-halo { stroke: var(--theme-surface); stroke-width: 5; }
.dependency { stroke: var(--theme-focus); stroke-width: 2; stroke-dasharray: 5 5; stroke-linecap: round; }
.edge-menu { position: absolute; display: grid; padding: 6px; background: var(--theme-surface); border-radius: 10px; box-shadow: 0 4px 22px var(--theme-shadow-strong); z-index: 4; }
.editor-node {
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.editor-node:active { cursor: grabbing; }
.editor-node.dragging, .editor-fork.dragging { opacity: 0.72; outline: 2px solid var(--theme-focus); outline-offset: 2px; }
.editor-node.drop-parent, .editor-fork.drop-parent { border-color: var(--theme-success); box-shadow: 0 0 0 2px var(--theme-success-soft); }
.editor-node-copy { min-width: 0; display: flex; flex-direction: column; pointer-events: none; }
.editor-node-copy strong { font-weight: 500; color: var(--theme-text); font-size: 13px; line-height: 17px; }
.editor-node-copy strong span { display: block; white-space: pre; }
.editor-node-copy small { margin-top: 2px; color: var(--theme-text-muted); font-size: 11px; }
.editor-fork {
  position: absolute;
  width: 28px;
  height: 28px;

  display: grid;
  place-items: center;
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.editor-fork:active { cursor: grabbing; }
.editor-fork:hover .fork-diamond { border-color: var(--theme-focus); background: var(--theme-accent-soft); }
.editor-fork.drop-parent .fork-diamond { border-color: var(--theme-success); background: var(--theme-success-soft); }

.editor-node { justify-content: space-between; }
.editor-node svg { flex-shrink: 0; }
.selected, .prerequisite { outline: 2px solid var(--theme-focus); outline-offset: 1px; }
.prerequisite { background: var(--theme-accent-soft); }
.blocked { opacity: .55; cursor: not-allowed; }
.inline-name { width: 100%; min-width: 0; }
.node-action {
  position: absolute; top: 50%; left: calc(100% + 3px); transform: translateY(-50%);
  padding: 0; border-radius: 50%; z-index: 1;
}
.finish-picking { width: 22px; height: 22px; }
.child {
  width: 19px; height: 19px;
  background: var(--theme-accent-soft); border: 1px solid var(--theme-border); color: var(--theme-focus);
}
.child:hover:not(:disabled) { border-color: var(--theme-focus); }
aside {
  display: flex; flex-direction: column; gap: 8px; flex: 0 0 288px; min-height: 0;
  container-type: size; box-sizing: border-box; border-left: 1px solid var(--theme-border);
  padding: 12px 16px; background: var(--theme-surface);
}
aside > header { padding-left: 4px; }
aside > header button { padding: 6px; }
aside > header h4 { font-size: 13px; font-weight: 600; }
.route-mark { width: 9px; height: 9px; border-radius: 50%; }
.fields {
  flex: 1; min-height: 0; overflow-y: auto; padding: 3px 4px;
  scrollbar-width: thin; scrollbar-color: var(--theme-border-strong) transparent;
}
.fields > :not(:last-child) { margin-bottom: 12px; }
.fields > label, .color-row {
  display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 6px;
  align-items: center; color: var(--theme-text-muted);
}
.fields .description { align-items: baseline; }
.name-input, select, textarea, .inline-name {
  width: 100%; min-width: 0; padding: 7px 9px; box-sizing: border-box; font: inherit; border: 1px solid var(--theme-border);
  border-radius: 7px; background: var(--theme-field); color: var(--theme-text);
}
.fields :is(.name-input, select, textarea) { border-color: transparent; }
.fields :is(.name-input, textarea) { background: color-mix(in srgb, var(--theme-surface-muted) 60%, var(--theme-surface)); }
.fields select { background: transparent; }
.fields select:hover { background: var(--theme-surface-muted); }
.fields :is(.name-input, select, textarea):focus {
  outline: none; border-color: var(--theme-focus); box-shadow: 0 0 0 2px var(--theme-focus-ring);
}
textarea { resize: vertical; line-height: 1.4; }
.colors { gap: 4px; justify-content: space-between; padding: 4px 3px; }
.colors button, .custom-color {
  width: 16px; height: 16px; box-sizing: border-box; padding: 0; border-radius: 50%; cursor: pointer;
}
.colors button:not(:hover, [aria-pressed="true"]) { filter: saturate(.8); }
.colors button[aria-pressed="true"] { outline: 1.5px solid var(--theme-focus); outline-offset: 2px; }
.custom-color {
  position: relative; display: grid; place-items: center;
  color: var(--theme-text-secondary); border: 1px dashed var(--theme-border-strong); overflow: hidden;
}
.custom-color:focus-within { outline: 2px solid var(--theme-focus); }
.custom-color input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; border-top: 1px solid var(--theme-divider); padding-top: 10px; }
section h4 { font-size: 13px; gap: 6px; }
/* 动态出现的清除和重新上锁按钮不应撑高标题行。 */
section header { gap: 3px; min-height: 20px; }
section header button { font-size: 12px; height: 20px; padding: 0 5px; }
.lock-row { display: flex; align-items: center; justify-content: space-between; color: var(--theme-text-muted); }
.lock-mode {
  display: flex; padding: 3px; border-radius: 8px; background: var(--theme-surface-muted);
  width: 64%; font-size: 12px;
}
.lock-mode label { position: relative; flex: 1; cursor: pointer; }
.lock-mode input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; margin: 0; }
.lock-mode span { display: block; text-align: center; line-height: 24px; border-radius: 6px; }
.lock-mode label:hover span { color: var(--theme-text); }
.lock-mode input:checked + span {
  background: var(--theme-surface); color: var(--theme-accent); font-weight: 600;
  box-shadow: 0 1px 3px var(--theme-shadow-strong);
}
.lock-mode input:focus-visible + span { outline: 2px solid var(--theme-focus); }
.pick { color: var(--theme-accent); font-size: 12px; gap: 3px; padding: 3px 5px; }
.prerequisite-tags {
  display: flex; flex-wrap: wrap; gap: 5px; margin: 0; padding: 0; list-style: none;
}
.prerequisite-tags li {
  display: flex; align-items: center; gap: 3px; max-width: 100%; box-sizing: border-box;
  padding: 2px 3px 2px 8px; border-radius: 6px; background: color-mix(in srgb, var(--theme-surface-muted) 75%, var(--theme-surface));
  color: var(--theme-text-secondary); font-size: 12px; line-height: 17px;
}
.prerequisite-tags span { min-width: 0; overflow-wrap: anywhere; text-wrap: balance; }
.prerequisite-tags button {
  flex: none; width: 19px; height: 19px; padding: 0; border-radius: 4px; color: var(--theme-text-muted);
}
.prerequisite-tags button:hover:not(:disabled) { background: var(--theme-danger-soft); color: var(--theme-danger); }
.actions { flex: none; padding-top: 6px; margin: 0 4px; border-top: 1px solid var(--theme-divider); }
.actions button { margin-left: -6px; padding: 5px 6px; color: color-mix(in srgb, var(--theme-danger) 75%, var(--theme-text-muted)); }
.actions button:is(:hover, :focus-visible):not(:disabled) { background: var(--theme-danger-soft); color: var(--theme-danger); }
/* 为两行前置标签预留空间，更多标签仍可随属性面板滚动。 */
@container (max-height: 450px) {
  .fields > :not(:last-child) { margin-bottom: 7px; }
  section { padding-top: 8px; gap: 6px; }
}
@container (max-height: 430px) {
  .fields > :not(:last-child) { margin-bottom: 6px; }
  .fields :is(.name-input, select, textarea) { padding-block: 5px; }
  .description textarea { height: 42px; }
  section { padding-top: 6px; gap: 5px; }
}
@container (max-height: 395px) {
  .fields > :not(:last-child) { margin-bottom: 4px; }
  .fields :is(.name-input, select, textarea), .actions button { padding-block: 4px; }
  .lock-mode span { line-height: 20px; }
  .actions { padding-top: 3px; }
  .description textarea { height: 38px; }
  section { padding-top: 5px; gap: 5px; }
}
@media (min-width: 851px) and (max-height: 660px) {
  .modal { min-height: min(540px, 98vh); padding-block: 12px; }
  .toolbar { margin-block: 7px; }
}
@media (max-height: 560px) {
  aside { gap: 4px; padding-block: 5px; }
  aside > header button { padding: 4px; }
}
footer { padding-top: 12px; }
footer .save-impact { visibility: visible; white-space: normal; }
footer button { min-width: 78px; }
@media (max-width: 850px) {
  .modal { width: 98vw; height: calc(87.3vh + 14px); padding: 10px; }
  aside { padding: 8px 12px; flex-basis: 258px; }
  .toolbar { margin: 6px 0; }
  .toolbar button { padding: 0 6px; }
  .tool-group + .tool-group::before { margin: 0 3px; }
  footer span { visibility: hidden; }
}
@media (max-width: 580px) {
  .toolbar button[title="自动整理"] span { display: none; }
  .body { flex-direction: column; }
  aside { flex: 0 0 45%; border-left: none; border-top: 1px solid var(--theme-border); }
}
</style>
