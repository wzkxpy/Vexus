import { BrowserWindow, shell } from 'electron'
import { GAME_ENTRY_SITES, GAME_METADATA_SECTIONS, type GameMetadataSection, type ProviderSource } from '@/shared/types'
import { gameEntryUrl } from '@/shared/utils/gameLinks'
import type { GameService } from '../database/game.service'
import { searchGames, fetchGame, buildGame } from '../providers/manager'
import { importGameMedian } from '../providers/erogame/officialSession'
import { getSetting } from '../settings'
import { logger } from '../logger'
import { UserError } from '../utils/errors'
import { clipText, handle } from './handler'

export function registerProviderIPC(gameService: GameService) {
  handle('openGameEntry', async (_, gameId, source) => {
    const site = GAME_ENTRY_SITES.find(site => site.source === source)
    if (!site) throw new UserError('不支持的条目网站')
    if (typeof gameId !== 'string' || !gameId) throw new UserError('无效的游戏 ID')
    // 只接受本地条目及数据源，避免向渲染进程开放任意网址。
    const game = gameService.getGame(gameId)
    const url = game && gameEntryUrl(game.externalIds, site.source)
    if (!url) throw new UserError('未找到有效的数据源 ID')
    await shell.openExternal(url)
  })
  handle('searchGames', async (_, source, keyword) => {
    const provider = requireProviderSource(source)
    if (typeof keyword !== 'string') {
      throw new UserError('Invalid search request')
    }
    const results = await searchGames(provider, keyword)
    if (!results.length) logger.warn('ipc', '按名称搜索无结果', { source: provider, keyword: clipText(keyword) })
    return results
  })
  handle('fetchGame', async (_, source, subjectId) => {
    const provider = requireProviderSource(source)
    if (typeof subjectId !== 'string' || !subjectId.trim()) {
      throw new UserError('Invalid game lookup request')
    }
    const result = await fetchGame(provider, subjectId)
    if (!result) logger.warn('ipc', '按 ID 搜索无结果', { source: provider, sourceId: clipText(subjectId) })
    return result
  })
  handle('buildGame', async (_, source, sourceId) => {
    const provider = requireProviderSource(source)
    if (typeof sourceId !== 'string' || !sourceId.trim()) {
      throw new UserError('Invalid build game request')
    }
    return await buildGame(provider, sourceId)
  })
  handle('fetchGameSection', async (_, gameId, section, source) => {
    if (
      typeof gameId !== 'string' ||
      !gameId ||
      typeof section !== 'string' ||
      !isGameMetadataSection(section)
    ) {
      throw new UserError('Invalid metadata section request')
    }
    const provider = requireProviderSource(source)
    return gameService.fetchMetadataSection(gameId, section, provider)
  })
  handle('fetchGameScores', async (event, gameId) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent || typeof gameId !== 'string' || !gameId) {
      throw new UserError('Invalid game scores request')
    }
    return gameService.fetchExternalScores(gameId, id => importGameMedian(parent, id, getSetting('proxy'), 'background'))
  })
  handle('importErogameScore', async (event, gameId) => {
    const parent = BrowserWindow.fromWebContents(event.sender)
    const id = typeof gameId === 'string' && gameId && gameService.getGame(gameId)?.externalIds.erogameId
    if (!parent || !id) throw new UserError('未设置批评空间 ID')
    return importGameMedian(parent, id, getSetting('proxy'), 'manual')
  })
}

function isGameMetadataSection(value: string): value is GameMetadataSection {
  return (GAME_METADATA_SECTIONS as readonly string[]).includes(value)
}

function isProviderSource(value: string): value is ProviderSource {
  return value === 'bangumi' || value === 'vndb'
}

function requireProviderSource(value: unknown): ProviderSource {
  if (typeof value !== 'string' || !isProviderSource(value)) {
    throw new UserError('Invalid provider source')
  }
  return value
}
