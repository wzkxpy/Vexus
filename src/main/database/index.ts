// src/main/database/index.ts
import type { Database } from 'better-sqlite3'

// schema 版本号记录在 PRAGMA user_version；结构变更时在 MIGRATIONS 末尾追加新步骤，
// 不要修改已发布步骤的定义。
const SCHEMA_VERSION = 4

type Migration = { version: number; up: (db: Database) => void }

const MIGRATIONS: Migration[] = [
  { version: 1, up: applySchema },
  { version: 2, up: addCheckpoints },
  { version: 3, up: addMemories },
  { version: 4, up: addGameAspectRatio }
]

export function initDatabase(db: Database) {
  db.pragma('foreign_keys = ON');

  const version = db.pragma('user_version', { simple: true }) as number
  if (version > SCHEMA_VERSION) {
    throw new Error(`数据库结构版本 ${version} 高于当前应用支持的 ${SCHEMA_VERSION}，请升级 Vexus 后再打开。`)
  }

  for (const migration of MIGRATIONS) {
    if (migration.version <= version) continue
    db.transaction(() => {
      migration.up(db)
      db.pragma(`user_version = ${migration.version}`)
    })()
  }
}

function addGameAspectRatio(db: Database) {
  if (db.prepare("SELECT 1 FROM pragma_table_info('games') WHERE name = 'aspect_ratio'").get()) return
  // 新游戏和升级前的游戏使用同一默认比例，已有截图无需重建。
  db.exec(`ALTER TABLE games ADD COLUMN aspect_ratio TEXT NOT NULL DEFAULT '16:9'
    CHECK (aspect_ratio IN ('16:9', '4:3'))`)
}

function addMemories(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      route_id TEXT REFERENCES routes(id) ON DELETE SET NULL,
      image_path TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      captured_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS memories_game_time ON memories(game_id, captured_at DESC);
    CREATE INDEX IF NOT EXISTS memories_route ON memories(route_id);
  `)
}

function applySchema(db: Database) {
  // 初始化 game 表
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
    
      -- 主键
      id TEXT PRIMARY KEY,          -- UUID v4

      -- 名称 & 简介
      original_title TEXT NOT NULL, -- 原始标题
      localized_title TEXT,         -- 中文标题
      sort_num INTEGER,             -- 排序编号
      title_split TEXT,             -- 切分主副标题 [orig_main_end,orig_sub_start,loc_main_end,loc_sub_start]
      description TEXT,             -- 游戏简介
      tags TEXT,                    -- 游戏标签
      series TEXT,                  -- 系列名称 NULL 表示未归入系列
      is_fd INTEGER DEFAULT 0,      -- Fan Disc 标记
      guide TEXT,                   -- 游戏攻略

      -- 基本信息
      developer TEXT,        -- 开发商
      publisher TEXT,        -- 发行商
      release_date TEXT,     -- 发行时间 yyyy-mm-dd
      estimated_time TEXT,   -- 预计游戏时长 xxhxxm 不足 1 小时为 xxm 分钟为 0 时仅 xxh
      erogame_score INTEGER, -- 0 - 100
      bgm_score REAL,        -- 0.0 - 10.0
      vndb_score REAL,       -- 0.0 - 10.0

      -- 外部信息源 ID
      bgm_id TEXT UNIQUE,   -- bangumi.tv
      vndb_id TEXT,         -- vndb.org
      erogame_id TEXT,      -- erogamescape.org
      steam_id TEXT,        -- steampowered.com

      -- 安装路径
      exe_path TEXT,    -- 可执行文件路径

      -- 媒体资源路径
      cover_path TEXT,  -- 封面图
      banner_path TEXT, -- 横幅图
      icon_path TEXT,   -- 图标

      -- Staff 信息
      planner TEXT,    -- 企划
      scenario TEXT,   -- 脚本
      artist TEXT,     -- 原画
      music TEXT,      -- 音乐

      -- 角色信息
      characters TEXT, -- [ { name: '', voiceActor: '', avatar: '' } ]

      -- 个人记录 record
      added_at TEXT DEFAULT CURRENT_TIMESTAMP,  -- 添加时间 ISO datetime
      last_run_at TEXT,                         -- 最后运行时间 ISO datetime
      play_status TEXT DEFAULT 'NotStarted',    -- 游玩状态 NotStarted Playing OnHold Completed
      personal_score FLOAT,                     -- 个人评分 1-10
      session_playtime INTEGER DEFAULT 0,       -- 计时游玩时长 / seconds
      extra_playtime INTEGER DEFAULT 0,         -- 额外的游玩时间记录 / seconds
      session_count INTEGER DEFAULT 0,          -- 游玩次数

      -- 设置项
      nsfw BOOLEAN DEFAULT FALSE,
      magpie BOOLEAN DEFAULT FALSE,

      created_at TEXT DEFAULT CURRENT_TIMESTAMP, -- 记录创建时间
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP  -- 记录更新时间
    )
  `)

  // 初始化 route 表
  db.exec(`
    CREATE TABLE IF NOT EXISTS routes (
      id TEXT PRIMARY KEY,          -- UUID v4
      game_id TEXT NOT NULL,        -- 游戏 ID

      name TEXT NOT NULL,           -- 线路名称
      description TEXT,             -- 备注说明
      color TEXT,                   -- 颜色标记

      type TEXT DEFAULT 'Normal',   -- 线路类型
      lock_condition TEXT,          -- 剧情锁 JSON

      status TEXT DEFAULT 'NotStarted',  -- 游玩状态

      created_at TEXT DEFAULT CURRENT_TIMESTAMP, -- 记录创建时间
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP, -- 记录更新时间

      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
    )
  `);

  // 初始化 session 表
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,          -- UUID v4

      game_id TEXT NOT NULL,        -- 游戏 ID
      route_id TEXT,                -- 线路 ID
      route_tag TEXT,               -- 未绑定时的线路标签（导入/删线后保留）

      local_date TEXT NOT NULL,   -- 游玩日期 yyyy-mm-dd
      started_at TEXT,            -- 开始时间 ISO datetime
      ended_at TEXT,              -- 结束时间 ISO datetime
      duration INTEGER NOT NULL,  -- 游玩时长 INT seconds

      source TEXT NOT NULL DEFAULT 'manual', -- 来源 auto / manual / import

      created_at TEXT DEFAULT CURRENT_TIMESTAMP, -- 记录创建时间
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP, -- 记录更新时间

      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
      FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE SET NULL,

      CHECK (
        (started_at IS NOT NULL AND ended_at IS NOT NULL)
        OR
        (started_at IS NULL AND ended_at IS NULL)
      ),
      CHECK (source IN ('auto', 'manual', 'import'))
    )
  `);

  // 创建索引
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_routes_game_id
    ON routes(game_id);
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_game_time
    ON sessions(game_id, started_at DESC);
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_route_time
    ON sessions(route_id, started_at DESC);
  `);

  // 创建触发器
  // sessions 表变化时，自动维护对应游戏的总时长和记录数。
  db.exec(`
    -- 1. 当插入新的 Session 时
    CREATE TRIGGER IF NOT EXISTS update_game_time_after_insert
    AFTER INSERT ON sessions
    BEGIN
        UPDATE games 
        SET
          session_playtime = (
              SELECT COALESCE(SUM(duration), 0)
              FROM sessions
              WHERE game_id = NEW.game_id
          ),
          session_count = (
              SELECT COUNT(*)
              FROM sessions
              WHERE game_id = NEW.game_id
          ),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = NEW.game_id;
    END;

    -- 2. 当 Session 的时长 duration 被更新时
    CREATE TRIGGER IF NOT EXISTS update_game_time_after_update
    AFTER UPDATE OF duration ON sessions
    BEGIN
        UPDATE games 
        SET session_playtime = (
            SELECT COALESCE(SUM(duration), 0)
            FROM sessions 
            WHERE game_id = NEW.game_id
        ),
        updated_at = CURRENT_TIMESTAMP
        WHERE id = NEW.game_id;
    END;

    -- 3. 当 Session 被删除时
    CREATE TRIGGER IF NOT EXISTS update_game_time_after_delete
    AFTER DELETE ON sessions
    BEGIN
        UPDATE games 
        SET
          session_playtime = (
              SELECT COALESCE(SUM(duration), 0)
              FROM sessions
              WHERE game_id = OLD.game_id
          ),
          session_count = (
              SELECT COUNT(*)
              FROM sessions
              WHERE game_id = OLD.game_id
          ),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = OLD.game_id;
    END;

    -- 4. 删除线路前保留其名称，外键置空 route_id 后记录进入待绑定。
    CREATE TRIGGER IF NOT EXISTS preserve_session_route_tag_before_route_delete
    BEFORE DELETE ON routes
    BEGIN
        UPDATE sessions
        SET route_tag = OLD.name
        WHERE route_id = OLD.id AND route_tag IS NULL;
    END;

    -- 5. 自动游玩记录结束后更新游戏的最后运行时间。
    CREATE TRIGGER IF NOT EXISTS update_game_last_run_after_insert
    AFTER INSERT ON sessions
    WHEN NEW.source = 'auto' AND NEW.ended_at IS NOT NULL
    BEGIN
        UPDATE games
        SET last_run_at = NEW.ended_at
        WHERE id = NEW.game_id;
    END;
  `)
}

function addCheckpoints(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_checkpoints (
      id TEXT PRIMARY KEY NOT NULL,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      route_id TEXT REFERENCES routes(id) ON DELETE SET NULL,
      started_at TEXT NOT NULL,
      checkpoint_at TEXT NOT NULL,
      duration INTEGER NOT NULL CHECK (duration >= 0),
      state TEXT NOT NULL CHECK (state IN ('running', 'pending'))
    );

    -- 恢复较早的会话不能覆盖之后正常结束的游戏时间。
    DROP TRIGGER IF EXISTS update_game_last_run_after_insert;
    CREATE TRIGGER update_game_last_run_after_insert
    AFTER INSERT ON sessions
    WHEN NEW.source = 'auto' AND NEW.ended_at IS NOT NULL
    BEGIN
      UPDATE games SET last_run_at = NEW.ended_at
      WHERE id = NEW.game_id AND
        (julianday(last_run_at) IS NULL OR julianday(last_run_at) < julianday(NEW.ended_at));
    END;
  `)
}
