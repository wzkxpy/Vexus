// src/renderer/env.d.ts

/// <reference types="vite/client" />
export {}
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

declare global {
  interface Window {
    /** 仅贴边窗口注入，接收截图及关联线路、编辑感想并同步输入框高度。 */
    playDock?: import('@/shared/types/playDock').PlayDockAPI
    memoryAPI: import('@/shared/types/memory').MemoryAPI
    windowAPI: {
      enterDock: () => Promise<void>
      onDockError: (callback: () => void) => () => void
      minimize: () => void
      maximize: () => void
      close: () => void
    },

    backupAPI: {
      exportBackup: () => Promise<BackupExportResult>
      onProgress: (callback: (progress: BackupProgress) => void) => () => void
    },

    databaseAPI: {
      getPendingSessions: () => Promise<PendingSession[]>
      recoverSession: (id: string, edit?: RecoveryEdit) => Promise<void>
      discardSession: (id: string) => Promise<void>
      onCheckpointError: (callback: (message: string) => void) => () => void
      getGame: (id: string) => Promise<Game | null>
      getAllGames: () => Promise<Game[]>
      addGame: (game: NewGame) => Promise<string>
      deleteGame: (id: string) => Promise<boolean>
      updateGame: (game: Game) => Promise<void>
      updateCharacters: (gameId: string, characters: CharacterDraft[]) => Promise<Game>
      updateMedia: UpdateMedia
      renameSeries: (oldName: string, newName: string) => Promise<void>
      deleteSeries: (name: string) => Promise<void>

      getGameSessions: (gameid: string) => Promise<Session[]>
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
      communityAccount: (refresh?: boolean) => Promise<CommunityAccount | null>
      loginCommunity: (input: CommunityLogin) => Promise<CommunityAccount>
      logoutCommunity: () => Promise<void>
      communitySubmissions: () => Promise<CommunitySubmission[]>
      previewCommunityRoutes: (gameId: string) => Promise<CommunityUpdate>
      submitCommunityRoutes: (gameId: string, input: RouteContribution) => Promise<number>
      getGameRouteTree: (gameId: string) => Promise<{ routes: Route[]; tree: RouteTree }>
      saveGameRouteTree: (gameId: string, routes: Route[], tree: RouteTree, resetLockIds?: string[], source?: CommunitySource) =>
        Promise<{ routes: Route[]; tree: RouteTree }>
      updateRouteStatus: (gameId: string, routeId: string, status: RouteStatus) => Promise<Route[]>
    },

    fileAPI: {
      getFilePath: (file: File) => string
      openFolder: (exePath: string) => Promise<{success: boolean}>
    },

    clipboardAPI: {
      writeText: (text: string) => Promise<void>
    },

    logsAPI: {
      openFolder: () => Promise<{ success: boolean }>
    },

    launchAPI: {
      launchGame: (gameId: string, exePath: string) => Promise<LaunchGameResult>
      stopGame: (gameId: string, exePath: string) => Promise<{success: boolean}>
    },

    settingsAPI: {
      getSettings: () => Promise<Settings>
      getSetting: <K extends keyof Settings>(key: K) => Promise<Settings[K]>
      setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => Promise<void>
      openVoiceActorAliasesFile: () => Promise<void>
      getAppInfo: () => Promise<AppInfo>
      openRepository: () => Promise<void>
      openIssues: () => Promise<void>
    },
    
    providerAPI: {
      openGameEntry: (gameId: string, source: GameEntrySite) => Promise<void>
      searchGames: (source: ProviderSource, keyword: string) => Promise<GameCandidate[]>
      fetchGame: (source: ProviderSource, subjectId: string) => Promise<GameCandidate | null>
      buildGame: (source: ProviderSource, sourceId: string) => Promise<NewGame>
      fetchGameSection: (gameId: string, section: GameMetadataSection, source: ProviderSource) => Promise<ProviderSectionResult>
      fetchGameScores: (gameId: string) => Promise<ExternalScoreFetchResult>
      importErogameScore: (gameId: string) => Promise<number | null>
    },

    callbackAPI: {
      onGameStopped: (callback: (data: any) => void) => void
    }
  }
}
