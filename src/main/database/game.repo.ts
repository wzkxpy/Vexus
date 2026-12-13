// src/main/db/game.repo.ts
import type { Game, GameMediaType, Character } from '@/shared/types'
import type { Database } from 'better-sqlite3'
import { type PreparedGame, rowToGame, newGameToRow, gameToRow } from './game.mapper'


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

  update(game: Game) {
    const row = gameToRow(game)
    const fields = Object.keys(row)
      .filter(k => k !== 'id')
      .map(k => `${k} = @${k}`)
      .join(',\n')
    const stmt = this.db.prepare(`
      UPDATE games
      SET
        ${fields},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = @id
    `)
    stmt.run(row)
  }

  // patch(id: string, data: Partial<Game>) 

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

  static readonly GAME_COLUMNS = [
    'id',
    'original_title',
    'localized_title',
    'sort_num',
    'description',
    'tags',
    'series',
    'is_fd',
    'aspect_ratio',
    'guide',

    'developer',
    'publisher',
    'release_date',
    'estimated_time',
    'erogame_score',
    'bgm_score',
    'vndb_score',

    'bgm_id',
    'vndb_id',
    'erogame_id',
    'steam_id',

    'exe_path',
    'cover_path',
    'banner_path',
    'icon_path',

    'planner',
    'scenario',
    'artist',
    'music',
    'characters',

    'added_at',
    'last_run_at',
    'play_status',
    'personal_score',
    'session_playtime',
    'extra_playtime',
    'session_count',
    
    'nsfw',
    'magpie',

    'created_at',
    'updated_at'
  ] as const
}
