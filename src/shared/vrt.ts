import { ROUTE_TYPE_OPTIONS, type Game, type Route, type RouteLockCondition, type RouteTree } from './types'
import { isRouteColor } from './routeColors'
import { flattenRoutePoints } from './routeTree'
import { parseRouteTree, validateRouteDependencies, validateTreeReferences } from './routeValidation'
import { normalizeVndbId } from './utils/vndb'

export const VRT_EXTENSION = '.vrt'
export const VRT_VERSION = 1

type VrtLock = Pick<RouteLockCondition, 'mode' | 'preRouteIds'>
type VrtRoute = Pick<Route, 'id' | 'name' | 'description' | 'type' | 'color'> & {
  lockCondition: VrtLock | null
}

export interface VrtFile {
  format: 'vexus.routes'
  schemaVersion: typeof VRT_VERSION
  game: { originalTitle: string; externalIds: Pick<Game['externalIds'], 'bgmId' | 'vndbId'> }
  routes: VrtRoute[]
  tree: RouteTree
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('VRT 对象格式错误')
  return value as Record<string, unknown>
}

function required(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('VRT 缺少有效文本或 ID')
  return value
}

function readGame(value: unknown): VrtFile['game'] {
  const game = record(value)
  const ids = record(game.externalIds)
  const externalIds: VrtFile['game']['externalIds'] = {}
  if (ids.bgmId !== undefined) {
    const bgmId = required(ids.bgmId)
    if (!/^\d+$/.test(bgmId)) throw new Error('无效的 Bangumi ID')
    externalIds.bgmId = bgmId
  }
  if (ids.vndbId !== undefined) externalIds.vndbId = normalizeVndbId(required(ids.vndbId))
  return { originalTitle: required(game.originalTitle), externalIds }
}

function readLock(value: unknown): VrtLock | null {
  if (value === null) return null
  const { mode, preRouteIds } = record(value)
  if ((mode !== 'all' && mode !== 'any') || !Array.isArray(preRouteIds) || !preRouteIds.length ||
      new Set(preRouteIds).size !== preRouteIds.length) throw new Error('VRT 剧情锁条件无效')
  return { mode, preRouteIds: preRouteIds.map(required) }
}

// 只取共享字段，避免本地模型新增字段后被自动写入文件。
function readRoute(value: unknown): VrtRoute {
  const { id, name, description, type, color, lockCondition } = record(value)
  const option = ROUTE_TYPE_OPTIONS.find(item => item.value === type)
  if (!option || !isRouteColor(color) || (description !== null && typeof description !== 'string')) {
    throw new Error('VRT 线路属性无效')
  }
  if (type === 'common' && lockCondition !== null) throw new Error('共通线不能设置剧情锁')
  return { id: required(id), name: required(name), description, type: option.value, color,
    lockCondition: readLock(lockCondition) }
}

function readV1(value: Record<string, unknown>): VrtFile {
  if (!Array.isArray(value.routes)) throw new Error('VRT 缺少线路列表')
  const routes = value.routes.map(readRoute)
  const ids = new Set(routes.map(route => route.id))
  if (ids.size !== routes.length) throw new Error('VRT 线路 ID 重复')
  validateRouteDependencies(routes)
  // 本地树格式升级时，不能静默改变已有 VRT 版本的含义。
  if (record(value.tree).version !== 4) throw new Error('VRT 第 1 版需要 v4 线路树')
  const tree = parseRouteTree(value.tree)
  validateTreeReferences(tree, ids)
  return { format: 'vexus.routes', schemaVersion: VRT_VERSION, game: readGame(value.game), routes, tree }
}

export function parseVrt(text: string): VrtFile {
  const value = record(JSON.parse(text.replace(/^\uFEFF/, '')))
  if (value.format !== 'vexus.routes') throw new Error('文件不是 Vexus 线路方案')
  if (value.schemaVersion !== 1) throw new Error('不支持的 VRT 文件版本')
  return readV1(value)
}

export function serializeVrt(game: Pick<Game, 'id' | 'originalTitle' | 'externalIds'>,
  routes: Route[], tree: RouteTree): string {
  if (routes.some(route => route.gameId !== game.id)) throw new Error('线路与游戏不匹配')
  const file = readV1({ game, routes, tree })
  // 先校验全部引用，再在副本上统一替换，包含 auto-<本地线路 ID> 形式的节点。
  const ids = new Map(file.routes.map((route, index) => [route.id, `r${index + 1}`]))
  for (const route of file.routes) {
    route.id = ids.get(route.id)!
    const lock = route.lockCondition
    if (lock) lock.preRouteIds = lock.preRouteIds.map(id => ids.get(id)!)
  }
  flattenRoutePoints(file.tree).forEach((point, index) => {
    point.id = `n${index + 1}`
    if (point.type === 'route') point.routeId = ids.get(point.routeId)!
  })
  return JSON.stringify(file, null, 2)
}
