import type { GameRepository } from './game.repo'
import { GAME_METADATA_SECTIONS, GAME_MEDIA_TYPES, type GameMediaType } from '@/shared/types'
import type {
  CharacterDraft,
  ExternalScoreFetchResult,
  Game,
  GamePatch,
  GameMetadataSection,
  NewGame,
  ProviderSource
} from '@/shared/types'
import type { MediaService } from '../services/media'
import type { VoiceActorAliasService } from '../services/voiceActorAlias'
import type { RouteTreeFileStore } from '../services/routeTreeFile'
import { fetchGameScores, fetchProviderSection } from '../providers/manager'
import { logger } from '../logger'
import { UserError } from '../utils/errors'


export class GameService {
  constructor(
    private repo: GameRepository,
    private mediaService: MediaService,
    private voiceActorAliases: VoiceActorAliasService,
    private routeTreeStore: RouteTreeFileStore
  ) {}

  // 同一游戏的导入、头像及媒体提交按请求顺序执行，失败不阻塞后续请求。
  private pendingMedia = new Map<string, Promise<void>>()

  private async serializeMedia<T>(id: string, work: () => Promise<T>): Promise<T> {
    const task = (this.pendingMedia.get(id) ?? Promise.resolve()).then(work)
    const done = task.then(() => {}, () => {})
    this.pendingMedia.set(id, done)
    try {
      return await task
    } finally {
      if (this.pendingMedia.get(id) === done) this.pendingMedia.delete(id)
    }
  }

  addGame(newGame: NewGame): Promise<string> {
    const { id, media, characters } = newGame
    return this.serializeMedia(id, async () => {
      if (this.repo.get(id)) throw new UserError('游戏已存在')
      // 新增时只接收远程图片，文件名及本地引用一律由主进程生成。
      const drafts = this.voiceActorAliases.normalizeCharacters(characters ?? [])
        .map(({ name, voiceActor, avatarUrl }) => ({ name, voiceActor, avatarUrl }))
      const prepared = await this.mediaService.prepareDownloads(id, media, drafts)
      try {
        return this.repo.add({
          ...newGame, media: prepared.media, characters: characters ? prepared.characters : undefined
        })
      } catch (error) {
        this.mediaService.discardPreparedMedia(prepared)
        throw error
      }
    })
  }

  deleteGame(id: string): boolean {
    if (this.pendingMedia.has(id)) throw new UserError('媒体正在保存，请稍后再删除游戏')
    // DB 是权威数据源：删除成功后再尽力清理外部资源，清理失败只记日志。
    const deleted = this.repo.delete(id)
    if (!deleted) return false

    try {
      this.mediaService.deleteGameMedia(id)
    } catch (error) {
      logger.error('media', 'failed to delete game media', { gameId: id, error })
    }

    try {
      this.routeTreeStore.remove(id)
    } catch (error) {
      logger.error('route-tree', 'failed to remove game route tree', { gameId: id, error })
    }

    return true
  }

  updateGame(id: string, patch: GamePatch): Game {
    if (typeof id !== 'string' || !id || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new UserError('无效的游戏编辑请求')
    }
    return this.repo.transaction(() => {
      this.repo.update(id, patch)
      const saved = this.repo.get(id)
      if (!saved) throw new UserError('游戏不存在')
      return saved
    })
  }

  async fetchMetadataSection(
    gameId: string,
    section: GameMetadataSection,
    source: ProviderSource
  ) {
    if (!GAME_METADATA_SECTIONS.includes(section)) {
      throw new Error('不支持的信息分区')
    }
    if (source !== 'bangumi' && source !== 'vndb') {
      throw new Error('不支持的数据源')
    }

    const game = this.repo.get(gameId)
    if (!game) throw new UserError('Game not found')

    const sourceId = source === 'bangumi' ? game.externalIds.bgmId : game.externalIds.vndbId
    if (!sourceId) {
      throw new UserError(`未设置 ${source === 'bangumi' ? 'Bangumi' : 'VNDB'} ID，请先编辑数据源 ID`)
    }
    const result = await fetchProviderSection(source, sourceId, section)
    if (result.section === 'characters') {
      return { ...result, value: this.voiceActorAliases.normalizeCharacters(result.value) }
    }
    return result
  }

  async fetchExternalScores(
    gameId: string,
    readErogameScore: (id: string) => Promise<number | null>
  ): Promise<ExternalScoreFetchResult> {
    const game = this.repo.get(gameId)
    if (!game) throw new UserError('Game not found')
    return fetchGameScores(game.externalIds, readErogameScore)
  }

  updateCharacters(gameId: string, characters: CharacterDraft[]): Promise<Game> {
    return this.serializeMedia(gameId, () => this.saveCharacters(gameId, characters))
  }

  private async saveCharacters(gameId: string, characters: CharacterDraft[]): Promise<Game> {
    const game = this.repo.get(gameId)
    if (!game) throw new UserError('Game not found')
    if (!Array.isArray(characters)) throw new UserError('无效的角色数据')

    const currentAvatarPaths = new Set(
      (game.characters ?? [])
        .map(character => character.avatarPath)
        .filter((value): value is string => Boolean(value))
    )
    for (const character of characters) {
      if (!character || typeof character.name !== 'string' || typeof character.voiceActor !== 'string') {
        throw new UserError('无效的角色数据')
      }
      if (character.avatarPath && !currentAvatarPaths.has(character.avatarPath)) {
        throw new UserError('无效的角色头像路径')
      }
      if (character.avatarUrl && typeof character.avatarUrl !== 'string') {
        throw new UserError('无效的角色头像地址')
      }
    }

    const normalizedCharacters = this.voiceActorAliases.normalizeCharacters(characters)
    const prepared = await this.mediaService.prepareDownloads(gameId, {}, normalizedCharacters)
    try {
      if (!this.repo.updateCharacters(gameId, prepared.characters)) throw new UserError('角色保存失败')
    } catch (error) {
      this.mediaService.discardPreparedMedia(prepared)
      throw error
    }

    const retained = new Set([...Object.values(game.media), ...prepared.characters.map(character => character.avatarPath)])
    for (const url of currentAvatarPaths) {
      if (!retained.has(url)) this.mediaService.removePrevious(gameId, 'avatar', url)
    }
    return this.repo.get(gameId)!
  }

  async updateMedia(gameId: string, type: GameMediaType, sourcePath: string | null): Promise<string | null> {
    if (!GAME_MEDIA_TYPES.includes(type) || typeof gameId !== 'string') throw new UserError('无效的媒体请求')
    return this.serializeMedia(gameId, async () => {
      const game = this.repo.get(gameId)
      if (!game) throw new UserError('游戏不存在')
      const field = `${type}Path` as const
      const previous = game.media[field]
      const prepared = sourcePath === null ? null : await this.mediaService.prepareLocal(gameId, type, sourcePath)
      const next = prepared?.media[field] ?? null
      try {
        if (!this.repo.updateMediaPath(gameId, type, next)) throw new UserError('媒体保存失败')
      } catch (error) {
        if (prepared) this.mediaService.discardPreparedMedia(prepared)
        throw error
      }

      // 数据库提交后清理失败只记日志，不能将已提交的文件当作失败回滚。
      game.media[field] = next ?? undefined
      if (previous && !Object.values(game.media).includes(previous) &&
          !game.characters?.some(character => character.avatarPath === previous)) {
        this.mediaService.removePrevious(gameId, type, previous)
      }
      return next
    })
  }

  getGame(id: string): Game | null {
    const game = this.repo.get(id)
    if (!game) return null
    return game
  }
  
  getAllGames(): Game[] {
    const games = this.repo.getAll()
    return games
  }

  // 系列只是 games.series 上的名字分组，重命名/删除均批量作用于同系列游戏。
  renameSeries(oldName: string, newName: string) {
    const from = oldName.trim()
    const to = newName.trim()
    if (!from || !to) throw new UserError('系列名称不能为空')
    if (from === to) return
    this.repo.transaction(() => {
      if (this.repo.seriesExists(to)) throw new UserError('已存在同名系列')
      this.repo.renameSeries(from, to)
    })
  }

  deleteSeries(name: string) {
    const seriesName = name.trim()
    if (!seriesName) throw new UserError('系列名称不能为空')
    this.repo.deleteSeries(seriesName)
  }
}
