import { app, BrowserWindow, dialog } from 'electron'
import * as path from 'path'
import type { BackupService } from '../services/backup'
import { logger } from '../logger'
import { sendEvent } from './events'
import { handle } from './handler'

export function registerBackupIPC(backupService: BackupService) {
  handle('backup:export', async event => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '导出备份',
      defaultPath: path.join(app.getPath('documents'), backupFileName(new Date())),
      filters: [{ name: 'Vexus 备份', extensions: ['zip'] }]
    }
    const result = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { canceled: true }

    const exported = await backupService.export(result.filePath, progress => {
      if (event.sender.isDestroyed()) return
      try {
        sendEvent(event.sender, 'backup:progress', progress)
      } catch {
        // 窗口在导出期间关闭时忽略进度发送失败。
      }
    })
    logger.info('backup', 'export completed', { bytes: exported.bytes, path: exported.path })
    return { canceled: false, path: exported.path, bytes: exported.bytes }
  })
}

function backupFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `Vexus-Backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`
}
