import { onBeforeUnmount, ref, type Ref } from 'vue'
import { findPointContext, movePoint, movePointSubtree, movePointTo, pointSubtreeIds } from './routeEditorModel'
import { findChildSlot, type RouteLayoutNode, type RouteTreeLayout } from './routeTree'
import type { RouteTree } from '@/shared/types'

interface DragContext {
  draftTree: Ref<RouteTree>
  canvasLayout: Readonly<Ref<RouteTreeLayout>>
  scale: Ref<number>
  clientToWorld: (x: number, y: number) => { x: number; y: number }
  onMoveStart: (id: string) => void
  onClick: (node: RouteLayoutNode) => void
}

export function useRouteDrag(context: DragContext) {
  const { draftTree, canvasLayout, scale, clientToWorld, onMoveStart, onClick } = context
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
    if (!state.moved) {
      if (Math.hypot(dx, dy) < 3) return
      state.moved = true
      onMoveStart(state.pointId)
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
      if (node) onClick(node)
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

  const start = (node: RouteLayoutNode, event: PointerEvent) => {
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
  return { dragState, dragParentTargetId, start }
}
