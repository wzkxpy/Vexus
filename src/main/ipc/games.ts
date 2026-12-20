import type { GameService } from '../database/game.service'
import { isGameRunning, launchGame, stopGame } from '../services/launch'
import { UserError } from '../utils/errors'
import { handle } from './handler'

export function registerGameIPC(gameService: GameService) {
  handle('addGame', (_, game) => gameService.addGame(game))
  handle('deleteGame', (_, id) => {
    if (isGameRunning(id)) throw new UserError('请先停止游戏')
    return gameService.deleteGame(id)
  })
  handle('getGame', (_, id) => gameService.getGame(id))
  handle('getAllGames', () => gameService.getAllGames())
  handle('updateGame', (_, id, patch) => gameService.updateGame(id, patch))
  handle('updateCharacters', (_, gameId, characters) => {
    if (typeof gameId !== 'string' || !gameId || !Array.isArray(characters)) {
      throw new UserError('Invalid character update request')
    }
    return gameService.updateCharacters(gameId, characters)
  })
  handle('updateMedia', (_, gameId, type, sourcePath) => gameService.updateMedia(gameId, type, sourcePath))
  handle('renameSeries', (_, oldName, newName) => {
    if (typeof oldName !== 'string' || typeof newName !== 'string' || !oldName.trim() || !newName.trim()) {
      throw new UserError('Invalid series rename request')
    }
    return gameService.renameSeries(oldName, newName)
  })
  handle('deleteSeries', (_, name) => {
    if (typeof name !== 'string' || !name.trim()) {
      throw new UserError('Invalid series delete request')
    }
    return gameService.deleteSeries(name)
  })

  handle('launchGame', (_, gameId, exePath) => launchGame(gameId, exePath))
  handle('stopGame', (_, gameId, exePath) => stopGame(gameId, exePath))
}
