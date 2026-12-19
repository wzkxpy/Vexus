import { ROUTE_TREE_VERSION, type RouteTree, type RouteTreePoint } from './types'
import { flattenRoutePoints } from './routeTree'

const MAX_NODES = 5000
const MAX_DEPTH = 256
const MAX_COORDINATE = 100000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isCoordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_COORDINATE

const isPointType = (value: unknown): value is RouteTreePoint['type'] =>
  value === 'route' || value === 'fork'

function parsePoint(value: unknown, depth: number, ids: Set<string>, count: { value: number }): RouteTreePoint {
  if (depth > MAX_DEPTH) throw new Error('Route tree is too deep')
  if (!isRecord(value)) throw new Error('Invalid route tree point')
  if (++count.value > MAX_NODES) throw new Error('Route tree is too large')

  const id = value.id
  if (typeof id !== 'string' || !id.trim()) throw new Error('Invalid route tree point id')
  if (ids.has(id)) throw new Error('Duplicate route tree point id')
  ids.add(id)

  const type = value.type
  if (!isPointType(type)) throw new Error('Invalid route tree point type')

  const routeId = value.routeId
  if (type === 'route') {
    if (typeof routeId !== 'string' || !routeId.trim()) throw new Error('Invalid route tree route reference')
  } else if (routeId !== null) {
    throw new Error('Fork point cannot reference a route')
  }

  if (!isCoordinate(value.x) || !isCoordinate(value.y)) {
    throw new Error('Invalid route tree coordinates')
  }
  if (!Array.isArray(value.children)) throw new Error('Invalid route tree point')

  const children = value.children.map(child => parsePoint(child, depth + 1, ids, count))
  if (type === 'route') {
    return { id, type, routeId: routeId as string, x: value.x, y: value.y, children }
  }
  return { id, type: 'fork', routeId: null, x: value.x, y: value.y, children }
}

export function parseRouteTree(value: unknown): RouteTree {
  if (!isRecord(value) || value.version !== ROUTE_TREE_VERSION) {
    throw new Error('Unsupported route tree version')
  }
  if (!Array.isArray(value.roots)) throw new Error('Invalid route tree')
  const ids = new Set<string>()
  const count = { value: 0 }
  const roots = value.roots.map(root => parsePoint(root, 0, ids, count))
  for (const root of roots) {
    if (root.type !== 'route') throw new Error('Route tree root must be a route point')
  }
  return { version: ROUTE_TREE_VERSION, roots }
}

// 未放入树的线路仍然有效，已放入的线路只能出现一次。
export function validateTreeReferences(tree: RouteTree, routeIds: Set<string>): void {
  for (const root of tree.roots) {
    if (root.type !== 'route') throw new Error('Route tree root must be a route point')
  }

  const seen = new Set<string>()
  for (const point of flattenRoutePoints(tree)) {
    if (point.type !== 'route') continue
    if (!routeIds.has(point.routeId)) throw new Error('Route tree references an unknown route')
    if (seen.has(point.routeId)) throw new Error('Route appears more than once in the route tree')
    seen.add(point.routeId)
  }
}

// 校验线路依赖关系，确保不存在循环依赖、前置线路必须存在于同一游戏中、不能引用自身
export function validateRouteDependencies(routes: { id: string; lockCondition: { preRouteIds: string[] } | null }[]): void {
  // 按最终草稿校验，因此同时新增前置线路有效，删除仍被引用的线路会失败
  const byId = new Map(routes.map(route => [route.id, route]))
  // visiting 记录当前检查路径，visited 记录已完成检查的线路
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error('Circular route prerequisites')
    if (visited.has(id)) return
    visiting.add(id)
    for (const preId of byId.get(id)!.lockCondition?.preRouteIds ?? []) {
      if (!byId.has(preId)) throw new Error('Prerequisite route must exist in the same game')
      if (preId === id) throw new Error('Route cannot require itself')
      visit(preId)
    }
    visiting.delete(id)
    visited.add(id)
  }
  for (const route of routes) visit(route.id)
}
