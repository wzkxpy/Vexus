// 某天某个游戏的游玩秒数（跨午夜会话已按日拆分）。
export interface PlaytimeDayRow {
  date: string
  gameId: string
  seconds: number
}

export interface PlaytimeHeatmapDay {
  date: string
  seconds: number
}

export interface PlaytimeGlobals {
  todaySeconds: number
  // 从今天（今天未玩则从昨天）往前连续有记录的天数。
  streakDays: number
  // 每天 0-23 时的累计秒数，全部历史。
  hourSeconds: number[]
  // 周一 = 0，周日 = 6，全部历史。
  weekdaySeconds: number[]
  // 完整一年（今天往前 52 周再对齐到周一），从周一开始按日排列，约 53 周。
  heatmapDays: PlaytimeHeatmapDay[]
}

export interface PlaytimeRangeData {
  // 当前范围内按日、按游戏聚合的秒数。
  days: PlaytimeDayRow[]
  // 上一周期总秒数，用于环比。
  previousSeconds: number
}
