import type { Game, GameEntrySite } from '@/shared/types'
import { normalizeVndbId } from './vndb'

// 悬停预览和主进程打开网址共用同一规则，旧数据中无效的 ID 不生成链接。
export function gameEntryUrl(ids: Game['externalIds'], source: GameEntrySite): string | undefined {
  if (source === 'steam') {
    const id = ids.steamId?.trim()
    if (id && /^\d+$/.test(id)) return `https://store.steampowered.com/app/${id}/`
  }
  if (source === 'bangumi') {
    const id = ids.bgmId?.trim()
    if (id && /^\d+$/.test(id)) return `https://bgm.tv/subject/${id}`
  }
  if (source === 'vndb' && ids.vndbId) {
    try {
      return `https://vndb.org/${normalizeVndbId(ids.vndbId)}`
    } catch {
      return undefined
    }
  }
}
