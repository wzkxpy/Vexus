// src/shared/types/game.ts

export const GAME_MEDIA_TYPES = ['cover', 'banner', 'icon'] as const
export type GameMediaType = typeof GAME_MEDIA_TYPES[number]

// 支持跳转的网站与支持搜索、拉取元数据的数据源分别维护。
export const GAME_ENTRY_SITES = [
  { source: 'bangumi', label: 'Bangumi' },
  { source: 'vndb', label: 'VNDB' },
  { source: 'steam', label: 'Steam' }
] as const
export type GameEntrySite = typeof GAME_ENTRY_SITES[number]['source']

export type UpdateMedia = (gameId: string, type: GameMediaType, sourcePath: string | null) => Promise<string | null>

export type LaunchGameResult =
  | { success: true; pid: number; startedAtMs: number }
  | { success: false; reason: 'missing-executable' }

export interface Game {
  // 基础
  id: string              // UUID v4
  originalTitle: string   // 原始标题
  localizedTitle?: string // 本地化标题
  sortNum?: number        // 排序数字, 整数
  titleSplit: TitleSplit    // 切分主副标题的索引 

  description?: string   // 游戏简介
  tags?: string[]        // 游戏标签
  series?: string        // 系列名称，空表示未归入系列
  isFanDisc?: boolean    // Fan Disc 标记
  aspectRatio: '16:9' | '4:3'
  guide?: string         // 游戏攻略

  // 基本信息
  basicInfo: {
    developer?: string      // 开发商
    publisher?: string      // 发行商
    releaseDate?: string    // 发行时间 yyyy-mm-dd
    estimatedTime?: string  // 预计游戏时长，xxhxxm；不足 1 小时为 xxm，分钟为 0 时仅 xxh
  }
  // 外部评分
  externalScore: {
    erogame?: number   // 0 – 100
    bgm?: number       // 0 – 10
    vndb?: number      // 0 – 10
  }

  // 外部信息源 ID
  externalIds: {
    bgmId?: string
    vndbId?: string
    erogameId?: string
    steamId?: string
  }

  // 安装路径
  exePath?: string

  // 媒体资源路径
  media: {
    coverPath?: string
    bannerPath?: string
    iconPath?: string
  }
  // staff信息
  staff: {
    planner?: string
    scenario?: string
    artist?: string
    music?: string
  }
  // 角色信息
  characters?: Character[]

  // 个人记录
  record: {
    addedAt: string           // ISO datetime
    lastRunAt?: string        // ISO datetime
    playStatus: PlayStatus    // 游玩状态
    personalScore?: number    // 个人评分
    sessionCount: number      // 游玩次数
    sessionPlaytime: number   // 计时游玩时长
    extraPlaytime: number     // 额外的游玩时长
  }

  settings: {
    nsfw: boolean
    magpie: boolean
  }
}


// 普通编辑仅允许修改这些字段。未提交的子字段保持原值，媒体、角色和计时统计走专用流程。
export type GamePatch = Partial<Omit<Game, 'id' | 'media' | 'characters' | 'record' | 'settings'>> & {
  record?: Partial<Pick<Game['record'], 'playStatus' | 'personalScore' | 'extraPlaytime'>>
  settings?: Partial<Game['settings']>
}

// 新建游戏时的类型
export interface NewGame {
  // 基础
  id: string
  originalTitle: string
  localizedTitle?: string
  titleSplit: TitleSplit
  description?: string
  tags?: string[]
  // 基本信息
  basicInfo: {
    developer?: string
    publisher?: string
    releaseDate?: string
    estimatedTime?: string
  }
  // 外部评分
  externalScore: {
    erogame?: number   // 0 – 100
    bgm?: number       // 0 – 10
    vndb?: number      // 0 – 10
  }
  // 外部信息源 ID
  externalIds: {
    bgmId?: string
    vndbId?: string
    erogameId?: string
    steamId?: string
  }
  // 媒体资源路径
  media: {
    coverUrl?: string
    bannerUrl?: string
    iconUrl?: string
  }
  // staff信息
  staff: {
    planner?: string
    scenario?: string
    artist?: string
    music?: string
  }
  // 角色信息
  characters?: NewGameCharacter[]
  // 设置项
  settings: {
    nsfw?: boolean  // 已知 bgm.tv 数据源具有此标签
  }
}



// types
export type TitleSplit = [
  origMainEnd: number | null,
  origSubStart: number | null,
  locMainEnd: number | null,
  locSubStart: number | null
]

export type PlayStatus =
  | 'NotStarted'
  | 'Playing'
  | 'OnHold'
  | 'Completed'

export interface Character {
  name: string
  voiceActor: string
  avatarPath?: string
}

export interface NewGameCharacter {
  uuid: string
  name: string
  voiceActor: string
  avatarUrl?: string
}

export interface ExternalScore {
  erogame?: number   // 0 – 100
  bgm?: number       // 0 – 10
  vndb?: number      // 0 – 10
}
