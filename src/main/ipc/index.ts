// src/main/ipc.ts
// Electron IPC 
// 负责注册主进程的 IPC 事件处理器, 供 preload 暴露给渲染进程调用

import { app, dialog, ipcMain, BrowserWindow, clipboard, shell } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import { GameService } from '../database/game.service'
import { SessionOverlapError, SessionService } from '../database/session.service'
import { Game, NewGame, Route, RouteStatus, RouteTree, Session, GAME_METADATA_SECTIONS } from '@/shared/types'
import type { RecoveryEdit, GameMediaType, AppInfo, BackupExportResult, GameMetadataSection, ProviderSource, SessionSaveResult } from '@/shared/types'
import { SessionImportService } from '../services/sessionImport'
import { searchGames, fetchGame, buildGame } from '../providers/manager'
import { importGameMedian } from '../providers/erogame/officialSession'
import { launchGame, stopGame, openFolder, isGameRunning } from '../services/launch'
import { getSettings, getSetting, setSetting, Settings } from '../settings'
import { GAME_ENTRY_SITES, isAppTheme } from '@/shared/types'
import { gameEntryUrl } from '@/shared/utils/gameLinks'
import { RouteService } from '../database/route.service'
import { RouteTreeService } from '../services/routeTree'
import { checkCommunitySource, communityAccount, refreshCommunityAccount, communitySubmissions, contribute, downloadRoutes, loginCommunity, logoutCommunity } from '../services/community'
import type { CommunityLogin, CommunitySource, RouteContribution } from '@/shared/types'
import type { VoiceActorAliasService } from '../services/voiceActorAlias'
import type { BackupService } from '../services/backup'
import { getLogDir, logger } from '../logger'
import { isUserError, UserError } from '../utils/errors'
import { setAutoLaunch } from '../services/autoLaunch'
import type { MemoryService } from '../database/memory.service'
import type { MemoryDraft } from '@/shared/types/memory'
import { setScreenshotHotkey } from '../services/screenshot'
import type { PlayDock } from '../services/playDock'
import type { DockAction } from '@/shared/types/playDock'

type InvokeHandler = (event: IpcMainInvokeEvent, ...args: any[]) => unknown

const DESTRUCTIVE_CHANNELS = new Set(['deleteGame', 'deleteSession', 'deleteSeries'])

const REPOSITORY_URL = 'https://github.com/wzkxpy/Vexus'
const ISSUES_URL = 'https://github.com/wzkxpy/Vexus/issues'

// 统一记录 IPC 失败；错误原样抛回渲染进程，保持现有错误提示。
function handle(channel: string, handler: InvokeHandler) {
  ipcMain.handle(channel, async (event, ...args) => {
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

function clipText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return value.length > 80 ? `${value.slice(0, 80)}…` : value
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
}

// 只记录排障所需字段；设置值和导入原文可能含 Token 或个人数据，禁止落盘。
function describeCall(channel: string, args: unknown[]): Record<string, unknown> {
  switch (channel) {
    case 'setSetting':
      return { key: args[0] }
    case 'importSessions':
      return { gameId: args[0], textLength: typeof args[1] === 'string' ? args[1].length : undefined }
    case 'addGame':
      return { originalTitle: clipText(field(args[0], 'originalTitle')) }
    case 'updateGame':
      return { gameId: field(args[0], 'id') }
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

export function registerWindowIPC(win: BrowserWindow, dock: PlayDock) {
  handle('window:enterDock', event => {
    if (event.sender !== win.webContents || !isGameRunning()) throw new UserError('没有正在运行的游戏')
    return dock.enter()
  })
  handle('dock:snapshot', event => dock.snapshot(event.sender))
  handle('dock:capture', event => dock.capture(event.sender))
  handle('dock:resizeNote', (event, height: number) => dock.resizeNote(event.sender, height))
  handle('dock:writeNote', (event, id: string, original: string, text: string) =>
    dock.writeNote(event.sender, id, original, text))
  handle('dock:stopGame', event => dock.requestStop(event.sender))
  handle('dock:act', (event, action: DockAction) => dock.act(event.sender, action))
  ipcMain.on('window:minimize', () => {
    win.minimize()
  })
  ipcMain.on('window:maximize', () => {
    win.isMaximized() ? win.unmaximize() : win.maximize()
  })
  ipcMain.on('window:close', () => {
    win.close()
  })
}

export function registerFileIPC() {
  handle('openFolder', async (_, exePath: string) => {
    return openFolder(exePath)
  })
}

export function registerClipboardIPC() {
  handle('clipboard:writeText', (_, text: string) => {
    if (typeof text !== 'string') throw new UserError('Invalid clipboard text')
    clipboard.writeText(text)
  })
}

export function registerLogIPC() {
  handle('logs:openFolder', async () => {
    const dir = getLogDir()
    fs.mkdirSync(dir, { recursive: true })
    const error = await shell.openPath(dir)
    if (error) throw new Error(error)
    return { success: true }
  })
}


export function registerMemoryIPC(memories: MemoryService) {
  handle('memory:list', (_, gameId: string) => memories.list(gameId))
  handle('memory:create', (_, gameId: string, draft: MemoryDraft, image: Uint8Array) =>
    memories.save(gameId, null, draft, image))
  handle('memory:update', (_, gameId: string, id: string, draft: MemoryDraft, image?: Uint8Array) =>
    memories.save(gameId, id, draft, image))
  handle('memory:remove', (_, gameId: string, id: string) => memories.remove(gameId, id))
}

export function registerDBIPC(
  gameService: GameService,
  sessionService: SessionService,
  sessionImportService: SessionImportService,
  routeService: RouteService,
  routeTreeService: RouteTreeService
) {
  // Game
  handle('addGame', (_, newgame: NewGame) => {
    return gameService.addGame(newgame)
  })
  handle('deleteGame', (_, id: string) => {
    if (isGameRunning(id)) throw new UserError('请先停止游戏')
    return gameService.deleteGame(id)
  })
  handle('getGame', (_, id: string) => {
    return gameService.getGame(id)
  })
  handle('getAllGames', () => {
    return gameService.getAllGames()
  })
  handle('updateGame', (_, game: Game) => {
    return gameService.updateGame(game)
  })
  handle('updateCharacters', (_, gameId: string, characters) => {
    if (typeof gameId !== 'string' || !gameId || !Array.isArray(characters)) {
      throw new UserError('Invalid character update request')
    }
    return gameService.updateCharacters(gameId, characters)
  })
  handle('updateMedia', (_, gameId: string, type: GameMediaType, sourcePath: string | null) => {
    return gameService.updateMedia(gameId, type, sourcePath)
  })
  handle('renameSeries', (_, oldName: string, newName: string) => {
    if (typeof oldName !== 'string' || typeof newName !== 'string' || !oldName.trim() || !newName.trim()) {
      throw new UserError('Invalid series rename request')
    }
    return gameService.renameSeries(oldName, newName)
  })
  handle('deleteSeries', (_, name: string) => {
    if (typeof name !== 'string' || !name.trim()) {
      throw new UserError('Invalid series delete request')
    }
    return gameService.deleteSeries(name)
  })
  // Session
  handle('session:getPending', () => sessionService.listPending(getSetting('ignoreShortSessionSeconds')))
  handle('session:recover', (_, id: string, edit?: RecoveryEdit) => sessionService.recover(id, edit))
  handle('session:discard', (_, id: string) => sessionService.discardPending(id))
  handle('getGameSessions', (_, gameid: string) => {
    return sessionService.getGameSessions(gameid)
  })
  for (const channel of ['addSession', 'updateSession'] as const) {
    handle(channel, (_, session: Session): SessionSaveResult => {
      try {
        sessionService[channel](session)
        return { success: true }
      } catch (error) {
        // 手动保存发生冲突时直接返回校验结果，避免 Electron 再次打印异常堆栈。
        if (!(error instanceof SessionOverlapError)) throw error
        logger.warn('ipc', '游玩记录时间重叠', { channel, gameId: session.gameId, sessionId: session.id })
        return { success: false, message: error.message }
      }
    })
  }
  handle('deleteSession', (_, id: string) => {
    return sessionService.deleteSession(id)
  })
  handle('importSessions', (_, gameId: string, text: string) => {
    return sessionImportService.import(gameId, text)
  })
  handle('assignTagToRoute', (_, gameId: string, tag: string, routeId: string) => {
    return sessionService.assignTagToRoute(gameId, tag, routeId)
  })
  // Playtime stats
  handle('getPlaytimeGlobals', () => {
    return sessionService.getPlaytimeGlobals()
  })
  handle('getPlaytimeRange', (_, startDate: string, endDate: string, previousStartDate: string, previousEndDate: string) => {
    return sessionService.getPlaytimeRange(startDate, endDate, previousStartDate, previousEndDate)
  })
  // Route
  handle('communityAccount', (_, refresh?: boolean) => refresh === true ? refreshCommunityAccount() : communityAccount())
  handle('loginCommunity', (_, input: CommunityLogin) => loginCommunity(input))
  handle('logoutCommunity', () => logoutCommunity())
  handle('communitySubmissions', () => communitySubmissions())
  handle('previewCommunityRoutes', async (_, gameId: string) => {
    const game = gameService.getGame(gameId)
    if (!game) throw new UserError('游戏不存在')
    const preview = await downloadRoutes(game)
    const current = gameService.getGame(gameId)
    if (!current) throw new UserError('游戏不存在')
    checkCommunitySource(current, preview.source)
    return preview
  })
  handle('submitCommunityRoutes', (_, gameId: string, input: RouteContribution) => {
    const game = gameService.getGame(gameId)
    if (!game) throw new UserError('游戏不存在')
    return contribute(game, input)
  })
  handle('getGameRouteTree', (_, gameId: string) => {
    if (typeof gameId !== 'string' || !gameId) throw new UserError('Invalid game id')
    return routeTreeService.get(gameId)
  })
  handle('saveGameRouteTree', (_, gameId: string, routes: Route[], tree: RouteTree, resetLockIds: string[] = [], source?: CommunitySource) => {
    if (typeof gameId !== 'string' || !gameId) throw new UserError('Invalid game id')
    if (source) {
      const game = gameService.getGame(gameId)
      if (!game || isGameRunning(gameId)) throw new UserError('游戏不存在或正在运行，暂时无法替换线路')
      checkCommunitySource(game, source)
    }
    return routeTreeService.save(gameId, routes, tree, resetLockIds)
  })
  handle('updateRouteStatus', (_, gameId: string, routeId: string, status: RouteStatus) => {
    return routeService.updateRouteStatus(gameId, routeId, status)
  })
}


export function registerLaunchIPC() {  
  handle('launchGame', async (_, gameId: string, exePath: string) => {
    return launchGame(gameId, exePath)
  })

  handle('stopGame', async (_, gameId: string, exePath: string) => {
    return stopGame(gameId, exePath)
  })
}

export function registerSettingsIPC(voiceActorAliasService: VoiceActorAliasService) {
  handle('getSettings', () => {
    return getSettings()
  })
  handle('getSetting', (_, key: keyof Settings) => {
    return getSetting(key)
  })
  handle('setSetting', (_, key: keyof Settings, value: any) => {
    if (key === 'screenshotHotkey') return setScreenshotHotkey(value)
    if (key === 'autoDockOnLaunch' && typeof value !== 'boolean') throw new UserError('无效的贴边设置')
    if (key === 'theme' && !isAppTheme(value)) {
      throw new UserError('无效的界面主题')
    }
    if (key === 'autoLaunch') {
      setAutoLaunch(Boolean(value))
      return
    }
    if (key === 'ignoreShortSessionSeconds') {
      const thresholdSeconds = Math.trunc(Number(value))
      if (!Number.isFinite(thresholdSeconds) || thresholdSeconds < 0 || thresholdSeconds > 86400) {
        throw new UserError('Invalid ignore threshold')
      }
      return setSetting(key, thresholdSeconds)
    }
    return setSetting(key, value)
  })
  handle('openVoiceActorAliasesFile', () => {
    return voiceActorAliasService.openFile()
  })
  handle('getAppInfo', () => {
    const info: AppInfo = {
      version: app.getVersion(),
      repositoryUrl: REPOSITORY_URL,
      issuesUrl: ISSUES_URL
    }
    return info
  })
  handle('openRepository', async () => {
    await shell.openExternal(REPOSITORY_URL)
  })
  handle('openIssues', async () => {
    await shell.openExternal(ISSUES_URL)
  })
}

export function registerProviderIPC(gameService: GameService) {
  handle('openGameEntry', async (_, gameId: unknown, source: unknown) => {
    const site = GAME_ENTRY_SITES.find(site => site.source === source)
    if (!site) throw new UserError('不支持的条目网站')
    if (typeof gameId !== 'string' || !gameId) throw new UserError('无效的游戏 ID')
    // 只接受本地条目及数据源，避免向渲染进程开放任意网址。
    const game = gameService.getGame(gameId)
    const url = game && gameEntryUrl(game.externalIds, site.source)
    if (!url) throw new UserError('未找到有效的数据源 ID')
    await shell.openExternal(url)
  })
  handle('searchGames', async (_, source: unknown, keyword: unknown) => {
    const provider = requireProviderSource(source)
    if (typeof keyword !== 'string') {
      throw new UserError('Invalid search request')
    }
    const results = await searchGames(provider, keyword)
    if (!results.length) logger.warn('ipc', '按名称搜索无结果', { source: provider, keyword: clipText(keyword) })
    return results
  })
  handle('fetchGame', async (_, source: unknown, subjectId: unknown) => {
    const provider = requireProviderSource(source)
    if (typeof subjectId !== 'string' || !subjectId.trim()) {
      throw new UserError('Invalid game lookup request')
    }
    const result = await fetchGame(provider, subjectId)
    if (!result) logger.warn('ipc', '按 ID 搜索无结果', { source: provider, sourceId: clipText(subjectId) })
    return result
  })
  handle('buildGame', async (_, source: unknown, sourceId: unknown) => {
    const provider = requireProviderSource(source)
    if (typeof sourceId !== 'string' || !sourceId.trim()) {
      throw new UserError('Invalid build game request')
    }
    return await buildGame(provider, sourceId)
  })
  handle('fetchGameSection', async (_, gameId: unknown, section: unknown, source: unknown) => {
    if (
      typeof gameId !== 'string' ||
      !gameId ||
      typeof section !== 'string' ||
      !isGameMetadataSection(section)
    ) {
      throw new UserError('Invalid metadata section request')
    }
    const provider = requireProviderSource(source)
    return gameService.fetchMetadataSection(gameId, section, provider)
  })
  handle('fetchGameScores', async (event, gameId: unknown) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent || typeof gameId !== 'string' || !gameId) {
      throw new UserError('Invalid game scores request')
    }
    return gameService.fetchExternalScores(gameId, id => importGameMedian(parent, id, getSetting('proxy'), 'background'))
  })
  handle('importErogameScore', async (event, gameId: unknown) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const id = typeof gameId === 'string' && gameId && gameService.getGame(gameId)?.externalIds.erogameId
    if (!parent || !id) throw new UserError('未设置批评空间 ID')
    return importGameMedian(parent, id, getSetting('proxy'), 'manual')
  })
}

export function registerBackupIPC(backupService: BackupService) {
  handle('backup:export', async (event): Promise<BackupExportResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '导出备份',
      defaultPath: path.join(app.getPath('documents'), backupFileName(new Date())),
      filters: [{ name: 'Vexus 备份', extensions: ['zip'] }]
    }
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { canceled: true }

    const exported = await backupService.export(result.filePath, progress => {
      if (event.sender.isDestroyed()) return
      try {
        event.sender.send('backup:progress', progress)
      } catch {
        // 窗口在导出期间关闭时忽略进度发送失败。
      }
    })
    logger.info('backup', 'export completed', { bytes: exported.bytes, path: exported.path })
    return { canceled: false, path: exported.path, bytes: exported.bytes }
  })
}

function backupFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `Vexus-Backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`
}

function isGameMetadataSection(value: string): value is GameMetadataSection {
  return (GAME_METADATA_SECTIONS as readonly string[]).includes(value)
}

function isProviderSource(value: string): value is ProviderSource {
  return value === 'bangumi' || value === 'vndb'
}

function requireProviderSource(value: unknown): ProviderSource {
  if (typeof value !== 'string' || !isProviderSource(value)) {
    throw new UserError('Invalid provider source')
  }
  return value
}
