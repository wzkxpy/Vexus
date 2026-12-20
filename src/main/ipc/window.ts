import { ipcMain, type BrowserWindow } from 'electron'
import type { WindowCommand } from '@/shared/ipc'
import type { PlayDock } from '../services/playDock'
import { isGameRunning } from '../services/launch'
import { UserError } from '../utils/errors'
import { handle } from './handler'

export function registerWindowIPC(win: BrowserWindow, dock: PlayDock) {
  handle('window:enterDock', event => {
    if (event.sender !== win.webContents || !isGameRunning()) throw new UserError('没有正在运行的游戏')
    return dock.enter()
  })
  handle('dock:snapshot', event => dock.snapshot(event.sender))
  handle('dock:capture', event => dock.capture(event.sender))
  handle('dock:resizeNote', (event, height) => dock.resizeNote(event.sender, height))
  handle('dock:writeNote', (event, id, original, text) =>
    dock.writeNote(event.sender, id, original, text))
  handle('dock:stopGame', event => dock.requestStop(event.sender))
  handle('dock:act', (event, action) => dock.act(event.sender, action))

  const commands: Record<WindowCommand, () => void> = {
    'window:minimize': () => win.minimize(),
    'window:maximize': () => win.isMaximized() ? win.unmaximize() : win.maximize(),
    'window:close': () => win.close()
  }
  for (const [channel, run] of Object.entries(commands)) ipcMain.on(channel, run)
}
