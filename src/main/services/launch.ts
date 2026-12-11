// src/main/services/launch.ts
import * as fs from 'fs'
import { spawn, type ChildProcess } from 'child_process'
import * as path from 'path'
import { shell } from 'electron'
import { GameMonitor } from './monitor'
import { container } from '../container'
import type { LaunchGameResult } from '@/shared/types'
import type { SessionService } from '../database/session.service'
import type { RouteRepository } from '../database/route.repo'
import type { GameService } from '../database/game.service'
import { cancelMagpieTrigger, ensureMagpieRunning, triggerMagpieHotkey, type MagpieLaunch } from './magpie'
import { logger } from '../logger'
import { UserError } from '../utils/errors'


let gameMonitor: GameMonitor | null = null
let launching = false

function killPid(pid: number): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      process.kill(pid, 'SIGKILL')
      resolve(true)
    } catch (err: any) {
      if (err.code === 'ESRCH') { // 忽略 ESRCH
        resolve(true)
      } else {
        logger.warn('launch', 'failed to kill pid', { pid, error: err.message })
        resolve(false)
      }
    }
  })
}

// 启动游戏
export async function launchGame(gameId: string, exePath: string) {
  // 主进程兜底：渲染进程状态可能滞后，不能只依赖界面禁用启动按钮。
  if (launching || isGameRunning()) {
    throw new UserError('已有游戏在运行中')
  }

  launching = true
  try {
    return await startGame(gameId, exePath)
  } finally {
    launching = false
  }
}

function missingExecutable(gameId: string, exePath: string): LaunchGameResult {
  // 可恢复的路径失效直接返回给界面，避免 Electron 再记录一次 IPC 异常堆栈。
  logger.warn('launch', '找不到游戏启动程序', { gameId, exePath })
  return { success: false, reason: 'missing-executable' }
}

function isMissingPath(error: unknown) {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

async function startGame(gameId: string, exePath: string): Promise<LaunchGameResult> {
  try {
    if (!fs.statSync(exePath).isFile()) return missingExecutable(gameId, exePath)
  } catch (error) {
    if (isMissingPath(error)) return missingExecutable(gameId, exePath)
    throw new UserError('无法访问游戏启动程序，请检查文件权限')
  }
  cancelMagpieTrigger()
  // Magpie 必须在游戏前启动，避免它初始化窗口时抢走游戏焦点；失败不影响游戏启动。
  let magpieLaunch: MagpieLaunch | null = null
  try {
    const game = container.get<GameService>('gameService').getGame(gameId)
    if (game?.settings.magpie) magpieLaunch = await ensureMagpieRunning()
  } catch (error) {
    logger.warn('launch', 'magpie preparation failed', { gameId, error })
  }

  let child: ChildProcess
  try {
    child = spawn(exePath, [], {
      cwd: path.dirname(exePath),
      detached: true,
      stdio: 'ignore',
    })
  } catch (error) {
    // Windows 对无效可执行文件会在 spawn 调用内同步抛错，而不是触发 error 事件。
    if (isMissingPath(error)) return missingExecutable(gameId, exePath)
    logger.warn('launch', 'spawn failed', { gameId, exePath, error })
    throw new UserError('启动游戏失败，请检查程序路径或权限')
  }
  child.unref()

  // 'error' 是异步事件；不接住会变成全局未捕获异常并退出应用。
  let spawned = false
  try {
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => {
        spawned = true
        resolve()
      })
      child.on('error', error => {
        if (spawned) logger.warn('launch', 'process error after start', { gameId, pid: child.pid, error })
        else reject(error)
      })
    })
  } catch (error) {
    // 检查路径到实际启动之间，程序也可能被移动。
    if (isMissingPath(error)) return missingExecutable(gameId, exePath)
    logger.warn('launch', 'spawn failed', { gameId, exePath, error })
    throw new UserError('启动游戏失败，请检查程序路径或权限')
  }

  const pid = child.pid
  if (!pid) {
    logger.error('launch', 'missing pid after spawn', { gameId, exePath })
    throw new Error('启动游戏失败')
  }

  const sessionService = container.get('sessionService') as SessionService
  const routeRepo = container.get('routeRepo') as RouteRepository
  // 启动时固定归属线路，运行期间线路状态变化不追溯本次记录。
  const routeId = routeRepo.getPlayingRouteId(gameId)
  gameMonitor = new GameMonitor(gameId, pid, routeId, sessionService, routeRepo)
  await gameMonitor.start()
  if (magpieLaunch) triggerMagpieHotkey(gameId, pid, magpieLaunch.coldStart)
  logger.info('launch', 'started', { gameId, pid, routeId })
  return { success: true, pid }
}

export function isGameRunning(gameId?: string) {
  if (!gameMonitor?.isActive()) return false
  return gameId ? gameMonitor.getGameId() === gameId : true
}

// 退出兜底：只落库，不杀游戏，也不触发窗口通知。
export function finalizeActiveGame() {
  cancelMagpieTrigger()
  const monitor = gameMonitor
  if (!monitor) return
  try {
    monitor.finalize()
  } catch (error) {
    logger.error('launch', 'failed to finalize active game', error)
  } finally {
    if (gameMonitor === monitor) gameMonitor = null
  }
}

// 托盘退出时同时结束游戏：先静默落库，再杀进程，避免监控定时器在退出过程中触发通知。
export async function quitActiveGame() {
  cancelMagpieTrigger()
  const monitor = gameMonitor
  if (!monitor) return
  const pids = monitor.getPidList()
  try {
    monitor.finalize()
  } catch (error) {
    logger.error('launch', 'failed to finalize game on quit', error)
  } finally {
    if (gameMonitor === monitor) gameMonitor = null
  }

  try {
    await Promise.all(pids.map(killPid))
    logger.info('launch', 'quit active game')
  } catch (error) {
    logger.error('launch', 'failed to kill game on quit', error)
  }
}

// 点击停止
export async function stopGame(gameId: string, exePath: string) {
  cancelMagpieTrigger()
  const monitor = gameMonitor
  if (!monitor) {
    throw new UserError('No running game')
  }
  try {
    const pids = monitor.getPidList()
    await Promise.all(pids.map(killPid))
  } catch (err: any) {
    throw new Error(err.message || '停止游戏失败')
  } finally {
    try {
      monitor.stop()
    } finally {
      if (gameMonitor === monitor) gameMonitor = null
      logger.info('launch', 'stopped', { gameId })
    }
  }
  return { success: true }
}

// 在资源管理器中打开
export async function openFolder(exePath: string){
  if (!fs.existsSync(exePath)) {
      throw new UserError('文件不存在')
    }
  const folderPath = path.dirname(exePath)
  const error = await shell.openPath(folderPath)
  if (error) throw new Error(error)
  return { success: true }
}