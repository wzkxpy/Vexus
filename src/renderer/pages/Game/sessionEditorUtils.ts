import type { Session } from '@/shared/types'
import { formatLocalTime } from '@/shared/utils'

export type SessionMode = 'time' | 'duration'

export function sessionForm(session?: Session) {
  return {
    playDate: session?.playDate ?? '',
    durationMinutes: Math.round((session?.duration ?? 0) / 60),
    startTime: session?.startedAt ? formatLocalTime(new Date(session.startedAt)) : '',
    endTime: session?.endedAt ? formatLocalTime(new Date(session.endedAt)) : '',
    routeId: session?.routeId ?? null
  }
}

export function buildEditedSession(
  original: Session,
  edit: ReturnType<typeof sessionForm>,
  mode: SessionMode
): Session | null {
  if (!edit.playDate) return null
  const session = {
    ...original,
    playDate: edit.playDate,
    routeId: edit.routeId,
    routeTag: edit.routeId ? null : original.routeTag
  }
  const previous = sessionForm(original)
  if (mode === 'duration') {
    // 分钟仅用于表单展示，未改分钟数的仅时长记录保留导入时的秒数。
    if (
      original.startedAt === null &&
      original.endedAt === null &&
      edit.durationMinutes === previous.durationMinutes
    ) return session
    return { ...session, startedAt: null, endedAt: null, duration: edit.durationMinutes * 60 }
  }

  if (!edit.startTime || !edit.endTime) return null
  // 仅改线路时保留原始 ISO 时间戳及秒数，避免丢失毫秒或重算跨日记录。
  if (
    edit.playDate === previous.playDate &&
    edit.startTime === previous.startTime &&
    edit.endTime === previous.endTime
  ) return session

  const start = new Date(`${edit.playDate}T${edit.startTime}`)
  const end = new Date(`${edit.playDate}T${edit.endTime}`)
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return null
  // 按本地日历跨午夜，再转成 UTC ISO 8601。
  if (end < start) end.setDate(end.getDate() + 1)
  return {
    ...session,
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    duration: Math.round((end.getTime() - start.getTime()) / 1000)
  }
}
