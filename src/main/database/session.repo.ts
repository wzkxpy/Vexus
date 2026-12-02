import { Session, SessionSource } from '@/shared/types'
import type { Database } from 'better-sqlite3'

export interface SessionStatsRow {
  gameId: string
  localDate: string
  startedAt: string | null
  endedAt: string | null
  duration: number
}

function toStatsRow(row: any): SessionStatsRow {
  return {
    gameId: row.game_id,
    localDate: row.local_date,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    duration: row.duration
  }
}

export class SessionRepository {
  constructor(private db: Database) {}

  add(session: Session) {
    const stmt = this.db.prepare(`
      INSERT INTO sessions (
        id, game_id, route_id, route_tag,
        local_date,
        started_at, ended_at, duration,
        source
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    stmt.run(
        session.id,
        session.gameId,
        session.routeId,
        session.routeTag,
        session.playDate,
        session.startedAt,
        session.endedAt,
        session.duration,
        session.source
    )
  }

  getGameId(id: string): string | null {
    const row = this.db.prepare('SELECT game_id FROM sessions WHERE id = ?')
      .get(id) as { game_id: string } | undefined
    return row?.game_id ?? null
  }

  delete(id: string) {
    const stmt = this.db.prepare(`
      DELETE FROM sessions
      WHERE id = ?
    `)
    stmt.run(id)
  }

  update(session: Session) {
    const stmt = this.db.prepare(`
      UPDATE sessions SET
        route_id = ?,
        route_tag = ?,
        local_date = ?,
        duration = ?,
        started_at = ?,
        ended_at = ?,
        source = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `)
    stmt.run(
      session.routeId ?? null,
      session.routeTag ?? null,
      session.playDate,
      session.duration,
      session.startedAt ?? null,
      session.endedAt ?? null,
      session.source,
      session.id
    )
  }

  // 将一个标签下的待绑定记录批量关联到线路，并清除标签。
  assignTagToRoute(gameId: string, tag: string, routeId: string) {
    this.db.prepare(`
      UPDATE sessions
      SET route_id = ?, route_tag = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE game_id = ? AND route_id IS NULL AND route_tag = ?
    `).run(routeId, gameId, tag)
  }

  getByGame(gameId: string) {
    const stmt = this.db.prepare(`
      SELECT * FROM sessions
      WHERE game_id = ?
      ORDER BY local_date ASC, started_at ASC
    `)
    const rows = stmt.all(gameId)
    return rows.map((row: any): Session => ({
      id: row.id,
      gameId: row.game_id,
      routeId: row.route_id,
      routeTag: row.route_tag,
      playDate: row.local_date,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      duration: row.duration,
      source: row.source as SessionSource
    }))
  }

  // 统计聚合的原始数据；跨日/跨小时拆分在主进程完成。
  listAllForStats(): SessionStatsRow[] {
    const rows = this.db.prepare(`
      SELECT game_id, local_date, started_at, ended_at, duration
      FROM sessions
    `).all() as any[]
    return rows.map(toStatsRow)
  }

  listRangeForStats(fromDate: string, toDate: string): SessionStatsRow[] {
    const rows = this.db.prepare(`
      SELECT game_id, local_date, started_at, ended_at, duration
      FROM sessions
      WHERE local_date >= ? AND local_date <= ?
    `).all(fromDate, toDate) as any[]
    return rows.map(toStatsRow)
  }

  // 单个游戏覆盖导入
  // 删除旧记录和写入新记录必须处于同一事务，避免失败后留下部分数据。
  importForGame(gameId: string, sessions: Session[]) {
    const deleteStmt = this.db.prepare(`
      DELETE FROM sessions
      WHERE game_id = ?
    `)
    const insertStmt = this.db.prepare(`
      INSERT INTO sessions (
        id, game_id, route_id, route_tag,
        local_date,
        started_at, ended_at, duration,
        source
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    this.db.transaction(() => {
      deleteStmt.run(gameId)
      for (const session of sessions) {
        insertStmt.run(
          session.id,
          session.gameId,
          session.routeId,
          session.routeTag,
          session.playDate,
          session.startedAt,
          session.endedAt,
          session.duration,
          session.source
        )
      }
    })()
  }

}
