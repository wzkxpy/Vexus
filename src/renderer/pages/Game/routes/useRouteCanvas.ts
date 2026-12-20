import { computed, nextTick, ref, shallowRef, useTemplateRef } from 'vue'
import type { Route } from '@/shared/types'
import { nextRouteColor } from '@/shared/routeColors'
import { buildDependencyBus } from './routeDependencyPath'
import {
  autoLayoutRouteTree, buildRouteLayout, findChildSlot, measureRouteNode, routeTreeEdgePath,
  type RouteLayoutNode, type RouteTreeEdge
} from './routeTree'
import {
  addForkOnEdge, addRootRoute, addRouteAsChild, createRoutePoint, disconnectPoint,
  movePoint, movePointSubtree, removePoint
} from './routeEditorModel'
import { useRouteDrag } from './useRouteDrag'
import type { RouteDraft } from './useRouteDraft'

export function useRouteCanvas(gameId: string, draft: RouteDraft) {
  const { draftTree, draftRoutes, routesById, selectedId, selected, saving, errorMessage, togglePrerequisite } = draft
  const forkId = ref('')
  const editing = ref('')
  const picking = ref(false)
  const nameInput = useTemplateRef<HTMLInputElement>('nameInput')
  const edgeMenu = shallowRef<{ edge: RouteTreeEdge; style: { left: string; top: string } }>()

  const editorFont = typeof document === 'undefined' ? 'sans-serif' : getComputedStyle(document.documentElement).fontFamily
  const textContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  const measureName = (text: string, size: number) => {
    if (!textContext) return Array.from(text).length * size
    textContext.font = `500 ${size}px ${editorFont}`
    return textContext.measureText(text).width
  }

  const canvasElement = useTemplateRef<HTMLElement>('canvasElement')
  const canvasLayout = computed(() => buildRouteLayout(draftTree.value, routesById.value, measureName))
  const routeNodes = computed(() => canvasLayout.value.nodes.filter(node => !node.isFork))
  const wirePath = computed(() => canvasLayout.value.edges.map(routeTreeEdgePath).join(' '))

  const selectedNode = computed(() => canvasLayout.value.nodes.find(node =>
    node.isFork ? node.id === forkId.value : node.route?.id === selectedId.value))
  const dependencies = computed(() => {
    const to = selectedNode.value
    if (!picking.value || !to) return []
    const ids = new Set(selected.value?.lockCondition?.preRouteIds)
    const edges = routeNodes.value.filter(node => node.route && ids.has(node.route.id))
      .map(from => ({ from, to, completed: false }))
    return buildDependencyBus(edges, canvasLayout.value, false).paths
  })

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


  const { dragState, dragParentTargetId, start } = useRouteDrag({
    draftTree, canvasLayout, scale, clientToWorld,
    onMoveStart(id) {
      // 移动当前节点时保留属性面板，拖动其他节点才取消选中。
      if (selectedNode.value?.id !== id) clearSelection()
    },
    onClick(node) {
      if (node.route) choose(node.route)
      else {
        clearSelection()
        forkId.value = node.id
      }
      reveal()
    }
  })

  function startNodeDrag(node: RouteLayoutNode, event: PointerEvent) {
    if (saving.value || event.button !== 0) return
    edgeMenu.value = undefined
    editing.value = ''
    if (picking.value) {
      if (node.route) choose(node.route)
      return
    }
    start(node, event)
  }

  function attachChild(node: RouteLayoutNode, route: Route) {
    const size = measureRouteNode(route, measureName)
    const slot = findChildSlot(node, size.width, size.height, canvasLayout.value.nodes)
    const id = addRouteAsChild(draftTree.value, node.id, route.id)
    if (id) movePoint(draftTree.value, id, slot.x, slot.y)
  }

  function placeRoot(route: Route, position?: { x: number; y: number }) {
    const slot = position ?? { x: 32, y: canvasLayout.value.height + 32 }
    addRootRoute(draftTree.value, route.id, slot.x, slot.y)
  }
  function addRoute(parent?: RouteLayoutNode, target?: { x: number; y: number }, edge?: RouteTreeEdge) {
    const route: Route = {
      id: crypto.randomUUID(), gameId, name: '', description: null,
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

  function resetViewport() {
    resetZoom()
    nextTick(() => canvasElement.value?.closest('.tree-scroll')?.scrollTo(0, 0))
  }

  return {
    forkId, editing, picking, nameInput, selectedNode, dependencies, edgeMenu,
    canvasLayout, routeNodes, wirePath, scale, zoomIn, zoomOut, resetZoom,
    dragState, dragParentTargetId, startNodeDrag,
    autoArrange, clearSelection, choose, reveal, setPicking, rename,
    addRoute, createRootAt, removeFork, showEdge, insertFork, disconnect, resetViewport
  }
}
