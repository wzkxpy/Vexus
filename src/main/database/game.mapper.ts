// src/main/database/game.mapper.ts
import type { Game, GamePatch, NewGame } from '@/shared/types'
import { UserError } from '../utils/errors'

export type PreparedGame = Omit<NewGame, 'media' | 'characters'> & Pick<Game, 'media' | 'characters'>

export function newGameToRow(game: PreparedGame) { // add
  return {
    id: game.id as string,
    // 名称 & 简介
    original_title: game.originalTitle,
    localized_title: game.localizedTitle ?? null,
    title_split: JSON.stringify(game.titleSplit),
    description: game.description ?? null,
    tags: game.tags ? JSON.stringify(game.tags) : null,

    // 基本信息
    developer: game.basicInfo.developer ?? null,
    publisher: game.basicInfo.publisher ?? null,
    release_date: game.basicInfo.releaseDate ?? null,
    estimated_time: game.basicInfo.estimatedTime ?? null,

    erogame_score: game.externalScore.erogame ?? null,
    bgm_score: game.externalScore.bgm ?? null,
    vndb_score: game.externalScore.vndb ?? null,

    // 外部 ID
    bgm_id: game.externalIds.bgmId ?? null,
    vndb_id: game.externalIds.vndbId ?? null,
    erogame_id: game.externalIds.erogameId ?? null,
    steam_id: game.externalIds.steamId ?? null,

    // 媒体路径
    cover_path: game.media.coverPath ?? null,
    banner_path: game.media.bannerPath ?? null,
    icon_path: game.media.iconPath ?? null,

    // Staff
    planner: game.staff.planner ?? null,
    scenario: game.staff.scenario ?? null,
    artist: game.staff.artist ?? null,
    music: game.staff.music ?? null,

    // 角色信息
    characters: game.characters ? JSON.stringify(game.characters) : null,

    // 设置项
    nsfw: game.settings?.nsfw ? 1 : 0
  }
}

// SQL 列名只能来自此表，不能直接使用 IPC 传来的字段名。
const editColumns = {
  originalTitle: 'original_title', localizedTitle: 'localized_title', sortNum: 'sort_num',
  titleSplit: 'title_split', description: 'description', tags: 'tags', series: 'series',
  isFanDisc: 'is_fd', aspectRatio: 'aspect_ratio', guide: 'guide', exePath: 'exe_path',
  basicInfo: {
    developer: 'developer', publisher: 'publisher', releaseDate: 'release_date', estimatedTime: 'estimated_time'
  },
  externalScore: { erogame: 'erogame_score', bgm: 'bgm_score', vndb: 'vndb_score' },
  externalIds: { bgmId: 'bgm_id', vndbId: 'vndb_id', erogameId: 'erogame_id', steamId: 'steam_id' },
  staff: { planner: 'planner', scenario: 'scenario', artist: 'artist', music: 'music' },
  record: { playStatus: 'play_status', personalScore: 'personal_score', extraPlaytime: 'extra_playtime' },
  settings: { nsfw: 'nsfw', magpie: 'magpie' }
} satisfies { [K in keyof GamePatch]-?: string | Record<keyof NonNullable<GamePatch[K]>, string> }

function editValue(column: string, value: unknown) {
  if (column === 'title_split' || column === 'tags') {
    if (value == null) return null
    if (!Array.isArray(value) || (column === 'tags'
      ? !value.every(item => typeof item === 'string')
      : value.length !== 4 || !value.every(item => item === null || Number.isInteger(item)))) {
      throw new UserError('无效的列表字段')
    }
    return JSON.stringify(value)
  }
  if (column === 'is_fd' || column === 'nsfw' || column === 'magpie') {
    if (typeof value !== 'boolean') throw new UserError('无效的开关值')
    return Number(value)
  }
  if (column === 'extra_playtime' && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)) {
    throw new UserError('无效的额外游玩时长')
  }
  if (column === 'play_status' && !['NotStarted', 'Playing', 'OnHold', 'Completed'].includes(String(value))) {
    throw new UserError('无效的游玩状态')
  }
  if (value == null) return null
  if (column.endsWith('_score') || column === 'sort_num' || column === 'extra_playtime') {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  } else if (typeof value === 'string') return value
  throw new UserError('无效的游戏字段值')
}

export function gamePatchToRow(patch: GamePatch) {
  const row: Record<string, string | number | null> = {}
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.prototype.hasOwnProperty.call(editColumns, key)) throw new UserError('不支持的游戏字段')
    const column = editColumns[key as keyof GamePatch]
    if (typeof column === 'string') {
      row[column] = editValue(column, value)
      continue
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new UserError('无效的游戏分区')
    for (const [field, item] of Object.entries(value)) {
      if (!Object.prototype.hasOwnProperty.call(column, field)) throw new UserError('不支持的游戏子字段')
      const name = (column as Record<string, string>)[field]
      row[name] = editValue(name, item)
    }
  }
  if (!Object.keys(row).length) throw new UserError('没有可更新的游戏字段')
  return row
}

export function rowToGame(row: any): Game { // get
  return {
    id: row.id,

    originalTitle: row.original_title,
    localizedTitle: row.localized_title,
    sortNum: row.sort_num,
    titleSplit: safeParse(row.title_split, [null, null, null, null]),

    description: row.description,
    tags: safeParse(row.tags, []),
    series: row.series ?? undefined,
    isFanDisc: Boolean(row.is_fd),
    aspectRatio: row.aspect_ratio,
    guide: row.guide,

    basicInfo: {
      developer: row.developer,
      publisher: row.publisher,
      releaseDate: row.release_date,
      estimatedTime: row.estimated_time,
    },

    externalScore: {
      erogame: row.erogame_score,
      bgm: row.bgm_score,
      vndb: row.vndb_score,
    },

    externalIds: {
      bgmId: row.bgm_id,
      vndbId: row.vndb_id,
      erogameId: row.erogame_id,
      steamId: row.steam_id,
    },

    exePath: row.exe_path,

    media: {
      coverPath: row.cover_path ?? undefined,
      bannerPath: row.banner_path ?? undefined,
      iconPath: row.icon_path ?? undefined,
    },

    staff: {
      planner: row.planner,
      scenario: row.scenario,
      artist: row.artist,
      music: row.music,
    },

    characters: safeParse(row.characters, []),

    record: {
      addedAt: row.added_at,
      lastRunAt: row.last_run_at,
      extraPlaytime: row.extra_playtime,
      playStatus: row.play_status,
      personalScore: row.personal_score,
      sessionPlaytime: row.session_playtime,
      sessionCount: row.session_count,
    },

    settings: {
      nsfw: Boolean(row.nsfw),
      magpie: Boolean(row.magpie),
    }
  }
}


function safeParse<T>(value: string | null, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}
