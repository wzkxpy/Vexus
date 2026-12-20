// src/main/main.ts
import { app, BrowserWindow, dialog, powerMonitor, Menu, nativeImage, protocol, Tray, type MessageBoxOptions } from 'electron';
import { createWindow } from './window';
import { PlayDock } from './services/playDock'
import { gameEvents } from './services/gameEvents'
import { registerMemoryIPC, registerWindowIPC, registerDBIPC, registerLaunchIPC, registerProviderIPC, registerSettingsIPC, registerFileIPC, registerClipboardIPC, registerBackupIPC, registerLogIPC } from './ipc';
import Database from 'better-sqlite3'
import { initDatabase } from './database/index'
import { MemoryRepository } from './database/memory.repo'
import { MemoryService } from './database/memory.service'
import { GameRepository } from './database/game.repo'
import { GameService } from './database/game.service'
import { gameMediaDir, MediaService } from './services/media'
import * as fs from 'fs'
import * as path from 'path'
import { SessionService } from './database/session.service';
import { SessionRepository } from './database/session.repo';
import { container } from './container';
import { getProxyAgent } from './settings';
import { SessionImportService } from './services/sessionImport';
import { RouteRepository } from './database/route.repo';
import { RouteService } from './database/route.service';
import { RouteTreeFileStore } from './services/routeTreeFile';
import { RouteTreeService } from './services/routeTree';
import { VoiceActorAliasService } from './services/voiceActorAlias';
import { BackupService } from './services/backup';
import { getLogDir, initLogger, logger } from './logger';
import { syncAutoLaunchState } from './services/autoLaunch';
import { checkpointActiveGame, finalizeActiveGame, isGameRunning, quitActiveGame } from './services/launch';

initLogger()

let mainWindow: BrowserWindow | null = null
let playDock: PlayDock | undefined
let tray: Tray | null = null
let isQuitting = false
let quitPromptOpen = false

function handleFatal(context: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  logger.fatal('app', context, error)
  // app.exit 不会触发 before-quit，这里补一次静默落库。
  finalizeActiveGame()
  try {
    dialog.showErrorBox('Vexus 发生错误', `${context}\n\n${message}\n\n日志目录：${getLogDir()}`)
  } catch {
    // 对话框无法显示时日志仍已同步落盘，继续退出即可。
  }
  app.exit(1)
}

process.on('uncaughtException', error => {
  handleFatal('主进程发生未捕获异常，Vexus 即将退出', error)
})
process.on('unhandledRejection', reason => {
  logger.error('process', 'unhandled rejection', reason)
})

app.on('child-process-gone', (_event, details) => {
  logger.error('process', 'child process gone', details)
})
app.on('render-process-gone', (_event, webContents, details) => {
  logger.error('renderer', 'render process gone', { url: webContents.getURL(), ...details })
})
app.on('web-contents-created', (_event, contents) => {
  contents.on('preload-error', (_event, preloadPath, error) => {
    logger.error('renderer', 'preload failed', { preloadPath, error })
  })
  contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    // -3 是主动取消导航（ERR_ABORTED），不算加载失败。
    if (!isMainFrame || errorCode === -3) return
    logger.error('renderer', 'page load failed', { errorCode, errorDescription, url: validatedURL })
  })
  contents.on('console-message', details => {
    // 渲染进程的未捕获异常和 Vue 错误最终都会落到 console.error。
    if (details.level !== 'error') return
    // IPC 失败已在主进程按通道记录，跳过渲染进程的二次包装。
    if (details.message.includes('Error invoking remote method')) return
    logger.error('renderer-console', details.message, {
      source: details.sourceId,
      line: details.lineNumber
    })
  })
  contents.on('unresponsive', () => logger.warn('renderer', 'window unresponsive'))
})

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  playDock?.dismiss()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

async function requestQuit() {
  if (quitPromptOpen) return
  if (!isGameRunning()) {
    app.quit()
    return
  }

  quitPromptOpen = true
  try {
    const options: MessageBoxOptions = {
      type: 'warning',
      title: '游戏正在运行',
      message: '退出 Vexus 会同时结束正在运行的游戏。',
      detail: '游戏会被强制关闭，未保存的进度可能丢失。',
      buttons: ['退出应用和游戏', '取消'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    }
    const parent = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()
      ? mainWindow
      : undefined
    const { response } = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options)
    if (response !== 0) return

    await quitActiveGame()
    app.quit()
  } catch (error) {
    logger.error('app', 'quit flow failed', error)
    dialog.showErrorBox('退出失败', '无法结束游戏，请在游戏内退出后重试。')
  } finally {
    quitPromptOpen = false
  }
}

function createTray() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(app.getAppPath(), 'build', 'icon.ico')
  const icon = nativeImage.createFromPath(iconPath)
  if (icon.isEmpty()) {
    logger.warn('tray', 'icon not found', { iconPath })
    return
  }

  tray = new Tray(icon)
  tray.setToolTip('Vexus')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 Vexus', click: showMainWindow },
    { type: 'separator' },
    { label: '退出', click: requestQuit }
  ]))
  tray.on('click', showMainWindow)
}

app.on('second-instance', () => {
  logger.info('app', 'second instance launched; focusing existing window')
  showMainWindow()
})
app.on('before-quit', () => {
  isQuitting = true
  playDock?.dismiss()
  finalizeActiveGame()
  logger.info('app', 'quitting')
})

async function bootstrap() {
  // 单实例：第二次启动时唤起已有窗口，避免两个进程同时写 SQLite。
  if (!app.requestSingleInstanceLock()) {
    logger.info('app', 'another instance is running; quitting')
    app.quit()
    return
  }

  logger.info('app', 'starting', {
    version: app.getVersion(),
    packaged: app.isPackaged,
    electron: process.versions.electron,
    userData: app.getPath('userData')
  })
  syncAutoLaunchState()

  // 初始化数据库和服务
  const dbPath = path.join(app.getPath('userData'), 'vexus.db')
  const db = new Database(dbPath)
  initDatabase(db)
  logger.info('db', 'database ready', { path: dbPath })
  
  const mediaService = new MediaService(getProxyAgent)
  const voiceActorAliasService = new VoiceActorAliasService(
    path.join(app.getPath('userData'), 'voice-actor-aliases.json')
  )

  const gameRepo = new GameRepository(db)
  const routeRepo = new RouteRepository(db)
  const memoryService = new MemoryService(new MemoryRepository(db), routeRepo, mediaService)
  container.register('memoryService', memoryService)
  const routeService = new RouteService(routeRepo)
  const routeTreeStore = new RouteTreeFileStore(path.join(app.getPath('userData'), 'route-trees'))
  const routeTreeService = new RouteTreeService(routeService, routeTreeStore)
  const gameService = new GameService(gameRepo, mediaService, voiceActorAliasService, routeTreeStore)
  const sessionRepo = new SessionRepository(db)
  // 已取得单实例锁，启动前留下的运行中检查点才可以恢复。
  sessionRepo.markInterrupted()
  powerMonitor.on('suspend', checkpointActiveGame)
  const sessionService = new SessionService(sessionRepo, routeRepo)
  const sessionImportService = new SessionImportService(sessionService)
  const backupService = new BackupService(db, app.getPath('userData'), app.getVersion())
  container.register('sessionService', sessionService)
  container.register('routeRepo', routeRepo)
  container.register('gameService', gameService)
  // 注册自定义协议用于加载媒体文件
  const mediaDir = path.join(app.getPath('userData'), 'media')
  protocol.handle('vexus-media', async (request) => {
    const relativePath = request.url.replace('vexus-media://', '')
    try {
      const [resource, query, ...invalid] = relativePath.split('?')
      if (invalid.length || (query !== undefined && query !== 'thumb')) return new Response(null, { status: 404 })
      const [gameId, fileName, ...extra] = resource.split('/')
      if (extra.length || !fileName || !/^[a-z0-9_-]+\.webp$/i.test(fileName)) return new Response(null, { status: 404 })
      const filePath = path.join(gameMediaDir(mediaDir, gameId), fileName)
      // 不跟随链接，也不对外提供暂存目录中的文件。
      if (!query && !(await fs.promises.lstat(filePath)).isFile()) return new Response(null, { status: 404 })
      const data = query === 'thumb'
        ? await mediaService.readMemoryThumbnail(gameId, fileName)
        : await fs.promises.readFile(filePath)
      return new Response(data, {
        headers: {
          'Content-Type': 'image/webp',
          // 媒体文件名不复用，可长期缓存；再次展示封面时无需重新读盘。
          'Cache-Control': 'public, max-age=31536000, immutable'
        }
      })
    } catch (error) {
      logger.debug('media', 'media file not served', { relativePath, error })
      return new Response(null, { status: 404 })
    }
  })

  // 开机自启带 --hidden 时不显示主窗口；托盘创建失败则回退为显示窗口。
  const startHidden = process.argv.includes('--hidden')
  const win = createWindow({ show: !startHidden })
  mainWindow = win
  createTray()
  const dock = new PlayDock(win, gameService, !!tray, memoryService)
  playDock = dock
  gameEvents.on('started', (gameId, startedAtMs) => {
    // 小窗故障不能把已经成功的启动变成失败。
    try { dock.start(gameId, startedAtMs) }
    catch (error) { logger.warn('dock', 'start failed', error) }
  })
  gameEvents.on('stopped', gameId => {
    if (isQuitting || win.isDestroyed()) return
    dock.stop(gameId)
    win.webContents.send('game:stopped', { gameId })
  })
  gameEvents.on('captured', (id, memory) => {
    if (memory) dock.captured(memory)
    if (!win.isDestroyed()) win.webContents.send('memory:captured', id)
  })
  gameEvents.on('checkpointError', message => {
    if (!win.isDestroyed()) win.webContents.send('session:checkpointError', message)
  })
  if (startHidden && !tray) win.show()
  // 关闭按钮只隐藏到托盘，真正退出走托盘菜单。
  win.on('close', event => {
    if (isQuitting || !tray) return
    event.preventDefault()
    dock.dismiss()
    win.hide()
  })

  // 注册 IPC 处理器
  registerWindowIPC(win, dock)
  registerMemoryIPC(memoryService)
  registerDBIPC(gameService, sessionService, sessionImportService, routeService, routeTreeService) // Register database-related IPC handlers
  registerBackupIPC(backupService)
  registerFileIPC()
  registerClipboardIPC()
  registerLaunchIPC() // Register IPC handlers for launching games
  registerSettingsIPC(voiceActorAliasService) // Register IPC handlers for settings management
  registerProviderIPC(gameService) // Register IPC handlers for external metadata providers
  registerLogIPC()
}

app.whenReady().then(bootstrap).catch(error => {
  handleFatal('启动失败，Vexus 即将退出', error)
})


app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});


