// src/preload/index.ts
import type { MemoryAPI } from '@/shared/types/memory'
import type {
  AppInfo,
  UpdateMedia,
  BackupExportResult,
  BackupProgress,
  CharacterDraft,
  ExternalScoreFetchResult,
  Game,
  LaunchGameResult,
  GameCandidate,
  GameMetadataSection,
  NewGame,
  PlaytimeGlobals,
  PlaytimeRangeData,
  ProviderSectionResult,
  ProviderSource,
  GameEntrySite,
  Route,
  RouteStatus,
  RouteTree,
  CommunityUpdate,
  CommunityAccount,
  CommunityLogin,
  CommunitySubmission,
  CommunitySource,
  RouteContribution,
  Session,
  PendingSession,
  RecoveryEdit,
  SessionImportResult,
  SessionSaveResult,
  Settings
} from '@/shared/types'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DockCapture, PlayDockAPI } from '@/shared/types/playDock'

// 小窗只接收主进程挑选的展示数据，不加载游戏库和文件操作能力。
if (process.argv.includes('--vexus-play-dock')) {
  const bridge: PlayDockAPI = {
    snapshot: () => ipcRenderer.invoke('dock:snapshot'),
    capture: () => ipcRenderer.invoke('dock:capture'),
    resizeNote: height => ipcRenderer.invoke('dock:resizeNote', height),
    writeNote: (id, original, text) => ipcRenderer.invoke('dock:writeNote', id, original, text),
    onCaptured(callback) {
      const listener = (_: Electron.IpcRendererEvent, item: DockCapture) => callback(item)
      ipcRenderer.on('dock:captured', listener)
      return () => ipcRenderer.removeListener('dock:captured', listener)
    },
    stopGame: () => ipcRenderer.invoke('dock:stopGame'),
    act: action => ipcRenderer.invoke('dock:act', action)
  }
  contextBridge.exposeInMainWorld('playDock', bridge)
} else {
  exposeMainWindow()
}

function exposeMainWindow() {
// 窗口控制 API
contextBridge.exposeInMainWorld('windowAPI', {
  enterDock: () => ipcRenderer.invoke('window:enterDock'),
  onDockError: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('dock:error', listener)
    return () => ipcRenderer.removeListener('dock:error', listener)
  },
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
})

const memoryAPI: MemoryAPI = {
  list: gameId => ipcRenderer.invoke('memory:list', gameId),
  create: (gameId, draft, image) => ipcRenderer.invoke('memory:create', gameId, draft, image),
  update: (gameId, id, draft, image) => ipcRenderer.invoke('memory:update', gameId, id, draft, image),
  remove: (gameId, id) => ipcRenderer.invoke('memory:remove', gameId, id),
  onCapture(callback) {
    const listener = (_: Electron.IpcRendererEvent, gameId: string) => callback(gameId)
    ipcRenderer.on('memory:captured', listener)
    return () => { ipcRenderer.removeListener('memory:captured', listener) }
  }
}
contextBridge.exposeInMainWorld('memoryAPI', memoryAPI)

const updateMedia: UpdateMedia = (gameId, type, sourcePath) =>
  ipcRenderer.invoke('updateMedia', gameId, type, sourcePath)

// 数据库相关 API
contextBridge.exposeInMainWorld('databaseAPI', {
  getPendingSessions: (): Promise<PendingSession[]> => ipcRenderer.invoke('session:getPending'),
  recoverSession: (id: string, edit?: RecoveryEdit): Promise<void> => ipcRenderer.invoke('session:recover', id, edit),
  discardSession: (id: string): Promise<void> => ipcRenderer.invoke('session:discard', id),
  onCheckpointError: (callback: (message: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => callback(message)
    ipcRenderer.on('session:checkpointError', listener)
    return () => { ipcRenderer.removeListener('session:checkpointError', listener) }
  },
  getGame: (id: string): Promise<Game | null> => ipcRenderer.invoke('getGame', id),
  getAllGames: (): Promise<Game[]> => ipcRenderer.invoke('getAllGames'),
  addGame: (game: NewGame): Promise<string> => ipcRenderer.invoke('addGame', game),
  deleteGame: (id: string): Promise<boolean> => ipcRenderer.invoke('deleteGame', id),
  updateGame: (game: Game): Promise<void> => ipcRenderer.invoke('updateGame', game),
  updateCharacters: (gameId: string, characters: CharacterDraft[]): Promise<Game> =>
    ipcRenderer.invoke('updateCharacters', gameId, characters),
  updateMedia,
  renameSeries: (oldName: string, newName: string): Promise<void> =>
    ipcRenderer.invoke('renameSeries', oldName, newName),
  deleteSeries: (name: string): Promise<void> =>
    ipcRenderer.invoke('deleteSeries', name),

  getGameSessions: (gameid: string): Promise<Session[]> => ipcRenderer.invoke('getGameSessions', gameid),
  addSession: (session: Session): Promise<SessionSaveResult> => ipcRenderer.invoke('addSession', session),
  deleteSession: (id: string): Promise<void> => ipcRenderer.invoke('deleteSession', id),
  updateSession: (session: Session): Promise<SessionSaveResult> => ipcRenderer.invoke('updateSession', session),
  importSessions: (gameId: string, text: string): Promise<SessionImportResult> =>
    ipcRenderer.invoke('importSessions', gameId, text),
  assignTagToRoute: (gameId: string, tag: string, routeId: string): Promise<void> =>
    ipcRenderer.invoke('assignTagToRoute', gameId, tag, routeId),

  getPlaytimeGlobals: (): Promise<PlaytimeGlobals> =>
    ipcRenderer.invoke('getPlaytimeGlobals'),
  getPlaytimeRange: (
    startDate: string,
    endDate: string,
    previousStartDate: string,
    previousEndDate: string
  ): Promise<PlaytimeRangeData> =>
    ipcRenderer.invoke('getPlaytimeRange', startDate, endDate, previousStartDate, previousEndDate),

  communityAccount: (refresh?: boolean): Promise<CommunityAccount | null> => ipcRenderer.invoke('communityAccount', refresh),
  loginCommunity: (input: CommunityLogin): Promise<CommunityAccount> => ipcRenderer.invoke('loginCommunity', input),
  logoutCommunity: (): Promise<void> => ipcRenderer.invoke('logoutCommunity'),
  communitySubmissions: (): Promise<CommunitySubmission[]> => ipcRenderer.invoke('communitySubmissions'),
  previewCommunityRoutes: (gameId: string): Promise<CommunityUpdate> =>
    ipcRenderer.invoke('previewCommunityRoutes', gameId),
  submitCommunityRoutes: (gameId: string, input: RouteContribution): Promise<number> =>
    ipcRenderer.invoke('submitCommunityRoutes', gameId, input),
  getGameRouteTree: (gameId: string): Promise<{ routes: Route[]; tree: RouteTree }> =>
    ipcRenderer.invoke('getGameRouteTree', gameId),
  saveGameRouteTree: (gameId: string, routes: Route[], tree: RouteTree, resetLockIds: string[] = [], source?: CommunitySource):
    Promise<{ routes: Route[]; tree: RouteTree }> =>
    ipcRenderer.invoke('saveGameRouteTree', gameId, routes, tree, resetLockIds, source),
  updateRouteStatus: (gameId: string, routeId: string, status: RouteStatus): Promise<Route[]> =>
    ipcRenderer.invoke('updateRouteStatus', gameId, routeId, status)

  //属性值: (参数: 参数类型): Promise<返回值类型> => ipcRenderer.invoke('IPC通道', 参数)
})

// 启动游戏 API
contextBridge.exposeInMainWorld('launchAPI', {
  launchGame: (gameId: string, exePath: string): Promise<LaunchGameResult> => ipcRenderer.invoke('launchGame', gameId, exePath),
  stopGame: (gameId: string, exePath: string) => ipcRenderer.invoke('stopGame', gameId, exePath),
})

// 文件路径 API
contextBridge.exposeInMainWorld('fileAPI', {
  getFilePath: (file: File) => { return webUtils.getPathForFile(file) },
  openFolder: (exePath: string) => ipcRenderer.invoke('openFolder', exePath)
})

contextBridge.exposeInMainWorld('clipboardAPI', {
  writeText: (text: string): Promise<void> => ipcRenderer.invoke('clipboard:writeText', text)
})

contextBridge.exposeInMainWorld('logsAPI', {
  openFolder: (): Promise<{ success: boolean }> => ipcRenderer.invoke('logs:openFolder')
})

contextBridge.exposeInMainWorld('backupAPI', {
  exportBackup: (): Promise<BackupExportResult> => ipcRenderer.invoke('backup:export'),
  onProgress: (callback: (progress: BackupProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: BackupProgress) => callback(progress)
    ipcRenderer.on('backup:progress', listener)
    return () => ipcRenderer.removeListener('backup:progress', listener)
  }
})

// 读取设置 API
contextBridge.exposeInMainWorld('settingsAPI', {
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('getSettings'),
  getSetting: <K extends keyof Settings>(key: K): Promise<Settings[K]> => ipcRenderer.invoke('getSetting', key),
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> => ipcRenderer.invoke('setSetting', key, value),
  openVoiceActorAliasesFile: (): Promise<void> => ipcRenderer.invoke('openVoiceActorAliasesFile'),
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('getAppInfo'),
  openRepository: (): Promise<void> => ipcRenderer.invoke('openRepository'),
  openIssues: (): Promise<void> => ipcRenderer.invoke('openIssues')
})

// 从数据源获取游戏数据 API
contextBridge.exposeInMainWorld('providerAPI', {
  openGameEntry: (gameId: string, source: GameEntrySite): Promise<void> =>
    ipcRenderer.invoke('openGameEntry', gameId, source),
  searchGames: (source: ProviderSource, keyword: string): Promise<GameCandidate[]> =>
    ipcRenderer.invoke('searchGames', source, keyword),
  fetchGame: (source: ProviderSource, subjectId: string): Promise<GameCandidate | null> =>
    ipcRenderer.invoke('fetchGame', source, subjectId),
  buildGame: (source: ProviderSource, sourceId: string): Promise<NewGame> =>
    ipcRenderer.invoke('buildGame', source, sourceId),
  fetchGameSection: (
    gameId: string,
    section: GameMetadataSection,
    source: ProviderSource
  ): Promise<ProviderSectionResult> =>
    ipcRenderer.invoke('fetchGameSection', gameId, section, source),
  fetchGameScores: (gameId: string): Promise<ExternalScoreFetchResult> =>
    ipcRenderer.invoke('fetchGameScores', gameId),
  importErogameScore: (gameId: string): Promise<number | null> =>
    ipcRenderer.invoke('importErogameScore', gameId)
})

contextBridge.exposeInMainWorld('callbackAPI', {
  onGameStopped: (callback: (data: any) => void) => {
    ipcRenderer.on('game:stopped', (_event, data) => callback(data))
  }
})
}
