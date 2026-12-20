import type { Game, GamePatch, GameMediaType, Character } from '@/shared/types'
import type { Database } from 'better-sqlite3'
import { type PreparedGame, rowToGame, newGameToRow, gamePatchToRow } from './game.mapper'


export class GameRepository {
  constructor(private db: Database) {
    this.db = db
  }

  add(game: PreparedGame): string {
    const row = newGameToRow(game)
    const keys = Object.keys(row)
    const placeholders = keys.map(key => `@${key}`).join(', ')
    this.db.prepare(`INSERT INTO games (${keys.join(', ')}) VALUES (${placeholders})`).run(row)
    return row.id
  }

  updateMediaPath(id: string, type: GameMediaType, url: string | null): boolean {
    const column = { cover: 'cover_path', banner: 'banner_path', icon: 'icon_path' }[type]
    return this.db.prepare(`UPDATE games SET ${column} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
      .run(url, id).changes === 1
  }

  updateCharacters(id: string, characters: Character[]): boolean {
    return this.db.prepare('UPDATE games SET characters = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(JSON.stringify(characters), id).changes === 1
  }

  delete(id: string): boolean {
    const stmt = this.db.prepare(`DELETE FROM games WHERE id = ?`)
    const result = stmt.run(id)
    return result.changes > 0
  }

  update(id: string, patch: GamePatch) {
    const row = gamePatchToRow(patch)
    const fields = Object.keys(row).map(key => `${key} = @${key}`).join(', ')
    this.db.prepare(`UPDATE games SET ${fields}, updated_at = CURRENT_TIMESTAMP WHERE id = @id`)
      .run({ ...row, id })
  }

  transaction<T>(work: () => T): T { return this.db.transaction(work)() }

  seriesExists(name: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM games WHERE series = ? LIMIT 1').get(name))
  }

  renameSeries(oldName: string, newName: string): number {
    return this.db.prepare(`
      UPDATE games
      SET series = ?, updated_at = CURRENT_TIMESTAMP
      WHERE series = ?
    `).run(newName, oldName).changes
  }

  deleteSeries(name: string): number {
    return this.db.prepare(`
      UPDATE games
      SET series = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE series = ?
    `).run(name).changes
  }

  get(id: string): Game | null {
    const stmt = this.db.prepare(`SELECT * FROM games WHERE id = ?`)
    const row = stmt.get(id)
    return row ? rowToGame(row) : null
  }

  getAll(): Game[] {
    const stmt = this.db.prepare(`SELECT * FROM games`)
    const rows = stmt.all()
    return rows.map(rowToGame)
  }
}
