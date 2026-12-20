import type {
  AppInfo,
  UpdateMedia,
  BackupExportResult,
  BackupProgress,
  CharacterDraft,
  ExternalScoreFetchResult,
  Game,
  GamePatch,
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
} from './types'
import type { MemoryAPI } from './types/memory'
import type { PlayDockAPI } from './types/playDock'

// 与桥接方法同名的请求直接复用业务签名。特殊通道名在下方显式映射。
interface GameRequests {
  getGame: (id: string) => Promise<Game | null>
  getAllGames: () => Promise<Game[]>
  addGame: (game: NewGame) => Promise<string>
  deleteGame: (id: string) => Promise<boolean>
  updateGame: (id: string, patch: GamePatch) => Promise<Game>
  updateCharacters: (gameId: string, characters: CharacterDraft[]) => Promise<Game>
  updateMedia: UpdateMedia
  renameSeries: (oldName: string, newName: string) => Promise<void>
  deleteSeries: (name: string) => Promise<void>
}

interface SessionRequests {
  getGameSessions: (gameId: string) => Promise<Session[]>
  addSession: (session: Session) => Promise<SessionSaveResult>
  deleteSession: (id: string) => Promise<void>
  updateSession: (session: Session) => Promise<SessionSaveResult>
  importSessions: (gameId: string, text: string) => Promise<SessionImportResult>
  assignTagToRoute: (gameId: string, tag: string, routeId: string) => Promise<void>
  getPlaytimeGlobals: () => Promise<PlaytimeGlobals>
  getPlaytimeRange: (
    startDate: string,
    endDate: string,
    previousStartDate: string,
    previousEndDate: string
  ) => Promise<PlaytimeRangeData>
}

interface CommunityRequests {
  communityAccount: (refresh?: boolean) => Promise<CommunityAccount | null>
  loginCommunity: (input: CommunityLogin) => Promise<CommunityAccount>
  logoutCommunity: () => Promise<void>
  communitySubmissions: () => Promise<CommunitySubmission[]>
  previewCommunityRoutes: (gameId: string) => Promise<CommunityUpdate>
  submitCommunityRoutes: (gameId: string, input: RouteContribution) => Promise<number>
}

interface RouteRequests {
  getGameRouteTree: (gameId: string) => Promise<{ routes: Route[]; tree: RouteTree }>
  saveGameRouteTree: (gameId: string, routes: Route[], tree: RouteTree, resetLockIds?: string[], source?: CommunitySource) =>
    Promise<{ routes: Route[]; tree: RouteTree }>
  updateRouteStatus: (gameId: string, routeId: string, status: RouteStatus) => Promise<Route[]>
}

interface LaunchRequests {
  launchGame: (gameId: string, exePath: string) => Promise<LaunchGameResult>
  stopGame: (gameId: string, exePath: string) => Promise<{ success: boolean }>
}

interface SettingsRequests {
  getSettings: () => Promise<Settings>
  getSetting: <K extends keyof Settings>(key: K) => Promise<Settings[K]>
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>
  openVoiceActorAliasesFile: () => Promise<void>
  getAppInfo: () => Promise<AppInfo>
  openRepository: () => Promise<void>
  openIssues: () => Promise<void>
}

interface ProviderRequests {
  openGameEntry: (gameId: string, source: GameEntrySite) => Promise<void>
  searchGames: (source: ProviderSource, keyword: string) => Promise<GameCandidate[]>
  fetchGame: (source: ProviderSource, subjectId: string) => Promise<GameCandidate | null>
  buildGame: (source: ProviderSource, sourceId: string) => Promise<NewGame>
  fetchGameSection: (gameId: string, section: GameMetadataSection, source: ProviderSource) => Promise<ProviderSectionResult>
  fetchGameScores: (gameId: string) => Promise<ExternalScoreFetchResult>
  importErogameScore: (gameId: string) => Promise<number | null>
}

type DatabaseRequests = GameRequests & SessionRequests & CommunityRequests & RouteRequests

export interface IpcRequests extends DatabaseRequests, LaunchRequests, SettingsRequests, ProviderRequests {
  'window:enterDock': () => Promise<void>
  'dock:snapshot': PlayDockAPI['snapshot']
  'dock:capture': PlayDockAPI['capture']
  'dock:resizeNote': PlayDockAPI['resizeNote']
  'dock:writeNote': PlayDockAPI['writeNote']
  'dock:stopGame': PlayDockAPI['stopGame']
  'dock:act': PlayDockAPI['act']
  'memory:list': MemoryAPI['list']
  'memory:create': MemoryAPI['create']
  'memory:update': MemoryAPI['update']
  'memory:remove': MemoryAPI['remove']
  'session:getPending': () => Promise<PendingSession[]>
  'session:recover': (id: string, edit?: RecoveryEdit) => Promise<void>
  'session:discard': (id: string) => Promise<void>
  'backup:export': () => Promise<BackupExportResult>
  'clipboard:writeText': (text: string) => Promise<void>
  'logs:openFolder': () => Promise<{ success: boolean }>
  openFolder: (exePath: string) => Promise<{ success: boolean }>
}

// 将泛型方法转成处理器参数时保留设置键与值的对应关系。
type SettingArgs = { [K in keyof Settings]: [key: K, value: Settings[K]] }[keyof Settings]
export type RequestArgs<K extends keyof IpcRequests> =
  K extends 'setSetting' ? SettingArgs : Parameters<IpcRequests[K]>

export type WindowCommand = 'window:minimize' | 'window:maximize' | 'window:close'

// 事件只传递业务数据，Electron 事件对象停留在 preload 内。
export interface IpcEvents {
  'game:stopped': (data: { gameId: string }) => void
  'memory:captured': Parameters<MemoryAPI['onCapture']>[0]
  'dock:captured': Parameters<PlayDockAPI['onCaptured']>[0]
  'dock:error': () => void
  'session:checkpointError': (message: string) => void
  'backup:progress': (progress: BackupProgress) => void
}

type Subscribe<K extends keyof IpcEvents> = (callback: IpcEvents[K]) => () => void

export interface MainWindowAPI {
  windowAPI: {
    enterDock: IpcRequests['window:enterDock']
    onDockError: Subscribe<'dock:error'>
    minimize: () => void
    maximize: () => void
    close: () => void
  }
  memoryAPI: MemoryAPI
  databaseAPI: DatabaseRequests & {
    getPendingSessions: IpcRequests['session:getPending']
    recoverSession: IpcRequests['session:recover']
    discardSession: IpcRequests['session:discard']
    onCheckpointError: Subscribe<'session:checkpointError'>
  }
  launchAPI: LaunchRequests
  settingsAPI: SettingsRequests
  providerAPI: ProviderRequests
  fileAPI: {
    getFilePath: (file: File) => string
    openFolder: IpcRequests['openFolder']
  }
  clipboardAPI: { writeText: IpcRequests['clipboard:writeText'] }
  logsAPI: { openFolder: IpcRequests['logs:openFolder'] }
  backupAPI: {
    exportBackup: IpcRequests['backup:export']
    onProgress: Subscribe<'backup:progress'>
  }
  callbackAPI: { onGameStopped: Subscribe<'game:stopped'> }
}
