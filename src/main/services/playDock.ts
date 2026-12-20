import { sendEvent } from '../ipc/events'
import { screen, type BrowserWindow, type Display, type Point, type WebContents } from 'electron'
import Store from 'electron-store'
import type { DockAction, DockCapture, DockSnapshot } from '@/shared/types/playDock'
import { splitTitle } from '@/shared/utils/title'
import type { GameService } from '../database/game.service'
import { getSetting } from '../settings'
import { createDockWindow, loadDockWindow } from '../window'
import { logger } from '../logger'
import { UserError } from '../utils/errors'
import type { Memory } from '@/shared/types/memory'
import type { MemoryService } from '../database/memory.service'
import { captureForDock } from './screenshot'
import { stopGame } from './launch'

type Location = { displayId: number, side: DockSnapshot['side'], ratio: number }
type Session = { gameId: string, startedAtMs: number, usedDock: boolean, ids: Set<string>, stopping?: boolean }
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
const handleSize = { width: 12, height: 64 }
const panelSize = { width: 264, height: 88 }

type MemoryMode = 'preview' | 'editor'
const minNoteHeight = 54
const maxNoteHeight = 81

export function dockBounds(display: Display, position: Location, expanded: boolean, mode?: MemoryMode, noteHeight = minNoteHeight) {
  const area = display.workArea
  const editorHeight = 348 + noteHeight - minNoteHeight
  const { width, height } = !expanded ? handleSize : mode
    ? { width: 320, height: Math.min(mode === 'editor' ? editorHeight : 312, area.height) } : panelSize
  // 编辑时保持顶栏位置，底部空间不足才向上移动。
  const center = clamp(Math.round(area.height * position.ratio), 44, area.height - 44)
  return {
    x: area.x + (position.side === 'right' ? area.width - width : 0),
    y: area.y + (mode ? Math.min(center - 44, area.height - height) : center - height / 2), width, height
  }
}

export class PlayDock {
  private session?: Session
  private win?: BrowserWindow
  private loading?: { timer: NodeJS.Timeout, done: () => void }
  private hiddenMain = false
  private memoryMode?: MemoryMode
  private noteHeight = minNoteHeight
  private pending?: DockCapture
  private changedGame?: string
  private expanded = false
  private position?: Location
  private store?: Store<{ location: Location }>
  private drag?: { cursor: Point, origin: Point, size: typeof panelSize }

  constructor(private main: BrowserWindow, private games: GameService, private hasTray: boolean, private memories: MemoryService) {
    screen.on('display-added', this.reposition)
    screen.on('display-removed', this.reposition)
    screen.on('display-metrics-changed', this.reposition)
    main.on('minimize', () => this.dismiss())
  }

  start(gameId: string, startedAtMs: number) {
    this.session = { gameId, startedAtMs, usedDock: false, ids: new Set() }
    if (getSetting('autoDockOnLaunch') === true) void this.enter()
  }

  stop(gameId: string) {
    if (this.session?.gameId !== gameId) return
    const used = this.session.usedDock
    this.session = undefined
    this.dismiss(true)
    if (!used && !this.main.isDestroyed()) {
      this.main.show()
      this.main.focus()
    }
  }

  dismiss(restore = false) {
    const win = this.win
    this.win = undefined
    this.drag = undefined
    this.memoryMode = undefined
    this.pending = undefined
    this.refreshMemories()
    this.expanded = false
    this.finishLoading()
    const shouldShow = restore && this.hiddenMain
    this.hiddenMain = false
    if (win && !win.isDestroyed()) win.destroy()
    if (shouldShow && !this.main.isDestroyed()) this.main.showInactive()
  }

  private finishLoading() {
    if (!this.loading) return
    clearTimeout(this.loading.timer)
    this.loading.done()
    this.loading = undefined
  }

  private fail(error: unknown) {
    logger.warn('dock', 'window unavailable', error)
    this.dismiss(true)
    if (!this.main.isDestroyed()) sendEvent(this.main.webContents, 'dock:error')
  }

  private display() {
    return screen.getAllDisplays().find(d => d.id === this.position?.displayId)
      ?? screen.getDisplayMatching(this.main.getBounds())
  }

  private place() {
    if (!this.win || !this.position) return
    const display = this.display()
    const rect = dockBounds(display, this.position, this.expanded, this.memoryMode, this.noteHeight)
    this.win.setBounds(rect)
    // 分数缩放时，矩形两端向外取整最多各差 1 DIP。拒绝被系统强制放大的透明热区。
    const actual = this.win.getBounds()
    if (Math.abs(actual.width - rect.width) > 2 || Math.abs(actual.height - rect.height) > 2) {
      throw new Error('Unexpected dock size')
    }
  }

  private reposition = () => {
    if (!this.win) return
    this.drag = undefined
    try { this.place() } catch (error) { this.fail(error) }
  }

  enter() {
    if (!this.session || this.win || !this.main.isVisible() || this.main.isMinimized()) return
    try {
      if (!this.hasTray) throw new Error('Tray unavailable')
      this.store ??= new Store<{ location: Location }>({ name: 'play-dock' })
      const saved = this.store.get('location')
      this.position = saved && Number.isInteger(saved.displayId) && ['left','right'].includes(saved.side)
        && Number.isFinite(saved.ratio) && saved.ratio >= 0 && saved.ratio <= 1
        ? saved : { displayId: screen.getDisplayMatching(this.main.getBounds()).id, side: 'right', ratio: .38 }
      const win = createDockWindow()
      this.win = win
      // 每次贴边创建独立实例。迟到的加载回调不能影响下一次贴边或同一游戏的重开。
      const failed = (error: unknown) => { if (this.win === win) this.fail(error) }
      win.once('closed', () => failed(new Error('Unexpected close')))
      win.webContents.once('render-process-gone', (_, details) => failed(details.reason))
      // 准备期间用户也可能主动最小化或收至托盘，结束时应保留这个选择。
      this.session.usedDock = true
      const ready = new Promise<void>(done => {
        this.loading = { done, timer: setTimeout(() => failed(new Error('Dock load timeout')), 8000) }
      })
      this.place()
      void loadDockWindow(win).catch(failed)
      return ready
    } catch (error) {
      this.fail(error)
    }
  }

  private check(sender: WebContents) {
    if (!this.win || this.win.webContents !== sender || !this.session || !this.position) {
      throw new UserError('贴边小窗已失效')
    }
    return { win: this.win, session: this.session, position: this.position }
  }

  snapshot(sender: WebContents): DockSnapshot {
    const { session, position } = this.check(sender)
    const game = this.games.getGame(session.gameId)
    let title = '游戏运行中'
    if (game) {
      const local = getSetting('gameTitle') === 'Local' && !!game.localizedTitle
      const full = local ? game.localizedTitle! : game.originalTitle
      const offset = local ? 2 : 0
      title = getSetting('subTitle')
        ? splitTitle(full, game.titleSplit[offset], game.titleSplit[offset + 1]).main || full : full
    }
    return { title, startedAtMs: session.startedAtMs, theme: getSetting('theme'), side: position.side }
  }

  captured(item: Memory) {
    if (!this.win || !this.session || this.session.gameId !== item.gameId) return
    this.session.ids.add(item.id)
    const capture: DockCapture = { ...item }
    // 以截图实际绑定的线路为准，标签查询失败也不能影响已经保存的截图。
    if (item.routeId) {
      try { capture.route = this.memories.routeLabel(item.gameId, item.routeId) }
      catch (error) { logger.warn('dock', 'route label unavailable', error) }
    }
    if (this.loading) this.pending = capture
    else sendEvent(this.win.webContents, 'dock:captured', capture)
  }

  capture(sender: WebContents) {
    const { session } = this.check(sender)
    if (!this.hiddenMain || !this.expanded || this.memoryMode || session.stopping) throw new UserError('当前无法截图')
    return captureForDock(session.gameId)
  }

  resizeNote(sender: WebContents, height: number) {
    this.check(sender)
    if (this.memoryMode !== 'editor' || !Number.isFinite(height)) return
    // 只接受输入框的有限增量。拖动时继续使用起始尺寸，松手后再应用最新高度。
    const next = clamp(Math.round(height), minNoteHeight, maxNoteHeight)
    if (this.noteHeight === next) return
    this.noteHeight = next
    if (!this.drag) this.place()
  }

  writeNote(sender: WebContents, id: string, original: string, text: string) {
    const { session } = this.check(sender)
    if (this.memoryMode !== 'editor' || !session.ids.has(id)) throw new UserError('当前无法编辑该回忆')
    this.memories.writeNote(session.gameId, id, original, text)
    this.changedGame = session.gameId
  }

  private refreshMemories() {
    // 输入期间主窗口处于隐藏状态，离开编辑器时再刷新列表。
    if (this.changedGame && !this.main.isDestroyed()) sendEvent(this.main.webContents, 'memory:captured', this.changedGame)
    this.changedGame = undefined
  }

  async requestStop(sender: WebContents) {
    // 只允许当前小窗终止自己的会话，不接受渲染进程传入的游戏 ID 或路径。
    const { session } = this.check(sender)
    if (!this.expanded || !this.hiddenMain || session.stopping) throw new UserError('当前无法停止游戏')
    session.stopping = true
    try {
      await stopGame(session.gameId)
    } finally {
      session.stopping = false
    }
  }

  act(sender: WebContents, action: DockAction) {
    const { win, position } = this.check(sender)
    try {
      switch (action) {
        case 'ready':
          if (this.hiddenMain) break
          if (!this.main.isVisible() || this.main.isMinimized()) {
            this.dismiss()
            break
          }
          this.finishLoading()
          win.showInactive()
          this.hiddenMain = true
          this.main.hide()
          if (this.pending) sendEvent(win.webContents, 'dock:captured', this.pending)
          this.pending = undefined
          break
        case 'restore':
          this.dismiss()
          this.main.show()
          this.main.focus()
          break
        case 'preview':
        case 'editor':
        case 'panel':
        case 'expand':
        case 'collapse':
          if (!this.drag) {
            if (this.memoryMode === 'editor' && action !== 'editor') {
              win.blur()
              win.setFocusable(false)
              this.refreshMemories()
            }
            // 点击输入框后才展开底部操作区并接收键盘输入。
            if (this.memoryMode !== 'editor') this.noteHeight = minNoteHeight
            this.memoryMode = action === 'editor' || action === 'preview' ? action : undefined
            this.expanded = action !== 'collapse'
            this.place()
            if (this.memoryMode === 'editor') {
              win.setFocusable(true)
              win.focus()
            }
          }
          break
        case 'dragStart': {
          const { width, height } = dockBounds(this.display(), position, this.expanded, this.memoryMode, this.noteHeight)
          this.drag = { cursor: screen.getCursorScreenPoint(), origin: win.getBounds(), size: { width, height } }
          break
        }
        case 'dragMove':
          if (this.drag) {
            const p = screen.getCursorScreenPoint()
            const { origin, cursor } = this.drag
            // Windows 分数缩放下 setPosition 会反复换算上次取整的宽高，导致窗口越拖越大。
            win.setBounds({
              x: origin.x + p.x - cursor.x,
              y: origin.y + p.y - cursor.y,
              ...this.drag.size
            })
          }
          break
        case 'dragEnd': {
          if (!this.drag) break
          const p = screen.getCursorScreenPoint()
          const display = screen.getDisplayNearestPoint(p)
          const area = display.workArea
          position.displayId = display.id
          position.side = p.x < area.x + area.width / 2 ? 'left' : 'right'
          const center = this.drag.origin.y + p.y - this.drag.cursor.y + (this.expanded ? 44 : 32)
          position.ratio = clamp((center - area.y) / area.height, 0, 1)
          this.drag = undefined
          this.place()
          try { this.store?.set('location', position) }
          catch (error) { logger.warn('dock', 'position save failed', error) }
          break
        }
        case 'dragCancel':
          this.drag = undefined
          this.place()
          break
        default: throw new UserError('无效的小窗操作')
      }
    } catch (error) { this.fail(error) }
    return position.side
  }
}
