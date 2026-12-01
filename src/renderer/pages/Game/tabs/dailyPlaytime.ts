import type { Session } from '@/shared/types'
import { formatLocalDate } from '@/shared/utils'

export interface SessionDayPart {
  date: string
  seconds: number
  routeId: string | null
}

// 会话只保存一个 playDate；统计时按本地午夜拆分，并保证各部分秒数之和等于原时长。
export function splitSessionByLocalDay(session: Session): SessionDayPart[] {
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
