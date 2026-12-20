import { globalShortcut, Notification, shell } from 'electron'
import { gameEvents } from './gameEvents'
import { getSetting, setSetting } from '../settings'
import { container } from '../container'
import type { MemoryService } from '../database/memory.service'
import { logger } from '../logger'
import { UserError } from '../utils/errors'
import { createCaptureWorker } from './captureWindow'

let active: { gameId: string, key: string, capture: () => void, run: (manual: boolean) => Promise<void>, reset: () => void } | undefined

export async function captureForDock(gameId: string) {
  if (!active || active.gameId !== gameId) throw new UserError('当前游戏无法截图')
  await active.run(true)
}

function notify(body: string) {
  logger.warn('screenshot', body)
  if (Notification.isSupported()) new Notification({ title: 'Vexus · 回忆', body }).show()
}

function register(key: string, capture: () => void) {
  try {
    if (globalShortcut.register(key, capture)) return
  } catch { /* 无效按键和系统占用统一提示。 */ }
  throw new UserError('截图快捷键不可用或已被占用，请更换组合键')
}

export function setScreenshotHotkey(key: string) {
  if (typeof key !== 'string' || (key && !/^(?:(?:Ctrl|Shift|Alt|Super)\+){0,4}(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Enter|Tab|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$/.test(key))
    || (key && !key.includes('+') && !/^F\d+$/.test(key))) {
    throw new UserError('请使用组合键或 F1 至 F24')
  }
  if (key && key === active?.key) return
  // 先尝试新键，注册或持久化失败时原按键仍有效。
  if (key) register(key, active?.capture ?? (() => {}))
  try {
    setSetting('screenshotHotkey', key)
  } catch (error) {
    if (key) globalShortcut.unregister(key)
    throw error
  }
  if (active) {
    if (active.key) globalShortcut.unregister(active.key)
    active.key = key
    active.reset()
  } else if (key) globalShortcut.unregister(key)
}

export function bindScreenshots(gameId: string, routeId: string | null, pids: ReadonlyMap<number, number>) {
  if (process.platform !== 'win32' || !globalShortcut) return
  let worker: ReturnType<typeof createCaptureWorker> | undefined
  let busy = false
  const binding = {
    gameId, key: '',
    reset() {
      worker?.close()
      worker = undefined
      if (binding.key) {
        try { worker = createCaptureWorker() }
        catch { notify('截图服务启动失败，请检查 Windows PowerShell。') }
      }
    },
    capture() { return binding.run(false) },
    async run(manual: boolean) {
      if (busy || active !== binding || (!manual && !binding.key)) {
        if (manual) throw new UserError('截图中，请稍候')
        return
      }
      busy = true
      try {
        const time = Date.now()
        if (!worker || worker.closed) worker = createCaptureWorker()
        const image = pids.size ? await worker.read(pids) : null
        if (active !== binding || (!manual && !binding.key)) return
        if (!image) {
          if (manual) throw new UserError('请先切回游戏画面')
          return
        }
        const memory = await container.get<MemoryService>('memoryService').capture(gameId, routeId, time, image)
        // 编码期间可能已重开同一游戏，旧截图只刷新主窗口。
        gameEvents.emit('captured', gameId, active === binding ? memory : undefined)
        shell.beep()
      } catch (error) {
        if (manual && error instanceof UserError) throw error
        logger.warn('screenshot', 'capture failed', { gameId, error })
        if (manual) throw new UserError('截图失败，请检查窗口或磁盘空间')
        if (active === binding && binding.key) notify('未能保存截图，请检查游戏窗口和磁盘空间。')
      } finally { busy = false }
    }
  }
  active = binding
  try {
    const key = getSetting('screenshotHotkey')
    if (key) {
      register(key, binding.capture)
      binding.key = key
      binding.reset()
    }
  } catch { notify('截图快捷键不可用，请在「设置 → 游戏」中更换。') }
  return () => {
    if (active !== binding) return
    active = undefined
    if (binding.key) globalShortcut.unregister(binding.key)
    worker?.close()
  }
}
