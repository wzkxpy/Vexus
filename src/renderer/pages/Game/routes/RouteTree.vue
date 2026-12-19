<template>
  <div v-if="routeNodes.length === 0" class="empty-state">暂无线路</div>
  <div v-else ref="treeElement" class="route-tree" :style="{ '--node-font-size': `${layout.fontSize}px`, '--node-padding': `${layout.padding}px` }">
    <div class="tree-scroll" :style="preview ? undefined : { maxHeight: `${heightBudget}px` }" @scroll="closeDetails" @click.self="closeDetails">
      <div class="tree-canvas" :class="{ overview, tracing: trace.size > 0, 'showing-prerequisites': overview && prerequisiteIds.size > 0 }" :style="{ width: `${canvasWidth}px`, height: `${layout.height}px`, zoom }"
        @click.self="closeDetails">
        <svg class="edge-layer" :width="canvasWidth" :height="layout.height" aria-hidden="true">
          <defs v-if="!overview">
            <marker :id="`${panelId}-dependency`" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5"
              orient="auto-start-reverse">
              <polygon points="0,0 10,5 0,10" style="fill: var(--theme-focus)" />
            </marker>
          </defs>
          <path v-for="edge in displayEdges" :key="Number(edge.traced)" class="wire" :d="edge.path" :class="{ traced: edge.traced }"
            :opacity="dependencyBus.paths.length ? 0.35 : 1" />
          <path v-for="edge in dependencyBus.paths" :key="`halo-${edge.id}`" class="dependency-halo" :d="edge.path" />
          <path v-for="edge in dependencyBus.paths" :key="`lock-${edge.id}`" class="dependency-edge"
            :d="edge.path"
            :marker-end="edge.arrow ? `url(#${panelId}-dependency)` : undefined" />
        </svg>

        <component :is="editing ? 'button' : 'div'" v-for="node in forkNodes" :key="node.id" class="route-fork"
          :class="{ selected: selectedPoint === node.id, traced: trace.has(node.id) }" :type="editing ? 'button' : undefined"
          :aria-label="editing ? '分叉' : undefined" @click="editing && emit('selectPoint', node.id)"
          :style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${node.width}px`, height: `${node.height}px` }"
          :aria-hidden="!editing"><span></span></component>

        <button type="button" v-for="node in routeNodes" :key="node.id" class="route-node"
          :class="[`type-${node.route?.type}`, {
            locked: node.route && lockStates.get(node.route.id)?.unlocked === false,
            selected: node.route && selectedId === node.route.id,
            prerequisite: node.route && prerequisiteIds.has(node.route.id),
            'prerequisite-completed': !overview && selectedState?.prerequisites.some(item => item.id === node.route?.id && item.completed)
          }]"
          :style="{ left: `${node.x}px`, top: `${node.y}px`, width: `${node.width}px`, height: `${node.height}px`, '--route-color': nodeBorderColor(node) }"
          :data-status="overview ? nodeStatus(node) : undefined" :data-traced="trace.has(node.id) || undefined"
          :aria-label="overview ? nodeLabel(node) : undefined"
          @focus="onNodeFocus(node.id, $event)" @blur="focused = null"
          :aria-expanded="editing ? undefined : selectedId === node.route?.id"
          :aria-pressed="editing ? node.id === selectedPoint : undefined"
          :aria-controls="editing ? undefined : panelId" :aria-haspopup="editing ? undefined : 'dialog'"
          @click="editing ? emit('selectPoint', node.id) : showDetails(node, $event)">
          <div class="route-copy">
            <strong><span v-for="(line, index) in node.nameLines" :key="index">{{ line }}</span></strong>
            <small v-if="preview" class="node-status">{{ routeTypeLabel(node.route!.type) }}</small>
          </div>
        </button>
      </div>
    </div>
    <div :id="panelId" ref="detailsPanel" popover="auto" class="lock-details" :style="panelStyle" role="dialog"
      aria-label="线路详情" @toggle="handlePanelToggle">
      <template v-if="selectedRoute">
        <div class="details-heading">
          <strong>{{ selectedRoute.name }}</strong>
          <component v-if="!preview && selectedState" :is="isLocked ? Lock : LockOpen"
            class="lock-icon" :size="16" role="img" :aria-label="isLocked ? '未解锁' : '已解锁'" />
        </div>
        <span class="route-subtitle">{{ routeTypeLabel(selectedRoute.type) }}</span>
        <p v-if="(preview || canEditStatus) && selectedRoute.description" class="route-description">{{ selectedRoute.description }}</p>
        <template v-if="selectedState">
          <p class="condition-summary">
            <strong>解锁条件</strong>
            <span class="condition-mode">{{ selectedState.mode === 'all' ? '全部通关' : '任一通关' }}</span>
            <span v-if="!preview" class="condition-count">{{ selectedState.completedCount }} / {{ selectedState.prerequisites.length }}</span>
          </p>
          <ul v-if="selectedState.prerequisites.length" class="condition-list">
            <li v-for="item in selectedState.prerequisites" :key="item.id"
              :class="{ completed: !preview && item.completed }">
              <Check v-if="!preview && item.completed" :size="12" :stroke-width="2.5" role="img" aria-label="已完成" />
              <span>{{ item.route?.name ?? '前置线路已不存在' }}</span>
            </li>
          </ul>
          <p v-if="!selectedState.prerequisites.length" class="details-note">尚未设置前置线路，请在编辑线路中补充条件。</p>
        </template>
        <p v-if="statusErrors[selectedRoute.id]" class="status-error" role="alert">{{ statusErrors[selectedRoute.id] }}</p>
        <div v-if="!preview && !isLocked" class="details-footer" :aria-busy="statusSaving[selectedRoute.id] || false">
          <div class="status-control" :class="'status-' + statusDraft">
            <component :is="statusIcons[statusDraft]" class="status-icon" :size="15" aria-hidden="true" />
            <select v-model="statusDraft" class="status-select"
              aria-label="游玩状态" :title="canEditStatus ? '点击更改游玩状态' : undefined"
              :disabled="!canEditStatus || statusSaving[selectedRoute.id]" @change="saveStatus">
              <option v-for="option in ROUTE_STATUS_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </div>
          <span class="route-playtime" :aria-label="`游玩时长：${formatPlaytime(selectedRoute.playtime)}`" title="累计游玩时长">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
            {{ formatPlaytime(selectedRoute.playtime) }}
          </span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { Check, Circle, CircleCheck, CirclePause, CirclePlay, Lock, LockOpen } from '@lucide/vue'
import { getRouteLockState } from '@/shared/routeLocks'
import { getRouteColor } from '@/shared/routeColors'
import { placeRoutePanel } from './routePanelPosition'
import { buildDependencyBus } from './routeDependencyPath'
import { ROUTE_TYPE_OPTIONS, ROUTE_STATUS_OPTIONS, type Route, type RouteTree, type RouteType, type RouteStatus } from '@/shared/types'
import {
  buildRouteLayout,
  routeTreeEdgePath,
  type RouteLayoutNode
} from './routeTree'

// 预览只依赖 Vue 和共享数据，桌面端通过回调保存进度，编辑器自行维护节点选择。
const props = defineProps<{
  routes: Route[]
  tree: RouteTree
  preview?: boolean
  zoom?: number
  selectedPoint?: string
  updateStatus?: (gameId: string, routeId: string, status: RouteStatus) => Promise<unknown>
}>()
const editing = computed(() => props.selectedPoint !== undefined)
const overview = computed(() => !props.preview && !editing.value)
const emit = defineEmits<{ selectPoint: [id: string] }>()
const statusDraft = ref<RouteStatus>('NotStarted')
const statusSaving = ref<Record<string, boolean>>({})
const statusErrors = ref<Record<string, string>>({})
const statusLabel = (status: RouteStatus) => ROUTE_STATUS_OPTIONS.find(option => option.value === status)?.label ?? status
const statusIcons = { NotStarted: Circle, Playing: CirclePlay, OnHold: CirclePause, Completed: CircleCheck }
const formatPlaytime = (seconds: number) => {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor(total % 3600 / 60)
  if (hours) return `${hours}时${minutes}分`
  return minutes ? `${minutes}分${total % 60}秒` : `${total}秒`
}

const routeTypeLabel = (type: RouteType) =>
  ROUTE_TYPE_OPTIONS.find(option => option.value === type)?.label ?? type

const treeElement = ref<HTMLElement | null>(null)
const heightBudget = ref(Math.max(240, Math.min(480, window.innerHeight * 0.55)))
const fontFamily = ref('sans-serif')
const textContext = document.createElement('canvas').getContext('2d')
const measureName = (text: string, size: number) => {
  if (!textContext) return Array.from(text).length * size
  textContext.font = `500 ${size}px ${fontFamily.value}`
  return textContext.measureText(text).width
}
const routesById = computed(() => new Map(props.routes.map(route => [route.id, route])))
// 沿用保存的坐标，画布止于最低节点。
const layout = computed(() => buildRouteLayout(props.tree, routesById.value, measureName, 0, overview.value))
const routeNodes = computed(() => layout.value.nodes.filter(node => !node.isFork))
const forkNodes = computed(() => layout.value.nodes.filter(node => node.isFork))
const nodeStatus = (node: RouteLayoutNode): RouteStatus => node.route?.status ?? 'NotStarted'
const nodeBorderColor = (node: RouteLayoutNode) =>
  node.route ? getRouteColor(node.route) : undefined
const resizeTree = () => {
  if (treeElement.value) fontFamily.value = getComputedStyle(treeElement.value).fontFamily
  heightBudget.value = Math.max(240, Math.min(480, window.innerHeight * 0.55))
  closeDetails()
}
const lockStates = computed(() => new Map(props.routes.map(route => [route.id, getRouteLockState(route, routesById.value)])))
const nodeLabel = (node: RouteLayoutNode) => {
  const lock = node.route && lockStates.value.get(node.route.id)
  return [node.nameLines.join(''), statusLabel(nodeStatus(node)), lock && (lock.unlocked ? '已解锁' : '未解锁')].filter(Boolean).join('，')
}
const selectedId = ref<string | null>(null)
const selectedRoute = computed(() => selectedId.value ? routesById.value.get(selectedId.value) : undefined)
const selectedState = computed(() => selectedId.value ? lockStates.value.get(selectedId.value) : null)
const prerequisiteIds = computed(() => new Set(selectedState.value?.prerequisites.map(item => item.id)))
const isLocked = computed(() => selectedState.value?.unlocked === false)
const canEditStatus = computed(() => !!props.updateStatus && !props.preview && !isLocked.value)
const saveStatus = async () => {
  const route = selectedRoute.value
  if (!route || !props.updateStatus || !canEditStatus.value || statusSaving.value[route.id] || statusDraft.value === route.status) return
  const status = statusDraft.value
  statusSaving.value[route.id] = true
  statusErrors.value[route.id] = ''
  try {
    await props.updateStatus(route.gameId, route.id, status)
  } catch (error) {
    // 即选即存失败后恢复已保存值，用户可重新选择同一目标状态重试。
    if (selectedId.value === route.id) statusDraft.value = selectedRoute.value?.status ?? route.status
    const message = error instanceof Error ? error.message : String(error)
    statusErrors.value[route.id] = message.includes('Route is locked')
      ? '前置条件尚未满足，状态未修改。'
      : '状态保存失败，原状态未改变，请重试。'
  } finally {
    statusSaving.value[route.id] = false
  }
}
const panelId = `route-lock-details-${useId()}`
const detailsPanel = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})
const dependencyEdges = computed(() => {
  // 概览仅用节点底色提示前置关系，在线对比预览仍保留辅助连线。
  if (overview.value) return []
  const target = layout.value.nodes.find(node => node.route?.id === selectedId.value)
  if (!target || !selectedState.value) return []
  return selectedState.value.prerequisites.flatMap(item => {
    const source = layout.value.nodes.find(node => node.route?.id === item.id)
    return source && source !== target ? [{ from: source, to: target, completed: item.completed }] : []
  })
})
const dependencyBus = computed(() => buildDependencyBus(dependencyEdges.value, layout.value, selectedState.value?.unlocked ?? false))
// 显示依赖关系不再扩展画布，避免点击后出现额外的横向滚动。
const canvasWidth = computed(() => layout.value.width)
const closeDetails = () => {
  detailsPanel.value?.hidePopover()
  selectedId.value = null
}
const handlePanelToggle = () => {
  if (!detailsPanel.value?.matches(':popover-open')) selectedId.value = null
}
const showDetails = async (node: RouteLayoutNode, event: MouseEvent) => {
  const route = node.route
  if (!route) return
  if (selectedId.value === route.id) { closeDetails(); return }
  const trigger = event.currentTarget as HTMLElement
  const rect = trigger.getBoundingClientRect()
  const scroller = trigger.closest('.tree-scroll')!
  const width = Math.max(0, Math.min(300, window.innerWidth - 24))
  // Measure the actual content in the top layer before revealing it to avoid a position flash.
  panelStyle.value = {
    width: `${width}px`, left: '12px', top: '12px', bottom: 'auto', visibility: 'hidden',
    maxHeight: `${Math.max(0, window.innerHeight - 24)}px`
  }
  selectedId.value = route.id
  await nextTick()
  const panel = detailsPanel.value
  if (selectedId.value !== route.id || !panel) return
  panel.showPopover()
  const bounds = scroller.getBoundingClientRect()
  // Only visible portions matter: nodes outside the horizontal scroll area cannot be obscured.
  const nodes = Array.from(scroller.querySelectorAll<HTMLElement>('.route-node')).map(node => {
    const box = node.getBoundingClientRect()
    return {
      left: Math.max(0, bounds.left, box.left), top: Math.max(0, bounds.top, box.top),
      right: Math.min(window.innerWidth, bounds.right, box.right),
      bottom: Math.min(window.innerHeight, bounds.bottom, box.bottom)
    }
  }).filter(box => box.right > box.left && box.bottom > box.top)
  const measured = panel.getBoundingClientRect()
  const canvas = scroller.querySelector('.tree-canvas')!.getBoundingClientRect()
  const wires = dependencyBus.value.obstacles.map(wire => ({
    left: Math.max(0, bounds.left, canvas.left + wire.left * (props.zoom ?? 1)),
    top: Math.max(0, bounds.top, canvas.top + wire.top * (props.zoom ?? 1)),
    right: Math.min(window.innerWidth, bounds.right, canvas.left + wire.right * (props.zoom ?? 1)),
    bottom: Math.min(window.innerHeight, bounds.bottom, canvas.top + wire.bottom * (props.zoom ?? 1))
  })).filter(wire => wire.right > wire.left && wire.bottom > wire.top)
  const position = placeRoutePanel(rect, nodes, measured.width, measured.height, window.innerWidth, window.innerHeight, wires)
  panelStyle.value = { ...panelStyle.value, left: `${position.left}px`, top: `${position.top}px`, visibility: 'visible' }
}
watch(selectedRoute, route => {
  if (route) statusDraft.value = route.status
  else if (selectedId.value) closeDetails()
})
const handlePageScroll = (event: Event) => {
  // 面板自身可滚动；页面移动时收起，防止与节点位置脱离。
  if (event.target instanceof Node && detailsPanel.value?.contains(event.target)) return
  closeDetails()
}
onMounted(() => {
  resizeTree()
  window.addEventListener('resize', resizeTree)
  document.addEventListener('scroll', handlePageScroll, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', resizeTree)
  document.removeEventListener('scroll', handlePageScroll, true)
})

const focused = ref<string | null>(null)
function onNodeFocus(id: string, event: FocusEvent) {
  focused.value = (event.currentTarget as HTMLElement).matches(':focus-visible') ? id : null
}
const parents = computed(() => new Map(layout.value.edges.map(edge => [edge.to.id, edge.from.id])))
const trace = computed(() => {
  const ids = new Set<string>()
  if (!overview.value || selectedState.value) return ids
  let id = selectedId.value
    ? routeNodes.value.find(node => node.route?.id === selectedId.value)?.id
    : focused.value
  if (!routeNodes.value.some(node => node.id === id)) return ids
  while (id) {
    ids.add(id)
    id = parents.value.get(id)
  }
  return ids
})
const displayEdges = computed(() => {
  // 同色分支合并为一条路径，共用的线段只着色一次。
  const normal: string[] = []
  const traced: string[] = []
  for (const edge of layout.value.edges) {
    const paths = trace.value.has(edge.to.id) ? traced : normal
    paths.push(routeTreeEdgePath(edge))
  }
  return [{ path: normal.join(' '), traced: false }, { path: traced.join(' '), traced: true }]
    .filter(edge => edge.path)
})
</script>

<style scoped src="./routeNode.css"></style>
<style scoped>
.empty-state {
  display: grid;
  min-height: 116px;
  place-items: center;
  color: var(--theme-text-muted);
  font-size: 13px;
}

.tree-scroll {
  overflow: auto;
  padding: 4px 0 8px;
}

.tree-canvas {
  position: relative;
  min-width: 100%;
}

.edge-layer {
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
}

.edge-layer path { fill: none; }

.route-fork {
  position: absolute;
  display: grid;
  place-items: center;
  pointer-events: none;
}

button.route-node {
  cursor: pointer;
}

.route-node.locked::before { opacity: .45; }
.route-node.locked {
  background: var(--theme-surface-muted);
}

button.route-fork {
  pointer-events: auto;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.route-fork.selected,
.route-node[aria-pressed="true"],
.route-node.selected {
  outline: 2px solid var(--theme-focus);
  outline-offset: 1px;
}

.route-node:focus-visible {
  outline: 2px solid var(--theme-focus);
  outline-offset: 3px;
}

.overview .edge-layer .wire.traced { stroke: var(--theme-focus); stroke-width: 2; }
.tracing .edge-layer path:not(.traced) { opacity: .28; }
.tracing .route-node:not([data-traced]), .tracing .route-fork:not(.traced) { opacity: .62; }
.overview .route-fork.traced span { border-color: var(--theme-accent); background: var(--theme-accent-soft); }
.overview .route-node[data-status="Playing"]:where(:not(.locked)) {
  background: color-mix(in srgb, var(--route-color) 9%, var(--theme-surface));
}
.overview .route-node[data-status="OnHold"]:where(:not(.locked)) {
  background: color-mix(in srgb, #ae9376 13%, var(--theme-surface));
}
.overview .route-node[data-status="Completed"]:where(:not(.locked)) {
  background: color-mix(in srgb, #78908d 12%, var(--theme-surface));
}
.overview .route-node[data-status="Completed"]:where(:not(.locked)) strong { color: var(--theme-text-secondary); }
.overview .route-node.locked strong { color: var(--theme-text-muted); }
.tree-canvas:where(:not(.overview)) .route-node.prerequisite { border-color: var(--theme-border-strong); }
.overview.showing-prerequisites .route-node.prerequisite {
  background: color-mix(in srgb, var(--route-color) 16%, var(--theme-surface));
}
.overview.showing-prerequisites .route-node:not(.selected, .prerequisite) { opacity: .52; }
.tree-canvas .route-node.prerequisite-completed { border-color: var(--theme-success); }

@media (prefers-reduced-motion: no-preference) {
  .overview .route-node, .overview .route-fork, .overview .edge-layer path {
    transition: opacity .15s, background-color .15s, box-shadow .15s;
  }
}

.edge-layer .dependency-edge {
  stroke-linejoin: round;
  stroke-linecap: round;
  stroke: var(--theme-focus);
  stroke-dasharray: 5 5;
  stroke-width: 2;
}

.edge-layer .dependency-halo {
  stroke: var(--theme-surface);
  stroke-width: 5;
  stroke-linejoin: round;
  stroke-linecap: round;
  opacity: 0.85;
}

.lock-details {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 16px;
  box-sizing: border-box;
  overflow-y: auto;
  border: 1px solid var(--theme-border);
  border-radius: 12px;
  background: var(--theme-surface);
  color: var(--theme-text);
  box-shadow: 0 12px 36px var(--theme-shadow);
  font-size: 12px;
}

.details-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 12px;
}

.details-heading strong {
  overflow-wrap: anywhere;
  font-size: 14px;
}

.route-subtitle {
  display: block;
  margin-top: 3px;
  color: var(--theme-text-muted);
  font-size: 11px;
}

.lock-icon {
  flex: none;
  margin-top: 2px;
  color: var(--theme-text-muted);
}

.condition-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 14px 0 8px;
  padding-top: 12px;
  border-top: 1px solid var(--theme-divider);
  color: var(--theme-text-muted);
  line-height: 1.6;
}
.condition-summary strong { color: var(--theme-text-secondary); font-weight: 600; }
.condition-mode {
  font-size: 11px;
}
.condition-count { margin-left: auto; font-variant-numeric: tabular-nums; }

.condition-list {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px;
  list-style: none;
  padding: 0;
  margin: 0;
}

.condition-list li {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  box-sizing: border-box;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--theme-surface-muted);
  color: var(--theme-text-secondary);
  line-height: 17px;
}

.condition-list .completed {
  background: color-mix(in srgb, var(--theme-success) 10%, var(--theme-surface));
  color: var(--theme-success);
}
.condition-list svg { flex: none; }

.condition-list li > span {
  flex: 1;
  text-wrap: balance;
  overflow-wrap: anywhere;
  min-width: 0;
}

.details-note {
  line-height: 1.6;
  color: var(--theme-text-muted);
  margin: 10px 0 0;
}

.details-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--theme-divider);
}

.route-playtime {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  min-width: 0;
  margin-left: auto;
  color: var(--theme-text-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.route-playtime svg {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.status-control {
  position: relative;
  flex-shrink: 0;
  max-width: 100%;
  color: var(--theme-text-secondary);
  border-radius: 6px;
  margin-left: -6px;
}
.status-icon {
  position: absolute;
  top: 50%;
  left: 8px;
  transform: translateY(-50%);
  pointer-events: none;
}
.status-select {
  display: flex;
  max-width: 100%;
  padding: 5px 6px 5px 28px;
  border: 1px solid transparent;
  border-radius: 6px;
  color: inherit;
  background: transparent;
  font: inherit;
  cursor: pointer;
}
.status-Playing .status-icon { color: var(--theme-accent); }
.status-Completed .status-icon { color: var(--theme-success); }
.status-OnHold .status-icon { color: var(--theme-warning); }
.status-control:has(.status-select:hover:enabled) { background: var(--theme-surface-muted); }
.status-select:focus-visible { outline: 2px solid var(--theme-focus); outline-offset: 2px; }
.status-control:has(:disabled) { opacity: 0.6; }
.status-select:disabled {
  cursor: default;
}

.status-error {
  color: var(--theme-danger);
  line-height: 1.6;
}

.route-description {
  margin: 12px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.6;
}

.route-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.route-copy strong {
  font-weight: 500;
  color: var(--theme-text);
  font-size: var(--node-font-size);
  white-space: nowrap;
  line-height: calc(var(--node-font-size) + 4px);
}

.route-copy strong span { display: block; white-space: pre; min-height: calc(var(--node-font-size) + 4px); }

.route-copy small {
  margin-top: 2px;
  color: var(--theme-text-muted);
  font-size: 10px;
  line-height: 12px;
}

.route-copy .node-status { display: flex; align-items: center; gap: 4px; }
</style>
