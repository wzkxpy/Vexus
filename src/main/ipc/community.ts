import type { GameService } from '../database/game.service'
import {
  checkCommunitySource, communityAccount, refreshCommunityAccount, communitySubmissions,
  contribute, downloadRoutes, loginCommunity, logoutCommunity
} from '../services/community'
import { UserError } from '../utils/errors'
import { handle } from './handler'

export function registerCommunityIPC(gameService: GameService) {
  handle('communityAccount', (_, refresh) => refresh === true ? refreshCommunityAccount() : communityAccount())
  handle('loginCommunity', (_, input) => loginCommunity(input))
  handle('logoutCommunity', () => logoutCommunity())
  handle('communitySubmissions', () => communitySubmissions())
  handle('previewCommunityRoutes', async (_, gameId) => {
    const game = gameService.getGame(gameId)
    if (!game) throw new UserError('游戏不存在')
    const preview = await downloadRoutes(game)
    const current = gameService.getGame(gameId)
    if (!current) throw new UserError('游戏不存在')
    checkCommunitySource(current, preview.source)
    return preview
  })
  handle('submitCommunityRoutes', (_, gameId, input) => {
    const game = gameService.getGame(gameId)
    if (!game) throw new UserError('游戏不存在')
    return contribute(game, input)
  })
}
