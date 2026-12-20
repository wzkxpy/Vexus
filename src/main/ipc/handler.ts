import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { IpcRequests, RequestArgs } from '@/shared/ipc'
import { logger } from '../logger'
import { isUserError } from '../utils/errors'

type Channel = keyof IpcRequests
type Handler<K extends Channel> = (
  event: IpcMainInvokeEvent,
  ...args: RequestArgs<K>
) => Awaited<ReturnType<IpcRequests[K]>> | ReturnType<IpcRequests[K]>

const DESTRUCTIVE_CHANNELS = new Set<Channel>(['deleteGame', 'deleteSession', 'deleteSeries'])

// 统一记录 IPC 失败；错误原样抛回渲染进程，保持现有错误提示。
export function handle<K extends Channel>(channel: K, handler: Handler<K>) {
  ipcMain.handle(channel, async (event, ...args: RequestArgs<K>) => {
    try {
      const result = await handler(event, ...args)
      if (DESTRUCTIVE_CHANNELS.has(channel)) {
        logger.info('ipc', channel, { ...describeCall(channel, args), result })
      }
      return result
    } catch (error) {
      const data = { ...describeCall(channel, args), error }
      if (isUserError(error)) logger.warn('ipc', channel, data)
      else logger.error('ipc', channel, data)
      throw error
    }
  })
}

export function clipText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return value.length > 80 ? `${value.slice(0, 80)}…` : value
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
}

// 只记录排障所需字段；设置值和导入原文可能含 Token 或个人数据，禁止落盘。
function describeCall(channel: Channel, args: unknown[]): Record<string, unknown> {
  switch (channel) {
    case 'setSetting':
      return { key: args[0] }
    case 'importSessions':
      return { gameId: args[0], textLength: typeof args[1] === 'string' ? args[1].length : undefined }
    case 'addGame':
      return { originalTitle: clipText(field(args[0], 'originalTitle')) }
    case 'updateGame':
      return { gameId: args[0] }
    case 'addSession':
      return { gameId: field(args[0], 'gameId') }
    case 'updateSession':
      return { sessionId: field(args[0], 'id'), gameId: field(args[0], 'gameId') }
    case 'updateCharacters':
      return { gameId: args[0], count: Array.isArray(args[1]) ? args[1].length : undefined }
    case 'updateMedia':
      return { gameId: args[0], type: args[1] }
    case 'searchGames':
      return { source: args[0], keyword: clipText(args[1]) }
    case 'fetchGame':
    case 'buildGame':
      return { source: args[0], sourceId: args[1] }
    case 'fetchGameSection':
      return { gameId: args[0], section: args[1], source: args[2] }
    case 'updateRouteStatus':
      return { gameId: args[0], routeId: args[1] }
    case 'assignTagToRoute':
    case 'getGameRouteTree':
    case 'saveGameRouteTree':
    case 'fetchGameScores':
    case 'importErogameScore':
    case 'stopGame':
    case 'getGameSessions':
      return { gameId: args[0] }
    case 'launchGame':
      return { gameId: args[0], exePath: args[1] }
    case 'deleteGame':
    case 'getGame':
    case 'deleteSession':
      return { id: args[0] }
    case 'deleteSeries':
      return { name: args[0] }
    case 'openFolder':
      return { path: args[0] }
    default:
      return {}
  }
}
