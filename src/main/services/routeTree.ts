import {
  ROUTE_TREE_VERSION,
  type Route,
  type RouteTree,
  type RouteTreePoint
} from '@/shared/types'
import { independentRoots, orderRoutesByTree, treeRouteIds } from '@/shared/routeTree'
import { parseRouteTree, validateTreeReferences } from '@/shared/routeValidation'
export { parseRouteTree } from '@/shared/routeValidation'
import type { RouteService } from '../database/route.service'
import type { RouteTreeFileStore } from './routeTreeFile'
import { logger } from '../logger'

// 保存时校验游戏归属及树内引用。
export function validateRouteTreeDraft(tree: RouteTree, routes: Route[], gameId: string): void {
  if (!tree || tree.version !== ROUTE_TREE_VERSION) throw new Error('Unsupported route tree version')
  if (!Array.isArray(tree.roots)) throw new Error('Invalid route tree')
  for (const route of routes) {
    if (route.gameId !== gameId) throw new Error('Route game id mismatch')
  }
  const ids = new Set(routes.map(route => route.id))
  if (ids.size !== routes.length) throw new Error('Route ids must be unique')
  validateTreeReferences(tree, ids)
  if (treeRouteIds(tree).size !== ids.size) throw new Error('Missing route in route tree')
}

// 缺失布局时仅补独立根，不能据线路顺序推断剧情分支。
export function reconcileRouteTree(tree: RouteTree | null, routes: Route[]): { tree: RouteTree; repaired: boolean } {
  const remaining = new Set(routes.map(route => route.id))
  const pointIds = new Set<string>()
  let repaired = false
  let bottom = -64
  let right = 0

  function clean(point: RouteTreePoint): RouteTreePoint[] {
    const keep = point.type === 'fork' || remaining.delete(point.routeId)
    const children = point.children.flatMap(clean)
    if (!keep) {
      repaired = true
      return children
    }
    pointIds.add(point.id)
    bottom = Math.max(bottom, point.y)
    right = Math.max(right, point.x)
    return [{ ...point, children }]
  }

  const roots = independentRoots((tree?.roots ?? []).flatMap(clean))
  let x = 24
  let y = bottom + 88
  for (const routeId of remaining) {
    repaired = true
    let id = 'auto-' + routeId
    while (pointIds.has(id)) id += '-'
    pointIds.add(id)
    // 超出坐标上限时换列，避免生成无法再次保存的节点。
    if (y > 100000) {
      x = right + 280 <= 100000 ? right + 280 : 0
      right = x
      y = 24
    }
    roots.push({ id, type: 'route', routeId, x, y, children: [] })
    y += 88
  }
  return { tree: { version: ROUTE_TREE_VERSION, roots }, repaired }
}

export class RouteTreeService {
  // 损坏文件在内存中修复但不会自动写回，避免每次加载都重复告警。
  private reportedTreeIssues = new Set<string>()

  constructor(private routeService: RouteService, private store: RouteTreeFileStore) {}

  get(gameId: string): { routes: Route[]; tree: RouteTree } {
    if (!gameId) throw new Error('Game id required')
    const routes = this.routeService.getGameRoutes(gameId)
    let parsed: RouteTree | null = null
    let raw: unknown = null
    let parseError: unknown = undefined
    try {
      raw = this.store.read(gameId)
      parsed = raw === null ? null : parseRouteTree(raw)
    } catch (error) {
      parseError = error
    }
    const { tree, repaired } = reconcileRouteTree(parsed, routes)
    // 文件不存在时生成默认树是正常路径；只有已有文件损坏或被修复时才提示。
    const repairedExisting = repaired && raw !== null
    if (parseError !== undefined || repairedExisting) {
      if (!this.reportedTreeIssues.has(gameId)) {
        this.reportedTreeIssues.add(gameId)
        logger.warn('route-tree',
          parseError !== undefined ? 'invalid tree; using default structure' : 'tree repaired in memory',
          { gameId, error: parseError })
      } else {
        logger.debug('route-tree', 'tree issue still present', { gameId })
      }
    }
    return { routes: orderRoutesByTree(routes, tree), tree }
  }

  save(gameId: string, routes: Route[], tree: RouteTree, resetLockIds: string[] = []): {
    routes: Route[]
    tree: RouteTree
  } {
    if (!gameId) throw new Error('Game id required')
    if (!Array.isArray(routes)) throw new Error('Routes must be an array')
    if (!Array.isArray(resetLockIds) || resetLockIds.some(id => typeof id !== 'string')) {
      throw new Error('Invalid lock reset ids')
    }
    const normalizedTree = parseRouteTree(tree)
    validateRouteTreeDraft(normalizedTree, routes, gameId)

    // 先落临时文件：目录不可写会在数据库变更之前失败。
    this.store.stage(gameId, normalizedTree)
    try {
      const saved = this.routeService.saveGameRoutes(gameId, routes, resetLockIds, () => this.store.commit(gameId))
      return { routes: orderRoutesByTree(saved, normalizedTree), tree: normalizedTree }
    } catch (error) {
      try {
        this.store.discard(gameId)
      } catch (cleanupError) {
        logger.warn('route-tree', 'failed to clean temp file', { gameId, error: cleanupError })
      }
      throw error
    }
  }
}
