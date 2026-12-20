import { randomUUID } from 'node:crypto'
import type { MemoryDraft } from '@/shared/types/memory'
import type { MediaService } from '../services/media'
import type { RouteRepository } from './route.repo'
import type { MemoryRepository } from './memory.repo'
import { UserError } from '../utils/errors'

export class MemoryService {
  constructor(private repo: MemoryRepository, private routes: RouteRepository, private media: MediaService) {}

  list(gameId: string) { return this.repo.list(gameId) }

  routeLabel(gameId: string, routeId: string) {
    return this.routes.getLabel(gameId, routeId)
  }

  writeNote(gameId: string, id: string, original: string, text: string) {
    if (typeof text !== 'string' || typeof original !== 'string') throw new UserError('无效的感想')
    const item = this.existing(gameId, id)
    if (item.note !== original) throw new UserError('感想已更新，请先复制文字并回到主窗口核对')
    this.repo.writeNote(gameId, id, text)
  }

  private existing(gameId: string, id: string) {
    const item = this.repo.find(gameId, id)
    if (!item) throw new UserError('回忆不存在，请刷新后重试')
    return item
  }

  capture(gameId: string, routeId: string | null, capturedAt: number, image: Uint8Array) {
    return this.save(gameId, null, { routeId, capturedAt, note: '' }, image, true)
  }

  async save(gameId: string, id: string | null, draft: MemoryDraft, image?: Uint8Array, capture = false) {
    if (!draft || typeof draft.note !== 'string' || !Number.isSafeInteger(draft.capturedAt)
      || !Number.isFinite(new Date(draft.capturedAt).getTime())
      || (draft.routeId !== null && typeof draft.routeId !== 'string')) throw new UserError('无效的回忆信息')
    if (id === null && !image) throw new UserError('请选择一张图片')
    const prepared = image ? await this.media.prepareMemory(gameId, image) : undefined
    try {
      // 编码期间线路或原记录可能已被删除，落库前再检查一次。
      const previous = id === null ? undefined : this.existing(gameId, id)
      let routeId = draft.routeId
      if (routeId !== null && !this.routes.belongsToGame(routeId, gameId)) {
        if (!capture) throw new UserError('所选线路不属于当前游戏或已删除')
        routeId = null
      }
      const item = {
        id: id ?? randomUUID(), gameId, routeId, note: draft.note, capturedAt: draft.capturedAt,
        imagePath: prepared?.imagePath ?? previous!.imagePath
      }
      if (previous) this.repo.update(item)
      else this.repo.insert(item)
      if (previous && prepared) this.media.removePrevious(gameId, 'memory', previous.imagePath)
      return item
    } catch (error) {
      if (prepared) this.media.discardPreparedMedia(prepared)
      throw error
    }
  }

  remove(gameId: string, id: string) {
    const item = this.existing(gameId, id)
    this.repo.remove(gameId, id)
    this.media.removePrevious(gameId, 'memory', item.imagePath)
  }
}
