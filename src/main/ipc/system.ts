import { clipboard, shell } from 'electron'
import * as fs from 'fs'
import { getLogDir } from '../logger'
import { openFolder } from '../services/launch'
import { UserError } from '../utils/errors'
import { handle } from './handler'

export function registerSystemIPC() {
  handle('openFolder', (_, exePath) => openFolder(exePath))
  handle('clipboard:writeText', (_, text) => {
    if (typeof text !== 'string') throw new UserError('Invalid clipboard text')
    clipboard.writeText(text)
  })

  handle('logs:openFolder', async () => {
    const dir = getLogDir()
    fs.mkdirSync(dir, { recursive: true })
    const error = await shell.openPath(dir)
    if (error) throw new Error(error)
    return { success: true }
  })
}
