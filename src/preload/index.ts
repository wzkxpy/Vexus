import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcEvents, IpcRequests, MainWindowAPI, WindowCommand } from '@/shared/ipc'
import type { PlayDockAPI } from '@/shared/types/playDock'

// 通道在 preload 初始化时绑定，渲染端只能调用下方明确列出的方法。
function request<K extends keyof IpcRequests>(channel: K): IpcRequests[K] {
  return (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
}

function command(channel: WindowCommand) {
  return () => ipcRenderer.send(channel)
}

function subscribe<K extends keyof IpcEvents>(channel: K) {
  return (callback: (...args: Parameters<IpcEvents[K]>) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, ...args: Parameters<IpcEvents[K]>) => callback(...args)
    ipcRenderer.on(channel, listener)
    return () => { ipcRenderer.removeListener(channel, listener) }
  }
}

// 小窗只接收主进程挑选的展示数据，不加载游戏库和文件操作能力。
if (process.argv.includes('--vexus-play-dock')) {
  const bridge: PlayDockAPI = {
    snapshot: request('dock:snapshot'),
    capture: request('dock:capture'),
    resizeNote: request('dock:resizeNote'),
    writeNote: request('dock:writeNote'),
    onCaptured: subscribe('dock:captured'),
    stopGame: request('dock:stopGame'),
    act: request('dock:act')
  }
  contextBridge.exposeInMainWorld('playDock', bridge)
} else {
  const bridge: MainWindowAPI = {
    windowAPI: {
      enterDock: request('window:enterDock'),
      onDockError: subscribe('dock:error'),
      minimize: command('window:minimize'),
      maximize: command('window:maximize'),
      close: command('window:close')
    },
    memoryAPI: {
      list: request('memory:list'),
      create: request('memory:create'),
      update: request('memory:update'),
      remove: request('memory:remove'),
      onCapture: subscribe('memory:captured')
    },
    databaseAPI: {
      getGame: request('getGame'),
      getAllGames: request('getAllGames'),
      addGame: request('addGame'),
      deleteGame: request('deleteGame'),
      updateGame: request('updateGame'),
      updateCharacters: request('updateCharacters'),
      updateMedia: request('updateMedia'),
      renameSeries: request('renameSeries'),
      deleteSeries: request('deleteSeries'),

      getPendingSessions: request('session:getPending'),
      recoverSession: request('session:recover'),
      discardSession: request('session:discard'),
      onCheckpointError: subscribe('session:checkpointError'),
      getGameSessions: request('getGameSessions'),
      addSession: request('addSession'),
      deleteSession: request('deleteSession'),
      updateSession: request('updateSession'),
      importSessions: request('importSessions'),
      assignTagToRoute: request('assignTagToRoute'),
      getPlaytimeGlobals: request('getPlaytimeGlobals'),
      getPlaytimeRange: request('getPlaytimeRange'),

      communityAccount: request('communityAccount'),
      loginCommunity: request('loginCommunity'),
      logoutCommunity: request('logoutCommunity'),
      communitySubmissions: request('communitySubmissions'),
      previewCommunityRoutes: request('previewCommunityRoutes'),
      submitCommunityRoutes: request('submitCommunityRoutes'),

      getGameRouteTree: request('getGameRouteTree'),
      saveGameRouteTree: request('saveGameRouteTree'),
      updateRouteStatus: request('updateRouteStatus'),
    },
    launchAPI: {
      launchGame: request('launchGame'),
      stopGame: request('stopGame'),
    },
    fileAPI: {
      getFilePath: file => webUtils.getPathForFile(file),
      openFolder: request('openFolder')
    },
    clipboardAPI: { writeText: request('clipboard:writeText') },
    logsAPI: { openFolder: request('logs:openFolder') },
    backupAPI: {
      exportBackup: request('backup:export'),
      onProgress: subscribe('backup:progress')
    },
    settingsAPI: {
      getSettings: request('getSettings'),
      getSetting: request('getSetting'),
      setSetting: request('setSetting'),
      openVoiceActorAliasesFile: request('openVoiceActorAliasesFile'),
      getAppInfo: request('getAppInfo'),
      openRepository: request('openRepository'),
      openIssues: request('openIssues'),
    },
    providerAPI: {
      openGameEntry: request('openGameEntry'),
      searchGames: request('searchGames'),
      fetchGame: request('fetchGame'),
      buildGame: request('buildGame'),
      fetchGameSection: request('fetchGameSection'),
      fetchGameScores: request('fetchGameScores'),
      importErogameScore: request('importErogameScore'),
    },
    callbackAPI: { onGameStopped: subscribe('game:stopped') }
  }

  for (const [name, api] of Object.entries(bridge)) contextBridge.exposeInMainWorld(name, api)
}
