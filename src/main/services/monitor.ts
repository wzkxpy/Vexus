// src/main/services/monitor.ts
import { BrowserWindow } from 'electron'
import { bindScreenshots } from './screenshot'
import { execFile } from 'child_process'
import type { SessionCheckpoint } from '@/shared/types'
import type { SessionService } from '../database/session.service'
import type { RouteRepository } from '../database/route.repo'
import { logger } from '../logger'
import { getSetting } from '../settings'

export class GameMonitor {
  // 保存首次发现时间，截图时排除游戏退出后被复用的 PID。
  private pids = new Map<number, number>()
  private releaseScreenshots?: () => void
  private gameId: string
  private routeId: string | null
  private timer: NodeJS.Timeout | null = null
  private startedAtMs: number = 0
  private readonly sessionId = crypto.randomUUID()
  private checkpointTimer: NodeJS.Timeout | null = null
  private checkpointFailed = false
  private checking = false
  private active = false
  private sessionService: SessionService
  private routeRepo: RouteRepository
  private readonly INTERVAL = 3000 // 监控间隔 ms

  constructor(
    gameId: string,
    pid: number,
    routeId: string | null,
    sessionService: SessionService,
    routeRepo: RouteRepository
  ) {
    this.gameId = gameId
    this.pids.set(pid, Date.now())
    this.routeId = routeId
    this.sessionService = sessionService
    this.routeRepo = routeRepo
  }

  public async start() {
    if (this.active) {
      logger.warn('monitor', 'session already running', { gameId: this.gameId })
      return this.startedAtMs
    }
    this.active = true
    this.startedAtMs = Date.now() // 毫秒时间戳 number
    this.releaseScreenshots = bindScreenshots(this.gameId, this.routeId, this.pids)
    this.checkpoint()
    this.checkpointTimer = setInterval(() => this.checkpoint(), 30_000)
    this.timer = setInterval(() => {
      // setInterval 不消费 checkProcess 的 Promise，必须显式接住异常。
      // 启动器交接时 PID 集合可能暂时为空，禁止下一轮提前结算。
      if (this.checking) return
      this.checking = true
      void this.checkProcess().catch(error => {
        logger.warn('monitor', 'process check failed', { gameId: this.gameId, error })
      }).finally(() => { this.checking = false })
    }, this.INTERVAL)
    logger.debug('monitor', 'started', { gameId: this.gameId, pids: this.getPidList() })
    return this.startedAtMs
  }

  private async checkProcess() {
    if (!this.active) return;

    for (const pid of this.pids.keys()) {
      if (!this.isPidAlive(pid)) {
        this.pids.delete(pid);
        logger.info('monitor', 'pid exited; searching for heirs', { pid });

        const children = await this.findChildPids(pid).catch(error => {
          // 进程发现失败不应终止监控，最多退化为只跟踪当前 PID。
          logger.warn('monitor', 'failed to find heirs', { pid, error })
          return [] as number[]
        });
        if (!this.active) return
        if (children.length > 0) {
          children.forEach(childPid => {
            if (!this.pids.has(childPid)) this.pids.set(childPid, Date.now())
            logger.info('monitor', 'heir discovered', { pid: childPid });
          });
        }
      }
    }

    if (this.pids.size === 0) {
      logger.info('monitor', 'game fully exited', { gameId: this.gameId })
      this.stop();
    }
  }

  public isActive() {
    return this.active
  }

  public getGameId() {
    return this.gameId
  }

  public stop() {
    if (!this.active) return
    this.finalize()

    // 落库后再通知渲染进程，确保刷新读到的时长和线路归属已是最新。
    const mainWindow = BrowserWindow.getAllWindows()[0]
    if (!mainWindow || mainWindow.isDestroyed()) {
      logger.warn('monitor', 'no window to notify game stopped', { gameId: this.gameId })
      return
    }
    mainWindow.show()
    mainWindow.focus()
    mainWindow.webContents.send('game:stopped', { gameId: this.gameId })
  }

  // 只保存当前会话，不触碰窗口和渲染进程；用于退出应用等需要静默结束场景。
  public finalize() {
    if (!this.active) return
    this.active = false
    this.releaseScreenshots?.()

    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }

    if (this.checkpointTimer) clearInterval(this.checkpointTimer)
    this.checkpointTimer = null
    try {
      const point = this.snapshot()
      if (point.duration < getSetting('ignoreShortSessionSeconds')) {
        this.sessionService.ignoreCheckpoint(point.id)
        return
      }
      // 即使最终快照失败，也应尝试直接提交正式记录。
      try {
        this.sessionService.saveCheckpoint(point, true)
      } catch (error) {
        logger.warn('playtime', 'final checkpoint failed', error)
      }
      this.sessionService.commitAutomatic(point)
      logger.info('playtime', 'session saved', { gameId: point.gameId, duration: point.duration })
    } catch (error) {
      logger.error('playtime', 'session save failed', { gameId: this.gameId, error })
      this.notifyError('本次游玩未能结算，请在「设置 → 游戏 → 待恢复的游玩记录」中查看。若未显示，请重启后重试。')
    }
  }

  private snapshot(): SessionCheckpoint {
    const end = Math.max(this.startedAtMs, Date.now())
    return {
      id: this.sessionId, gameId: this.gameId,
      routeId: this.routeId && this.routeRepo.belongsToGame(this.routeId, this.gameId) ? this.routeId : null,
      startedAt: new Date(this.startedAtMs).toISOString(), endedAt: new Date(end).toISOString(),
      duration: Math.floor((end - this.startedAtMs) / 1000)
    }
  }

  public checkpoint() {
    if (!this.active) return
    try {
      this.sessionService.saveCheckpoint(this.snapshot())
      this.checkpointFailed = false
    } catch (error) {
      if (!this.checkpointFailed) {
        logger.warn('playtime', 'checkpoint failed', error)
        this.notifyError('自动保存失败，计时仍在继续。Vexus 将在 30 秒后重试。')
      }
      this.checkpointFailed = true
    }
  }

  private notifyError(message: string) {
    const win = BrowserWindow?.getAllWindows?.()[0]
    if (win && !win.isDestroyed()) win.webContents.send('session:checkpointError', message)
  }

  private isPidAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
  
  // 进程发现不能依赖新版 Windows 已移除的 wmic.exe，改用 PowerShell CIM 枚举进程表。
  private findChildPids(pid: number): Promise<number[]> {
    const command = 'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'
    return new Promise((resolve, reject) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        windowsHide: true,
        timeout: 15000,
        maxBuffer: 10 * 1024 * 1024
      }, (error, stdout, stderr) => {
        if (error) {
          // PowerShell 的 stderr 比通用错误消息更能说明失败原因。
          const detail = stderr.trim()
          if (detail) error.message = `${error.message}：${detail}`
          reject(error)
          return
        }
        try {
          const parsed = JSON.parse(stdout || '[]')
          const rows = (Array.isArray(parsed) ? parsed : [parsed]) as Array<{
            ProcessId: number
            ParentProcessId: number
          }>
          const childrenByParent = new Map<number, number[]>()
          for (const row of rows) {
            const siblings = childrenByParent.get(row.ParentProcessId)
            if (siblings) siblings.push(row.ProcessId)
            else childrenByParent.set(row.ParentProcessId, [row.ProcessId])
          }
          const descendants: number[] = []
          const queue = [...(childrenByParent.get(pid) ?? [])]
          const seen = new Set(queue)
          for (let index = 0; index < queue.length; index += 1) {
            const child = queue[index]
            descendants.push(child)
            for (const grandchild of childrenByParent.get(child) ?? []) {
              if (!seen.has(grandchild)) {
                seen.add(grandchild)
                queue.push(grandchild)
              }
            }
          }
          resolve(descendants)
        } catch (parseError) {
          reject(parseError)
        }
      })
    })
  }

  public getPidList() {
    return Array.from(this.pids.keys())
  }
}
