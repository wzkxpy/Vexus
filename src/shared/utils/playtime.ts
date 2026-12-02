import { formatLocalDate } from '@/shared/utils'

// 统计拆分只需要时间与归属字段，Session 完整结构也满足该形状。
export interface SessionTimeFields {
  playDate: string
  startedAt: string | null
  endedAt: string | null
  duration: number
  routeId: string | null
}

export interface SessionDayPart {
  date: string
  seconds: number
  routeId: string | null
}

// 会话只保存一个 playDate；统计时按本地午夜拆分，并保证各部分秒数之和等于原时长。
export function splitSessionByLocalDay(session: SessionTimeFields): SessionDayPart[] {
  const fallback = [{
    date: session.playDate,
    seconds: session.duration,
    routeId: session.routeId
  }]
  if (!session.startedAt || !session.endedAt || session.duration <= 0) return fallback

  const start = Date.parse(session.startedAt)
  const end = Date.parse(session.endedAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return fallback

  const parts: SessionDayPart[] = []
  let cursor = start
  let remaining = session.duration
  while (cursor < end) {
    const nextMidnight = new Date(cursor)
    nextMidnight.setHours(24, 0, 0, 0)
    const boundary = Math.min(end, nextMidnight.getTime())
    const isLast = boundary === end
    const seconds = isLast
      ? remaining
      : Math.min(remaining, Math.round(session.duration * ((boundary - start) / (end - start))))

    parts.push({
      date: formatLocalDate(new Date(cursor)),
      seconds,
      routeId: session.routeId
    })
    remaining -= seconds
    cursor = boundary
  }
  return parts
}

export interface SessionHourPart {
  hour: number
  seconds: number
}

// 按本地整点拆分时长；无起止时间的记录无法归入时段统计。
export function splitSessionByHour(session: SessionTimeFields): SessionHourPart[] {
  if (!session.startedAt || !session.endedAt || session.duration <= 0) return []

  const start = Date.parse(session.startedAt)
  const end = Date.parse(session.endedAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return []

  const parts: SessionHourPart[] = []
  let cursor = start
  let remaining = session.duration
  while (cursor < end) {
    const nextHour = new Date(cursor)
    nextHour.setMinutes(60, 0, 0)
    const boundary = Math.min(end, nextHour.getTime())
    const isLast = boundary === end
    const seconds = isLast
      ? remaining
      : Math.min(remaining, Math.round(session.duration * ((boundary - start) / (end - start))))

    parts.push({ hour: new Date(cursor).getHours(), seconds })
    remaining -= seconds
    cursor = boundary
  }
  return parts
}

// 本地日期字符串按本地日历解析，避免 Date 解析成 UTC 造成日期偏移。
export function parseLocalDate(date: string): Date {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function addDaysToDateString(date: string, days: number): string {
  const value = parseLocalDate(date)
  value.setDate(value.getDate() + days)
  return formatLocalDate(value)
}

// 周一 = 0，周日 = 6。
export function weekdayIndex(date: string): number {
  return (parseLocalDate(date).getDay() + 6) % 7
}
