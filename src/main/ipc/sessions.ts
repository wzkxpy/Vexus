import { SessionOverlapError, type SessionService } from '../database/session.service'
import type { SessionImportService } from '../services/sessionImport'
import { logger } from '../logger'
import { getSetting } from '../settings'
import { handle } from './handler'

export function registerSessionIPC(sessionService: SessionService, sessionImportService: SessionImportService) {
  handle('session:getPending', () => sessionService.listPending(getSetting('ignoreShortSessionSeconds')))
  handle('session:recover', (_, id, edit) => sessionService.recover(id, edit))
  handle('session:discard', (_, id) => sessionService.discardPending(id))
  handle('getGameSessions', (_, gameId) => sessionService.getGameSessions(gameId))
  for (const channel of ['addSession', 'updateSession'] as const) {
    handle(channel, (_, session) => {
      try {
        sessionService[channel](session)
        return { success: true }
      } catch (error) {
        // 手动保存发生冲突时直接返回校验结果，避免 Electron 再次打印异常堆栈。
        if (!(error instanceof SessionOverlapError)) throw error
        logger.warn('ipc', '游玩记录时间重叠', { channel, gameId: session.gameId, sessionId: session.id })
        return { success: false, message: error.message }
      }
    })
  }
  handle('deleteSession', (_, id) => sessionService.deleteSession(id))
  handle('importSessions', (_, gameId, text) => sessionImportService.import(gameId, text))
  handle('assignTagToRoute', (_, gameId, tag, routeId) => sessionService.assignTagToRoute(gameId, tag, routeId))

  handle('getPlaytimeGlobals', () => sessionService.getPlaytimeGlobals())
  handle('getPlaytimeRange', (_, ...dates) => sessionService.getPlaytimeRange(...dates))
}
