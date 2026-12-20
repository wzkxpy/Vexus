import type { Database } from 'better-sqlite3'
import type { Memory } from '@/shared/types/memory'

// 列别名直接映射到共享类型，避免向 IPC 暴露数据库字段。
const fields = 'id, game_id AS gameId, route_id AS routeId, image_path AS imagePath, note, captured_at AS capturedAt'

export class MemoryRepository {
  constructor(private db: Database) {}

  list(gameId: string) {
    return this.db.prepare(`SELECT ${fields} FROM memories WHERE game_id = ?
      ORDER BY captured_at DESC, rowid DESC`).all(gameId) as Memory[]
  }

  find(gameId: string, id: string) {
    return this.db.prepare(`SELECT ${fields} FROM memories WHERE game_id = ? AND id = ?`)
      .get(gameId, id) as Memory | undefined
  }

  insert(item: Memory) {
    this.db.prepare(`INSERT INTO memories (id, game_id, route_id, image_path, note, captured_at)
      VALUES (@id, @gameId, @routeId, @imagePath, @note, @capturedAt)`).run(item)
  }

  update(item: Memory) {
    this.db.prepare(`UPDATE memories SET route_id = @routeId, note = @note, captured_at = @capturedAt,
      image_path = @imagePath WHERE game_id = @gameId AND id = @id`).run(item)
  }

  writeNote(gameId: string, id: string, note: string) {
    this.db.prepare('UPDATE memories SET note = ? WHERE game_id = ? AND id = ?')
      .run(note, gameId, id)
  }

  remove(gameId: string, id: string) {
    this.db.prepare('DELETE FROM memories WHERE game_id = ? AND id = ?').run(gameId, id)
  }
}
