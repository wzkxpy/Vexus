import { randomUUID } from 'node:crypto'
import { app, safeStorage } from 'electron'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Game, Route, RouteContribution, CommunityAccount, CommunityLogin, CommunitySubmission, CommunitySource } from '@/shared/types'
import { parseVrt, serializeVrt } from '@/shared/vrt'
import { normalizeVndbId } from '@/shared/utils/vndb'
import { flattenRoutePoints } from '@/shared/routeTree'
import { reconcileRouteTree, validateRouteTreeDraft } from './routeTree'
import { UserError } from '../utils/errors'

const origin = () => new URL(process.env.VEXUS_SERVER_URL || 'http://127.0.0.1:3000').origin
const sessionPath = () => join(app.getPath('userData'), 'vexusdb-session.bin')
type Session = CommunityAccount & { token: string; origin: string }
let session: Session | null | undefined

function forgetSession() {
  session = null
  try { rmSync(sessionPath(), { force: true }) }
  catch { throw new UserError('无法清除本地登录信息，请检查目录权限') }
}

function currentSession() {
  if (session === undefined) {
    session = null
    try {
      const data = JSON.parse(safeStorage.decryptString(readFileSync(sessionPath())))
      if (data.origin === origin() && typeof data.token === 'string' && data.token &&
          typeof data.name === 'string' && Number.isFinite(data.expiresAt)) {
        session = { ...data, persistent: true }
      }
    } catch { /* 首次登录或系统密钥不可用时按未登录处理。 */ }
  }
  if (session && session.expiresAt <= Date.now()) forgetSession()
  return session
}

export function communityAccount(): CommunityAccount | null {
  const account = currentSession()
  if (!account) return null
  const { name, expiresAt, persistent } = account
  return { name, expiresAt, persistent }
}

// 仅在主动刷新社区资料时联网，打开本地线路编辑器仍只读取本地会话。
export async function refreshCommunityAccount(): Promise<CommunityAccount | null> {
  const account = currentSession()
  if (!account) return null
  const profile = await request('account', undefined, account.token)
  if (typeof profile?.nickname !== 'string' || !profile.nickname) throw new UserError('账号资料格式无效')
  if (account === currentSession()) account.name = profile.nickname
  return communityAccount()
}

function requireSession() {
  const account = currentSession()
  if (!account) throw new UserError('请先在设置的 VexusDB 页面登录')
  return account
}

// 数据源只由主进程配置，渲染进程不能向任意地址发送账号信息。
async function request(path: string, data?: unknown, token?: string) {
  const url = new URL('/api/v1/' + path, origin())
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) {
    throw new UserError('远程线路服务必须使用 HTTPS')
  }
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(12000),
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      ...(data === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: 'Bearer ' + token } : {})
    },
    body: JSON.stringify(data)
  }).catch(() => { throw new UserError('无法连接 VexusDB，请检查服务地址和网络') })
  if (!response.ok) {
    if (response.status === 401 && token) {
      if (session?.token === token) forgetSession()
      throw new UserError('登录已失效，请重新登录 VexusDB')
    }
    const reasons: Record<number,string> = {
      400: '请检查账号、投稿说明和游戏 ID', 401: '账号或密码错误，或账号已停用',
      403: '数据源暂不接受投稿', 404: '该游戏尚未收录或已下架', 409: '外部游戏 ID 冲突',
      413: '投稿超过 1 MiB', 422: '线路数据无效', 429: '请求过多或待审核投稿已达上限'
    }
    throw new UserError(reasons[response.status] ?? '线路服务暂时不可用')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new UserError('服务未返回数据')
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > 2 * 1024 * 1024) {
      await reader.cancel()
      throw new UserError('线路响应过大')
    }
    chunks.push(value)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new UserError('VexusDB 返回的数据格式无效') }
}

let signingIn = false
export async function loginCommunity(input: CommunityLogin) {
  if (signingIn || currentSession()) throw new UserError('请先退出当前账号')
  if (typeof input?.email !== 'string' || typeof input.password !== 'string' ||
      !input.email.trim() || input.email.length > 254 || !input.password) throw new UserError('请输入邮箱和密码')
  signingIn = true
  try {
    // 与服务端会话有效期一致，令牌仅在主进程使用，禁止写入通用设置和备份。
    const expiresAt = Date.now() + 86400000
    const { token, name } = await request('login', { email: input.email.trim(), password: input.password })
    if (typeof token !== 'string' || !token || typeof name !== 'string') throw new UserError('登录失败')
    const data = { token, name, expiresAt, origin: origin() }
    let persistent = false
    try {
      if (safeStorage.isEncryptionAvailable() &&
          (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')) {
        writeFileSync(sessionPath(), safeStorage.encryptString(JSON.stringify(data)), { mode: 0o600 })
        persistent = true
      }
    } catch { /* 无法加密保存时仅在当前进程保留会话。 */ }
    session = { ...data, persistent }
    return communityAccount()!
  } finally {
    signingIn = false
  }
}

export async function logoutCommunity() {
  const previous = currentSession()
  forgetSession()
  if (!previous) return
  try { await request('logout', {}, previous.token) }
  catch { throw new UserError('已退出本地账号，服务器会话未能确认注销') }
}

export async function communitySubmissions(): Promise<CommunitySubmission[]> {
  const rows = await request('submissions', undefined, requireSession().token)
  if (!Array.isArray(rows)) throw new UserError('无法读取投稿记录')
  return rows.map(({ id, title, status, created, note, reason }) => {
    if (!Number.isSafeInteger(id) || typeof title !== 'string' || typeof note !== 'string' ||
        typeof created !== 'string' || !['pending','approved','rejected'].includes(status)) {
      throw new UserError('投稿记录格式无效')
    }
    return { id, title, status, created, note, reason: typeof reason === 'string' ? reason : null }
  })
}

export function checkCommunitySource(game: Game, source: CommunitySource) {
  const expected = ids(game)
  if (expected.vndbId !== source.vndbId || expected.bgmId !== source.bgmId) {
    throw new UserError('游戏标识已变化，请重新获取在线线路')
  }
}

function ids(game: Game) {
  const { bgmId, vndbId } = game.externalIds
  if (!bgmId && !vndbId) throw new UserError('请先绑定 VNDB 或 Bangumi ID')
  return { bgmId: bgmId || undefined, vndbId: vndbId ? normalizeVndbId(vndbId) : undefined }
}

export async function downloadRoutes(game: Game) {
  const expected = ids(game)
  const query = new URLSearchParams()
  if (expected.vndbId) query.set('vndbId', expected.vndbId)
  if (expected.bgmId) query.set('bgmId', expected.bgmId)
  const { revision, vrt } = await request('routes?' + query)
  const file = parseVrt(JSON.stringify(vrt))
  const actual = file.game.externalIds
  const shared = (['bgmId', 'vndbId'] as const).filter(key => expected[key] && actual[key])
  if (!shared.length || shared.some(key => expected[key] !== actual[key]) ||
      !Number.isSafeInteger(revision) || revision < 1 || !file.routes.length) {
    throw new UserError('线路数据为空、版本无效或游戏 ID 不匹配')
  }
  // 文件编号只在当前快照内有效，不能复用为全局数据库主键。
  const mapping = new Map(file.routes.map(route => [route.id, randomUUID()]))
  const routes: Route[] = file.routes.map(route => ({
    ...route, gameId: game.id, id: mapping.get(route.id)!, status: 'NotStarted', playtime: 0,
    lockCondition: route.lockCondition && {
      mode: route.lockCondition.mode, unlocked: false,
      preRouteIds: route.lockCondition.preRouteIds.map(id => mapping.get(id)!)
    }
  }))
  for (const p of flattenRoutePoints(file.tree)) {
    p.id = randomUUID()
    if (p.type === 'route') p.routeId = mapping.get(p.routeId)!
  }
  // VRT v1 允许省略个别节点，本地画布必须覆盖全部线路。
  const { tree } = reconcileRouteTree(file.tree, routes)
  return { routes, tree, source: expected, revision: revision as number }
}

export async function contribute(game: Game, input: RouteContribution) {
  const { token } = requireSession()
  const { routes, tree, note } = input
  if (!Array.isArray(routes) || !routes.length) throw new UserError('没有可投稿的线路')
  if (typeof note !== 'string' || !note.trim() || note.length > 500) throw new UserError('请填写 1 至 500 字的投稿说明')
  const externalIds = ids(game)
  let vrt
  try {
    vrt = JSON.parse(serializeVrt({ ...game, externalIds }, routes, tree))
    validateRouteTreeDraft(tree, routes, game.id)
  } catch {
    throw new UserError('请检查线路名称、剧情锁和线路树是否完整')
  }
  const { id } = await request('submissions', { vrt, note: note.trim() }, token)
  if (!Number.isSafeInteger(id)) throw new UserError('请在我的投稿中确认是否提交成功')
  return id as number
}
