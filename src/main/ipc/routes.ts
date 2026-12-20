import type { GameService } from '../database/game.service'
import type { RouteService } from '../database/route.service'
import type { RouteTreeService } from '../services/routeTree'
import { checkCommunitySource } from '../services/community'
import { isGameRunning } from '../services/launch'
import { UserError } from '../utils/errors'
import { handle } from './handler'

export function registerRouteIPC(gameService: GameService, routeService: RouteService, routeTreeService: RouteTreeService) {
  handle('getGameRouteTree', (_, gameId) => {
    if (typeof gameId !== 'string' || !gameId) throw new UserError('Invalid game id')
    return routeTreeService.get(gameId)
  })
  handle('saveGameRouteTree', (_, gameId, routes, tree, resetLockIds = [], source) => {
    if (typeof gameId !== 'string' || !gameId) throw new UserError('Invalid game id')
    if (source) {
      const game = gameService.getGame(gameId)
      if (!game || isGameRunning(gameId)) throw new UserError('游戏不存在或正在运行，暂时无法替换线路')
      checkCommunitySource(game, source)
    }
    return routeTreeService.save(gameId, routes, tree, resetLockIds)
  })
  handle('updateRouteStatus', (_, gameId, routeId, status) => routeService.updateRouteStatus(gameId, routeId, status))
}
