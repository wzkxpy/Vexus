import { SessionRepository, type SessionStatsRow } from "./session.repo";
import { RouteRepository } from "./route.repo";
import type { Session, SessionCheckpoint, PendingSession, RecoveryEdit } from "@/shared/types";
import type { PlaytimeDayRow, PlaytimeGlobals, PlaytimeHeatmapDay, PlaytimeRangeData } from "@/shared/types";
import { formatLocalDate } from "@/shared/utils";
import {
  addDaysToDateString,
  splitSessionByLocalDay,
  splitSessionByHour,
  weekdayIndex,
  type SessionTimeFields
} from "@/shared/utils/playtime";
import { UserError } from '../utils/errors';


export class SessionOverlapError extends UserError {
  constructor() {
    super('与当前游戏其他游玩记录的时间重叠，请调整时间后保存。')
  }
}

export class SessionService {
  constructor(
    private repo: SessionRepository,
    private routeRepo: RouteRepository
  ) {}

  saveCheckpoint(point: SessionCheckpoint, final = false) {
    this.repo.saveCheckpoint(point, final ? 'pending' : 'running')
  }

  ignoreCheckpoint(id: string) {
    this.repo.removeCheckpoint(id, 'running')
  }

  listPending(threshold: number): PendingSession[] {
    return this.repo.pending().map(point => ({
      ...point, short: point.duration < threshold, routes: this.repo.recoveryRoutes(point.gameId)
    }))
  }

  discardPending(id: string) {
    if (typeof id !== 'string' || !this.repo.removeCheckpoint(id, 'pending')) {
      throw new UserError('该记录已处理或不存在。')
    }
  }

  recover(id: string, edit?: RecoveryEdit) {
    const point = typeof id === 'string' && this.repo.pending(id)[0]
    if (!point) throw new UserError('该记录已处理或不存在。')
    if (edit !== undefined) {
      if (!edit || typeof edit.startedAt !== 'string' || typeof edit.endedAt !== 'string' ||
          (edit.routeId !== null && (typeof edit.routeId !== 'string' || !this.routeRepo.belongsToGame(edit.routeId, point.gameId)))) {
        throw new UserError('请检查时间和所选线路。')
      }
      const start = Date.parse(edit.startedAt)
      const end = Date.parse(edit.endedAt)
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end > Date.now() ||
          end - start > Math.max(31 * 86400000, point.duration * 1000 + 999)) {
        throw new UserError('请检查起止时间，结束时间不能晚于现在，手动调整最多支持 31 天。')
      }
      point.startedAt = new Date(start).toISOString()
      point.endedAt = new Date(end).toISOString()
      point.routeId = edit.routeId
    }
    this.commitAutomatic(point)
  }

  commitAutomatic(point: SessionCheckpoint) {
    const start = Date.parse(point.startedAt)
    const end = Date.parse(point.endedAt)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new UserError('游玩时间无效，请编辑后恢复。')
    this.repo.commitCheckpoint(point.id, () => {
      // 普通跨午夜仍是一条记录；超过单条 24 小时上限才按连续区间分段。
      let from = start
      do {
        const to = Math.min(from + 86400000, end)
        this.addSession({
          id: from === start ? point.id : crypto.randomUUID(),
          gameId: point.gameId, routeId: point.routeId, routeTag: null, source: 'auto',
          startedAt: new Date(from).toISOString(), endedAt: new Date(to).toISOString(),
          playDate: formatLocalDate(new Date(from)), duration: Math.floor((to - from) / 1000)
        })
        from = to
      } while (from < end)
    })
  }

  addSession(session: Session) {
    this.validateSession(session)
    this.repo.add(this.normalizeTag(session));
  }

  deleteSession(id: string) {
    this.repo.delete(id);
  }

  updateSession(session: Session) {
    const gameId = this.repo.getGameId(session.id)
    if (!gameId) throw new UserError('Session not found')
    if (gameId !== session.gameId) throw new UserError('Session game id mismatch')
    this.validateSession(session)
    this.repo.update(this.normalizeTag(session))
  }

  // 将同一标签下的待绑定记录一次性关联到线路。
  assignTagToRoute(gameId: string, tag: string, routeId: string) {
    if (typeof gameId !== 'string' || typeof tag !== 'string' || typeof routeId !== 'string') {
      throw new UserError('Invalid route tag mapping')
    }
    const normalizedTag = tag.trim()
    if (!gameId || !normalizedTag || !routeId) {
      throw new UserError('Game, tag and route ids required')
    }
    if (normalizedTag.length > 80) throw new UserError('Invalid route tag')
    if (!this.routeRepo.belongsToGame(routeId, gameId)) {
      throw new UserError('Route does not belong to game')
    }
    this.repo.assignTagToRoute(gameId, normalizedTag, routeId)
  }

  getGameSessions(gameId: string) {
    return this.repo.getByGame(gameId);
  }

  // 全局统计：今日时长、连续天数、时段/星期分布、52 周热力图。
  getPlaytimeGlobals(): PlaytimeGlobals {
    const rows = this.repo.listAllForStats()
    const secondsByDate = new Map<string, number>()
    const hourSeconds = new Array<number>(24).fill(0)

    for (const row of rows) {
      const fields = statsRowToTimeFields(row)
      for (const part of splitSessionByLocalDay(fields)) {
        secondsByDate.set(part.date, (secondsByDate.get(part.date) ?? 0) + part.seconds)
      }
      for (const part of splitSessionByHour(fields)) {
        hourSeconds[part.hour] += part.seconds
      }
    }

    const weekdaySeconds = new Array<number>(7).fill(0)
    for (const [date, seconds] of secondsByDate) {
      weekdaySeconds[weekdayIndex(date)] += seconds
    }

    const today = new Date()
    const todayKey = formatLocalDate(today)

    // 热力图窗口：完整覆盖一年。从今天往前 52 周，再对齐到所在周的周一（约 53 列）。
    const reference = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    reference.setDate(reference.getDate() - 52 * 7)
    const windowStart = new Date(reference)
    windowStart.setDate(windowStart.getDate() - ((windowStart.getDay() + 6) % 7))
    const heatmapDays: PlaytimeHeatmapDay[] = []
    for (const cursor = new Date(windowStart); ; cursor.setDate(cursor.getDate() + 1)) {
      const key = formatLocalDate(cursor)
      heatmapDays.push({ date: key, seconds: secondsByDate.get(key) ?? 0 })
      if (key >= todayKey) break
    }

    // 连续天数：今天玩了从今天数，否则从昨天数。
    let streakDays = 0
    const streakCursor = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    if ((secondsByDate.get(formatLocalDate(streakCursor)) ?? 0) <= 0) {
      streakCursor.setDate(streakCursor.getDate() - 1)
    }
    while ((secondsByDate.get(formatLocalDate(streakCursor)) ?? 0) > 0) {
      streakDays += 1
      streakCursor.setDate(streakCursor.getDate() - 1)
    }

    return {
      todaySeconds: secondsByDate.get(todayKey) ?? 0,
      streakDays,
      hourSeconds,
      weekdaySeconds,
      heatmapDays
    }
  }

  // 指定周期与上一周期的游玩数据；跨午夜会话在周期边界处按日拆分。
  getPlaytimeRange(
    startDate: string,
    endDate: string,
    previousStartDate: string,
    previousEndDate: string
  ): PlaytimeRangeData {
    for (const value of [startDate, endDate, previousStartDate, previousEndDate]) {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new UserError('Invalid date range')
      }
    }

    const queryStart = previousStartDate < startDate ? previousStartDate : startDate
    const queryEnd = previousEndDate > endDate ? previousEndDate : endDate
    // 会话可能开始于范围前一天深夜，查询时向前多取一天。
    const rows = this.repo.listRangeForStats(addDaysToDateString(queryStart, -1), queryEnd)

    const buckets = new Map<string, PlaytimeDayRow>()
    let previousSeconds = 0
    for (const row of rows) {
      for (const part of splitSessionByLocalDay(statsRowToTimeFields(row))) {
        if (part.date >= startDate && part.date <= endDate) {
          const key = `${part.date}|${row.gameId}`
          const bucket = buckets.get(key)
          if (bucket) bucket.seconds += part.seconds
          else buckets.set(key, { date: part.date, gameId: row.gameId, seconds: part.seconds })
        } else if (part.date >= previousStartDate && part.date <= previousEndDate) {
          previousSeconds += part.seconds
        }
      }
    }

    return { days: [...buckets.values()], previousSeconds }
  }

  importSessions(gameId: string, sessions: Session[]) {
    if (sessions.length === 0) {
      throw new UserError('没有可导入的游玩记录')
    }

    for (const session of sessions) {
      if (session.gameId !== gameId) {
        throw new UserError('Session game id mismatch')
      }
      this.validateSessionFields(session)
    }

    // 覆盖时旧记录会被删除，只需保证新批次内部不存在时间重叠。
    this.validateNoOverlap(sessions)
    return this.repo.importForGame(gameId, sessions.map(session => this.normalizeTag(session)))
  }

/**************************************************/

  private validateSession(session: Session) {
    this.validateSessionFields(session)
    if (!session.startedAt || !session.endedAt) return
    const start = Date.parse(session.startedAt)
    const end = Date.parse(session.endedAt)
    // 单条新增或修改时，需要与数据库中的现有记录比较。
    const sessions = this.getGameSessions(session.gameId)
    for (const existing of sessions) {
      if (existing.id === session.id) continue
      if (!existing.startedAt || !existing.endedAt) continue
      // 检测时间重叠
      const existingStart = Date.parse(existing.startedAt)
      const existingEnd = Date.parse(existing.endedAt)
      if (start < existingEnd && end > existingStart) {
        throw new SessionOverlapError()
      }
    }
  }

  // 检查单条记录的字段有效性
  private validateSessionFields(session: Session) {
    if (!session.id) {
      throw new UserError('Session id required')
    }
    if (!session.gameId) {
      throw new UserError('Game id required')
    }
    if (session.routeId !== null) {
      if (typeof session.routeId !== 'string' || !session.routeId) {
        throw new UserError('Invalid route id')
      }
      if (!this.routeRepo.belongsToGame(session.routeId, session.gameId)) {
        throw new UserError('Route does not belong to game')
      }
    }
    if (session.routeTag !== null) {
      if (typeof session.routeTag !== 'string' || !session.routeTag.trim() || session.routeTag.trim().length > 80) {
        throw new UserError('Invalid route tag')
      }
    }
    if (!['auto', 'manual', 'import'].includes(session.source)) {
      throw new UserError('Invalid session source')
    }
    if (!Number.isFinite(session.duration) || session.duration < 0 || session.duration > 86400) {
      throw new UserError('Duration cannot be negative or more than one day')
    }
    const hasStartedAt = session.startedAt !== null
    const hasEndedAt = session.endedAt !== null
    if (hasStartedAt !== hasEndedAt) {
      throw new UserError('Started at and ended at must both be provided')
    }
    if (!hasStartedAt || !hasEndedAt) return
    // 检测时间格式和逻辑
    const start = Date.parse(session.startedAt!)
    const end = Date.parse(session.endedAt!)
    if (!Number.isFinite(start) || !Number.isFinite(end)) { // isFinite 非无穷的数字
      throw new UserError('Invalid session time')
    }
    if (end < start) {
      throw new UserError('Ended at cannot be earlier than started at')
    }

  }

  // 标签只在记录未绑定线路时保留；绑定后由线路名重新派生。
  private normalizeTag(session: Session): Session {
    return {
      ...session,
      routeTag: session.routeId === null ? (session.routeTag?.trim() || null) : null
    }
  }

  // 检查批量导入的记录中是否存在时间重叠
  private validateNoOverlap(sessions: Session[]) {
    const timedSessions = sessions
      .filter(session => session.startedAt && session.endedAt)
      .sort((a, b) => Date.parse(a.startedAt!) - Date.parse(b.startedAt!))

    for (let index = 1; index < timedSessions.length; index += 1) {
      const previous = timedSessions[index - 1]
      const current = timedSessions[index]
      if (Date.parse(current.startedAt!) < Date.parse(previous.endedAt!)) {
        throw new UserError('导入的游玩记录存在时间重叠，请检查开始和结束时间。')
      }
    }
  }
  
}

function statsRowToTimeFields(row: SessionStatsRow): SessionTimeFields {
  return {
    playDate: row.localDate,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    duration: row.duration,
    routeId: null
  }
}
