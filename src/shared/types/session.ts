// src/shared/types/session.ts

export type SessionSource = 'auto' | 'manual' | 'import'

export type SessionSaveResult = { success: true } | { success: false; message: string }

export type SessionImportResult = { success: true } | { success: false; message: string }

export interface Session {
  id: string
  gameId: string
  routeId: string | null
  // 可移植的线路标签；仅在记录未绑定线路时保留，用于导入/删线后重新关联。
  routeTag: string | null

  playDate: string
  startedAt: string | null
  endedAt: string | null
  duration: number
  source: SessionSource
}

// 持久化时间统一为 UTC ISO 8601，duration 为整秒。
export interface SessionCheckpoint {
  id: string
  gameId: string
  routeId: string | null
  startedAt: string
  endedAt: string
  duration: number
}

export interface PendingSession extends SessionCheckpoint {
  title: string
  routes: { id: string; name: string }[]
  short: boolean
}

export type RecoveryEdit = Pick<SessionCheckpoint, 'startedAt' | 'endedAt' | 'routeId'>
