import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { Pool, PoolClient } from 'pg';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'tournament.db');
export const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : DEFAULT_DB_PATH;
const DATA_DIR = path.dirname(DB_PATH);
export const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(DATA_DIR, 'uploads');

const RAW_POSTGRES_URL = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
export const IS_POSTGRES = /^postgres(ql)?:\/\//i.test(RAW_POSTGRES_URL);

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface DbClient {
  isPostgres: boolean;
  get<T = any>(sql: string, ...params: any[]): Promise<T | undefined>;
  all<T = any>(sql: string, ...params: any[]): Promise<T[]>;
  run(sql: string, ...params: any[]): Promise<RunResult>;
  insertReturningId(sql: string, ...params: any[]): Promise<number>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function normalizeParams(params: any[]): any[] {
  return params.map((p) => (p === undefined ? null : p));
}

/**
 * Converts SQLite-style `?` placeholders into PostgreSQL `$1, $2, ...` placeholders
 * while leaving quoted strings, quoted identifiers, and comments untouched.
 */
function toPgPlaceholders(sql: string): string {
  let out = '';
  let idx = 1;
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = sql[i];
        out += c;
        i++;
        if (c === quote) {
          if (sql[i] === quote) {
            out += sql[i];
            i++;
          } else {
            break;
          }
        }
      }
      continue;
    }

    if (ch === '-' && sql[i + 1] === '-') {
      while (i < len && sql[i] !== '\n') {
        out += sql[i];
        i++;
      }
      continue;
    }

    if (ch === '/' && sql[i + 1] === '*') {
      out += '/*';
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) {
        out += sql[i];
        i++;
      }
      if (i < len) {
        out += '*/';
        i += 2;
      }
      continue;
    }

    if (ch === '?') {
      out += `$${idx++}`;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function createPgExecutor(queryable: Pool | PoolClient, poolRef: Pool): DbClient {
  return {
    isPostgres: true,
    async get<T = any>(sql: string, ...params: any[]): Promise<T | undefined> {
      const res = await queryable.query(toPgPlaceholders(sql), normalizeParams(params));
      return (res.rows[0] as T | undefined) ?? undefined;
    },
    async all<T = any>(sql: string, ...params: any[]): Promise<T[]> {
      const res = await queryable.query(toPgPlaceholders(sql), normalizeParams(params));
      return res.rows as T[];
    },
    async run(sql: string, ...params: any[]): Promise<RunResult> {
      const res = await queryable.query(toPgPlaceholders(sql), normalizeParams(params));
      return {
        lastInsertRowid: Number((res.rows?.[0] as any)?.id ?? 0),
        changes: Number(res.rowCount ?? 0),
      };
    },
    async insertReturningId(sql: string, ...params: any[]): Promise<number> {
      const trimmed = sql.trim().replace(/;+$/, '');
      const withReturning = /\bRETURNING\b/i.test(trimmed) ? trimmed : `${trimmed} RETURNING id`;
      const res = await queryable.query(toPgPlaceholders(withReturning), normalizeParams(params));
      return Number(res.rows[0]?.id ?? 0);
    },
    async exec(sql: string): Promise<void> {
      await queryable.query(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      if (queryable !== poolRef) {
        // Already inside an active transaction client
        return fn(this);
      }
      const client = await poolRef.connect();
      const txExec = createPgExecutor(client, poolRef);
      try {
        await client.query('BEGIN');
        const result = await fn(txExec);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      if (queryable === poolRef) {
        await poolRef.end();
      }
    },
  };
}

function createSqliteDb(): { client: DbClient; sqlite: DatabaseSync } {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  const sqlite = new DatabaseSync(DB_PATH);

  // Merge any lingering WAL frames from prior runs and switch to synchronous DELETE mode
  // so every committed change is written directly and immediately into tournament.db.
  try {
    sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore if not in WAL mode
  }
  sqlite.exec('PRAGMA journal_mode = DELETE;');
  sqlite.exec('PRAGMA synchronous = FULL;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const client: DbClient = {
    isPostgres: false,
    async get<T = any>(sql: string, ...params: any[]): Promise<T | undefined> {
      return sqlite.prepare(sql).get(...normalizeParams(params)) as T | undefined;
    },
    async all<T = any>(sql: string, ...params: any[]): Promise<T[]> {
      return sqlite.prepare(sql).all(...normalizeParams(params)) as T[];
    },
    async run(sql: string, ...params: any[]): Promise<RunResult> {
      const info = sqlite.prepare(sql).run(...normalizeParams(params));
      return {
        lastInsertRowid: Number(info.lastInsertRowid ?? 0),
        changes: Number(info.changes ?? 0),
      };
    },
    async insertReturningId(sql: string, ...params: any[]): Promise<number> {
      const info = sqlite.prepare(sql).run(...normalizeParams(params));
      return Number(info.lastInsertRowid ?? 0);
    },
    async exec(sql: string): Promise<void> {
      sqlite.exec(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      sqlite.exec('BEGIN IMMEDIATE;');
      try {
        const result = await fn(client);
        sqlite.exec('COMMIT;');
        return result;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        throw err;
      }
    },
    async close(): Promise<void> {
      try {
        sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // ignore
      }
      sqlite.close();
    },
  };

  return { client, sqlite };
}

function buildPgPool(): Pool {
  let ssl: false | { rejectUnauthorized: boolean } = false;
  try {
    const parsed = new URL(RAW_POSTGRES_URL);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
    if (sslMode === 'disable') {
      ssl = false;
    } else if (!isLocalHost || (sslMode && sslMode !== 'disable')) {
      ssl = { rejectUnauthorized: false };
    }
  } catch {
    ssl = { rejectUnauthorized: false };
  }

  // Ensure UPLOADS_DIR exists harmlessly for optional disk caching
  if (!fs.existsSync(UPLOADS_DIR)) {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    } catch {
      // ignore if container filesystem is restricted
    }
  }

  return new Pool({
    connectionString: RAW_POSTGRES_URL,
    ssl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });
}

let pgPool: Pool | null = null;
let sqliteInstance: DatabaseSync | null = null;

export const db: DbClient = (() => {
  if (IS_POSTGRES) {
    pgPool = buildPgPool();
    return createPgExecutor(pgPool, pgPool);
  }
  const { client, sqlite } = createSqliteDb();
  sqliteInstance = sqlite;
  return client;
})();

export function getStorageInfo() {
  return {
    mode: IS_POSTGRES ? ('postgres' as const) : ('sqlite' as const),
    persistentDatabase: IS_POSTGRES || Boolean(process.env.DATABASE_PATH),
  };
}

async function initPostgresSchema() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'super_admin',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS games (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_code TEXT UNIQUE NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      team_size INTEGER NOT NULL DEFAULT 4 CHECK(team_size BETWEEN 1 AND 10),
      entry_fee INTEGER NOT NULL DEFAULT 99 CHECK(entry_fee >= 0),
      max_teams INTEGER NOT NULL DEFAULT 48 CHECK(max_teams >= 2),
      uid_label TEXT NOT NULL DEFAULT 'Game UID',
      uid_pattern TEXT NOT NULL DEFAULT '^[A-Za-z0-9_#-]{4,24}$',
      uid_hint TEXT NOT NULL DEFAULT 'Enter your valid in-game player ID',
      require_roll_no INTEGER NOT NULL DEFAULT 1,
      custom_fields_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id SERIAL PRIMARY KEY,
      registration_id TEXT UNIQUE NOT NULL,
      game TEXT NOT NULL,
      team_name TEXT NOT NULL,
      captain_name TEXT NOT NULL,
      captain_email TEXT NOT NULL DEFAULT '',
      captain_phone TEXT NOT NULL,
      college TEXT NOT NULL,
      department TEXT NOT NULL,
      semester TEXT NOT NULL,
      custom_responses_json TEXT NOT NULL DEFAULT '{}',
      payment_status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK(
        payment_status IN ('awaiting_payment', 'payment_submitted', 'under_verification', 'payment_verified', 'payment_rejected')
      ),
      registration_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(
        registration_status IN ('pending_approval', 'approved', 'rejected', 'disqualified')
      ),
      group_id TEXT NOT NULL DEFAULT '',
      match_id_label TEXT NOT NULL DEFAULT '',
      leader_email_status TEXT NOT NULL DEFAULT 'pending',
      admin_email_status TEXT NOT NULL DEFAULT 'pending',
      email_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_game_name_unique
      ON teams(game, LOWER(team_name));

    CREATE TABLE IF NOT EXISTS players (
      id SERIAL PRIMARY KEY,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 10),
      game TEXT NOT NULL,
      full_name TEXT NOT NULL,
      in_game_name TEXT NOT NULL,
      game_uid TEXT NOT NULL,
      roll_no TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      UNIQUE(team_id, slot),
      UNIQUE(game, game_uid)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL DEFAULT 99,
      transaction_id TEXT UNIQUE NOT NULL,
      payment_date TEXT NOT NULL,
      screenshot_filename TEXT NOT NULL DEFAULT '',
      screenshot_mime TEXT NOT NULL DEFAULT '',
      screenshot_data BYTEA,
      status TEXT NOT NULL DEFAULT 'under_verification' CHECK(
        status IN ('under_verification', 'payment_verified', 'payment_rejected')
      ),
      verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      verified_by_name TEXT NOT NULL DEFAULT '',
      verification_date TEXT NOT NULL DEFAULT '',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id SERIAL PRIMARY KEY,
      game TEXT NOT NULL,
      match_number INTEGER NOT NULL,
      group_id TEXT NOT NULL,
      participating_teams_json TEXT NOT NULL DEFAULT '[]',
      match_date TEXT NOT NULL,
      match_time TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'upcoming' CHECK(
        status IN ('upcoming', 'live', 'completed', 'postponed')
      ),
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS results (
      id SERIAL PRIMARY KEY,
      match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      game TEXT NOT NULL,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      placement INTEGER NOT NULL CHECK(placement >= 1),
      kills INTEGER NOT NULL CHECK(kills >= 0),
      placement_points INTEGER NOT NULL DEFAULT 0,
      kill_points INTEGER NOT NULL DEFAULT 0,
      total_points INTEGER NOT NULL DEFAULT 0,
      verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      verified_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(match_id, team_id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      tournament_name TEXT NOT NULL,
      entry_fee INTEGER NOT NULL DEFAULT 99,
      registration_status TEXT NOT NULL DEFAULT 'closed' CHECK(registration_status IN ('open', 'closed')),
      registration_start TEXT NOT NULL,
      registration_end TEXT NOT NULL,
      tournament_date TEXT NOT NULL,
      venue TEXT NOT NULL,
      max_teams_per_game INTEGER NOT NULL DEFAULT 48,
      ff_first_prize INTEGER NOT NULL DEFAULT 0,
      ff_runner_prize INTEGER NOT NULL DEFAULT 0,
      ff_prize_confirmed INTEGER NOT NULL DEFAULT 0,
      bgmi_first_prize INTEGER NOT NULL DEFAULT 0,
      bgmi_runner_prize INTEGER NOT NULL DEFAULT 0,
      bgmi_prize_confirmed INTEGER NOT NULL DEFAULT 0,
      payment_upi_id TEXT NOT NULL DEFAULT '',
      payment_account_name TEXT NOT NULL DEFAULT '',
      payment_instructions TEXT NOT NULL,
      payment_deadline TEXT NOT NULL,
      payment_qr_filename TEXT NOT NULL DEFAULT '',
      payment_qr_mime TEXT NOT NULL DEFAULT '',
      payment_qr_data BYTEA,
      screenshot_upload_enabled INTEGER NOT NULL DEFAULT 1,
      allow_cross_game_player INTEGER NOT NULL DEFAULT 1,
      schedules_published INTEGER NOT NULL DEFAULT 1,
      announcement_text TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      organizer_info TEXT NOT NULL,
      user_customized INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scoring_rules (
      game TEXT PRIMARY KEY,
      kill_point_value INTEGER NOT NULL DEFAULT 1,
      placement_points_json TEXT NOT NULL,
      tie_breaker_rule TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id SERIAL PRIMARY KEY,
      game TEXT NOT NULL,
      position TEXT NOT NULL CHECK(position IN ('winner', 'runner_up')),
      team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
      prize_amount INTEGER NOT NULL DEFAULT 0,
      payment_reference TEXT NOT NULL DEFAULT '',
      payment_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed_paid')),
      verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      verified_by_name TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(game, position)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      admin_id INTEGER,
      admin_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      registration_id TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id SERIAL PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at BIGINT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    ALTER TABLE settings ADD COLUMN IF NOT EXISTS payment_qr_data BYTEA;
    ALTER TABLE payments ADD COLUMN IF NOT EXISTS screenshot_data BYTEA;
  `);
}

function initSqliteSchema(sqlite: DatabaseSync) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'super_admin',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS games (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_code TEXT UNIQUE NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      team_size INTEGER NOT NULL DEFAULT 4 CHECK(team_size BETWEEN 1 AND 10),
      entry_fee INTEGER NOT NULL DEFAULT 99 CHECK(entry_fee >= 0),
      max_teams INTEGER NOT NULL DEFAULT 48 CHECK(max_teams >= 2),
      uid_label TEXT NOT NULL DEFAULT 'Game UID',
      uid_pattern TEXT NOT NULL DEFAULT '^[A-Za-z0-9_#-]{4,24}$',
      uid_hint TEXT NOT NULL DEFAULT 'Enter your valid in-game player ID',
      require_roll_no INTEGER NOT NULL DEFAULT 1,
      custom_fields_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      registration_id TEXT UNIQUE NOT NULL,
      game TEXT NOT NULL,
      team_name TEXT NOT NULL,
      captain_name TEXT NOT NULL,
      captain_email TEXT NOT NULL DEFAULT '',
      captain_phone TEXT NOT NULL,
      college TEXT NOT NULL,
      department TEXT NOT NULL,
      semester TEXT NOT NULL,
      custom_responses_json TEXT NOT NULL DEFAULT '{}',
      payment_status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK(
        payment_status IN ('awaiting_payment', 'payment_submitted', 'under_verification', 'payment_verified', 'payment_rejected')
      ),
      registration_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(
        registration_status IN ('pending_approval', 'approved', 'rejected', 'disqualified')
      ),
      group_id TEXT NOT NULL DEFAULT '',
      match_id_label TEXT NOT NULL DEFAULT '',
      leader_email_status TEXT NOT NULL DEFAULT 'pending',
      admin_email_status TEXT NOT NULL DEFAULT 'pending',
      email_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_game_name_unique
      ON teams(game, LOWER(team_name));

    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 10),
      game TEXT NOT NULL,
      full_name TEXT NOT NULL,
      in_game_name TEXT NOT NULL,
      game_uid TEXT NOT NULL,
      roll_no TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      UNIQUE(team_id, slot),
      UNIQUE(game, game_uid)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL DEFAULT 99,
      transaction_id TEXT UNIQUE NOT NULL,
      payment_date TEXT NOT NULL,
      screenshot_filename TEXT NOT NULL DEFAULT '',
      screenshot_mime TEXT NOT NULL DEFAULT '',
      screenshot_data BLOB,
      status TEXT NOT NULL DEFAULT 'under_verification' CHECK(
        status IN ('under_verification', 'payment_verified', 'payment_rejected')
      ),
      verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      verified_by_name TEXT NOT NULL DEFAULT '',
      verification_date TEXT NOT NULL DEFAULT '',
      admin_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game TEXT NOT NULL,
      match_number INTEGER NOT NULL,
      group_id TEXT NOT NULL,
      participating_teams_json TEXT NOT NULL DEFAULT '[]',
      match_date TEXT NOT NULL,
      match_time TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'upcoming' CHECK(
        status IN ('upcoming', 'live', 'completed', 'postponed')
      ),
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      game TEXT NOT NULL,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      placement INTEGER NOT NULL CHECK(placement >= 1),
      kills INTEGER NOT NULL CHECK(kills >= 0),
      placement_points INTEGER NOT NULL DEFAULT 0,
      kill_points INTEGER NOT NULL DEFAULT 0,
      total_points INTEGER NOT NULL DEFAULT 0,
      verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      verified_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(match_id, team_id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      tournament_name TEXT NOT NULL,
      entry_fee INTEGER NOT NULL DEFAULT 99,
      registration_status TEXT NOT NULL DEFAULT 'closed' CHECK(registration_status IN ('open', 'closed')),
      registration_start TEXT NOT NULL,
      registration_end TEXT NOT NULL,
      tournament_date TEXT NOT NULL,
      venue TEXT NOT NULL,
      max_teams_per_game INTEGER NOT NULL DEFAULT 48,
      ff_first_prize INTEGER NOT NULL DEFAULT 0,
      ff_runner_prize INTEGER NOT NULL DEFAULT 0,
      ff_prize_confirmed INTEGER NOT NULL DEFAULT 0,
      bgmi_first_prize INTEGER NOT NULL DEFAULT 0,
      bgmi_runner_prize INTEGER NOT NULL DEFAULT 0,
      bgmi_prize_confirmed INTEGER NOT NULL DEFAULT 0,
      payment_upi_id TEXT NOT NULL DEFAULT '',
      payment_account_name TEXT NOT NULL DEFAULT '',
      payment_instructions TEXT NOT NULL,
      payment_deadline TEXT NOT NULL,
      payment_qr_filename TEXT NOT NULL DEFAULT '',
      payment_qr_mime TEXT NOT NULL DEFAULT '',
      payment_qr_data BLOB,
      screenshot_upload_enabled INTEGER NOT NULL DEFAULT 1,
      allow_cross_game_player INTEGER NOT NULL DEFAULT 1,
      schedules_published INTEGER NOT NULL DEFAULT 1,
      announcement_text TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      organizer_info TEXT NOT NULL,
      user_customized INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scoring_rules (
      game TEXT PRIMARY KEY,
      kill_point_value INTEGER NOT NULL DEFAULT 1,
      placement_points_json TEXT NOT NULL,
      tie_breaker_rule TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game TEXT NOT NULL,
      position TEXT NOT NULL CHECK(position IN ('winner', 'runner_up')),
      team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
      prize_amount INTEGER NOT NULL DEFAULT 0,
      payment_reference TEXT NOT NULL DEFAULT '',
      payment_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed_paid')),
      verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
      verified_by_name TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(game, position)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER,
      admin_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      registration_id TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  // Safe column additions for existing SQLite DBs
  const teamCols = sqlite.prepare('PRAGMA table_info(teams)').all() as Array<{ name: string }>;
  if (!teamCols.some((c) => c.name === 'captain_email')) {
    sqlite.exec("ALTER TABLE teams ADD COLUMN captain_email TEXT NOT NULL DEFAULT '';");
  }
  if (!teamCols.some((c) => c.name === 'custom_responses_json')) {
    sqlite.exec("ALTER TABLE teams ADD COLUMN custom_responses_json TEXT NOT NULL DEFAULT '{}';");
  }
  if (!teamCols.some((c) => c.name === 'leader_email_status')) {
    sqlite.exec("ALTER TABLE teams ADD COLUMN leader_email_status TEXT NOT NULL DEFAULT 'pending';");
  }
  if (!teamCols.some((c) => c.name === 'admin_email_status')) {
    sqlite.exec("ALTER TABLE teams ADD COLUMN admin_email_status TEXT NOT NULL DEFAULT 'pending';");
  }
  if (!teamCols.some((c) => c.name === 'email_error')) {
    sqlite.exec("ALTER TABLE teams ADD COLUMN email_error TEXT NOT NULL DEFAULT '';");
  }

  const playerCols = sqlite.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!playerCols.some((c) => c.name === 'roll_no')) {
    sqlite.exec("ALTER TABLE players ADD COLUMN roll_no TEXT NOT NULL DEFAULT '';");
  }

  const paymentCols = sqlite.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>;
  if (!paymentCols.some((c) => c.name === 'screenshot_data')) {
    sqlite.exec('ALTER TABLE payments ADD COLUMN screenshot_data BLOB;');
  }

  const settingsCols = sqlite.prepare('PRAGMA table_info(settings)').all() as Array<{ name: string }>;
  if (!settingsCols.some((c) => c.name === 'payment_qr_filename')) {
    sqlite.exec("ALTER TABLE settings ADD COLUMN payment_qr_filename TEXT NOT NULL DEFAULT '';");
  }
  if (!settingsCols.some((c) => c.name === 'payment_qr_mime')) {
    sqlite.exec("ALTER TABLE settings ADD COLUMN payment_qr_mime TEXT NOT NULL DEFAULT '';");
  }
  if (!settingsCols.some((c) => c.name === 'payment_qr_data')) {
    sqlite.exec('ALTER TABLE settings ADD COLUMN payment_qr_data BLOB;');
  }
  if (!settingsCols.some((c) => c.name === 'user_customized')) {
    sqlite.exec('ALTER TABLE settings ADD COLUMN user_customized INTEGER NOT NULL DEFAULT 0;');
  }

  // Migrate legacy tables that still enforce CHECK(game IN ('freefire', 'bgmi')) or slot BETWEEN 1 AND 4
  const tableSchemas = sqlite
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('teams', 'players', 'matches', 'results', 'scoring_rules', 'payouts')"
    )
    .all() as Array<{ name: string; sql: string }>;

  const needsConstraintMigration = tableSchemas.some(
    (t) =>
      t.sql.includes("IN ('freefire', 'bgmi')") ||
      (t.name === 'players' && t.sql.includes('BETWEEN 1 AND 4'))
  );

  if (needsConstraintMigration) {
    sqlite.exec('PRAGMA foreign_keys = OFF;');
    try {
      sqlite.exec('BEGIN IMMEDIATE;');

      const teamsSql = tableSchemas.find((t) => t.name === 'teams')?.sql || '';
      if (teamsSql.includes("IN ('freefire', 'bgmi')")) {
        sqlite.exec(`
          CREATE TABLE teams_migrated (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            registration_id TEXT UNIQUE NOT NULL,
            game TEXT NOT NULL,
            team_name TEXT NOT NULL,
            captain_name TEXT NOT NULL,
            captain_email TEXT NOT NULL DEFAULT '',
            captain_phone TEXT NOT NULL,
            college TEXT NOT NULL,
            department TEXT NOT NULL,
            semester TEXT NOT NULL,
            custom_responses_json TEXT NOT NULL DEFAULT '{}',
            payment_status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK(
              payment_status IN ('awaiting_payment', 'payment_submitted', 'under_verification', 'payment_verified', 'payment_rejected')
            ),
            registration_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(
              registration_status IN ('pending_approval', 'approved', 'rejected', 'disqualified')
            ),
            group_id TEXT NOT NULL DEFAULT '',
            match_id_label TEXT NOT NULL DEFAULT '',
            leader_email_status TEXT NOT NULL DEFAULT 'pending',
            admin_email_status TEXT NOT NULL DEFAULT 'pending',
            email_error TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO teams_migrated (
            id, registration_id, game, team_name, captain_name, captain_email, captain_phone,
            college, department, semester, custom_responses_json, payment_status, registration_status,
            group_id, match_id_label, leader_email_status, admin_email_status, email_error, created_at, updated_at
          )
          SELECT
            id, registration_id, game, team_name, captain_name, captain_email, captain_phone,
            college, department, semester, custom_responses_json, payment_status, registration_status,
            group_id, match_id_label, leader_email_status, admin_email_status, email_error, created_at, updated_at
          FROM teams;
          DROP TABLE teams;
          ALTER TABLE teams_migrated RENAME TO teams;
          CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_game_name_unique ON teams(game, LOWER(team_name));
        `);
      }

      const playersSql = tableSchemas.find((t) => t.name === 'players')?.sql || '';
      if (playersSql.includes("IN ('freefire', 'bgmi')") || playersSql.includes('BETWEEN 1 AND 4')) {
        sqlite.exec(`
          CREATE TABLE players_migrated (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 10),
            game TEXT NOT NULL,
            full_name TEXT NOT NULL,
            in_game_name TEXT NOT NULL,
            game_uid TEXT NOT NULL,
            roll_no TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL DEFAULT '',
            UNIQUE(team_id, slot),
            UNIQUE(game, game_uid)
          );
          INSERT INTO players_migrated (id, team_id, slot, game, full_name, in_game_name, game_uid, roll_no, phone)
          SELECT id, team_id, slot, game, full_name, in_game_name, game_uid, roll_no, phone FROM players;
          DROP TABLE players;
          ALTER TABLE players_migrated RENAME TO players;
        `);
      }

      const matchesSql = tableSchemas.find((t) => t.name === 'matches')?.sql || '';
      if (matchesSql.includes("IN ('freefire', 'bgmi')")) {
        sqlite.exec(`
          CREATE TABLE matches_migrated (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game TEXT NOT NULL,
            match_number INTEGER NOT NULL,
            group_id TEXT NOT NULL,
            participating_teams_json TEXT NOT NULL DEFAULT '[]',
            match_date TEXT NOT NULL,
            match_time TEXT NOT NULL,
            instructions TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'upcoming' CHECK(
              status IN ('upcoming', 'live', 'completed', 'postponed')
            ),
            is_published INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
          );
          INSERT INTO matches_migrated (
            id, game, match_number, group_id, participating_teams_json,
            match_date, match_time, instructions, status, is_published, created_at
          )
          SELECT
            id, game, match_number, group_id, participating_teams_json,
            match_date, match_time, instructions, status, is_published, created_at
          FROM matches;
          DROP TABLE matches;
          ALTER TABLE matches_migrated RENAME TO matches;
        `);
      }

      const resultsSql = tableSchemas.find((t) => t.name === 'results')?.sql || '';
      if (resultsSql.includes("IN ('freefire', 'bgmi')")) {
        sqlite.exec(`
          CREATE TABLE results_migrated (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
            game TEXT NOT NULL,
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            placement INTEGER NOT NULL CHECK(placement >= 1),
            kills INTEGER NOT NULL CHECK(kills >= 0),
            placement_points INTEGER NOT NULL DEFAULT 0,
            kill_points INTEGER NOT NULL DEFAULT 0,
            total_points INTEGER NOT NULL DEFAULT 0,
            verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
            verified_by_name TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(match_id, team_id)
          );
          INSERT INTO results_migrated (
            id, match_id, game, team_id, placement, kills,
            placement_points, kill_points, total_points, verified_by, verified_by_name, created_at, updated_at
          )
          SELECT
            id, match_id, game, team_id, placement, kills,
            placement_points, kill_points, total_points, verified_by, verified_by_name, created_at, updated_at
          FROM results;
          DROP TABLE results;
          ALTER TABLE results_migrated RENAME TO results;
        `);
      }

      const scoringSql = tableSchemas.find((t) => t.name === 'scoring_rules')?.sql || '';
      if (scoringSql.includes("IN ('freefire', 'bgmi')")) {
        sqlite.exec(`
          CREATE TABLE scoring_rules_migrated (
            game TEXT PRIMARY KEY,
            kill_point_value INTEGER NOT NULL DEFAULT 1,
            placement_points_json TEXT NOT NULL,
            tie_breaker_rule TEXT NOT NULL
          );
          INSERT INTO scoring_rules_migrated (game, kill_point_value, placement_points_json, tie_breaker_rule)
          SELECT game, kill_point_value, placement_points_json, tie_breaker_rule FROM scoring_rules;
          DROP TABLE scoring_rules;
          ALTER TABLE scoring_rules_migrated RENAME TO scoring_rules;
        `);
      }

      const payoutsSql = tableSchemas.find((t) => t.name === 'payouts')?.sql || '';
      if (payoutsSql.includes("IN ('freefire', 'bgmi')")) {
        sqlite.exec(`
          CREATE TABLE payouts_migrated (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            game TEXT NOT NULL,
            position TEXT NOT NULL CHECK(position IN ('winner', 'runner_up')),
            team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
            prize_amount INTEGER NOT NULL DEFAULT 0,
            payment_reference TEXT NOT NULL DEFAULT '',
            payment_date TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed_paid')),
            verified_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
            verified_by_name TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            UNIQUE(game, position)
          );
          INSERT INTO payouts_migrated (
            id, game, position, team_id, prize_amount, payment_reference,
            payment_date, status, verified_by, verified_by_name, updated_at
          )
          SELECT
            id, game, position, team_id, prize_amount, payment_reference,
            payment_date, status, verified_by, verified_by_name, updated_at
          FROM payouts;
          DROP TABLE payouts;
          ALTER TABLE payouts_migrated RENAME TO payouts;
        `);
      }

      sqlite.exec('COMMIT;');
    } catch (err) {
      sqlite.exec('ROLLBACK;');
      throw err;
    } finally {
      sqlite.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Backfill existing disk uploads into SQLite BLOBs so all QR & screenshot images survive disk loss
  try {
    const qrRow = sqlite
      .prepare('SELECT payment_qr_filename, payment_qr_data FROM settings WHERE id = 1')
      .get() as { payment_qr_filename?: string; payment_qr_data?: Uint8Array | null } | undefined;
    if (qrRow?.payment_qr_filename && !qrRow.payment_qr_data) {
      const qrPath = path.resolve(UPLOADS_DIR, path.basename(qrRow.payment_qr_filename));
      if (qrPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(qrPath)) {
        const buf = fs.readFileSync(qrPath);
        sqlite.prepare('UPDATE settings SET payment_qr_data = ? WHERE id = 1').run(buf);
      }
    }

    const payRows = sqlite
      .prepare("SELECT id, screenshot_filename FROM payments WHERE screenshot_filename != '' AND screenshot_data IS NULL")
      .all() as Array<{ id: number; screenshot_filename: string }>;
    for (const row of payRows) {
      const pPath = path.resolve(UPLOADS_DIR, path.basename(row.screenshot_filename));
      if (pPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(pPath)) {
        const buf = fs.readFileSync(pPath);
        sqlite.prepare('UPDATE payments SET screenshot_data = ? WHERE id = ?').run(buf, row.id);
      }
    }
  } catch {
    // non-fatal image backfill
  }
}

export async function initDatabase() {
  if (IS_POSTGRES) {
    await initPostgresSchema();
  } else if (sqliteInstance) {
    initSqliteSchema(sqliteInstance);
  }

  const now = new Date().toISOString();

  // Check if settings row already exists before seeding defaults
  const existingSettings = await db.get<{ id: number; user_customized: number }>(
    'SELECT id, user_customized FROM settings WHERE id = 1'
  );

  // Seed default games ONLY on an empty database (preserves all admin edits & added games forever)
  const gameCountRow = await db.get<{ cnt: number | string }>('SELECT COUNT(*) as cnt FROM games');
  const gameCount = Number(gameCountRow?.cnt || 0);
  if (gameCount === 0 && !existingSettings) {
    const insertGameSql = `
      INSERT INTO games (
        slug, name, short_code, subtitle, team_size, entry_fee, max_teams,
        uid_label, uid_pattern, uid_hint, require_roll_no, custom_fields_json,
        is_active, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    await db.run(
      insertGameSql,
      'freefire',
      'Free Fire',
      'FF',
      'Battle Royale · Bermuda / Purgatory',
      4,
      99,
      48,
      'Free Fire UID',
      '^\\d{8,12}$',
      '8–12 numeric digits',
      1,
      '[]',
      1,
      1,
      now
    );

    await db.run(
      insertGameSql,
      'bgmi',
      'BGMI',
      'BG',
      'Squad Classic · Erangel / Miramar',
      4,
      99,
      48,
      'BGMI Character ID',
      '^\\d{9,12}$',
      '9–12 numeric digits',
      1,
      '[]',
      1,
      2,
      now
    );
  }

  // Seed default configuration row if missing.
  if (!existingSettings) {
    await db.run(
      `
      INSERT INTO settings (
        id, tournament_name, entry_fee, registration_status,
        registration_start, registration_end, tournament_date, venue,
        max_teams_per_game, ff_first_prize, ff_runner_prize, ff_prize_confirmed,
        bgmi_first_prize, bgmi_runner_prize, bgmi_prize_confirmed,
        payment_upi_id, payment_account_name, payment_instructions, payment_deadline,
        payment_qr_filename, payment_qr_mime,
        screenshot_upload_enabled, allow_cross_game_player, schedules_published,
        announcement_text, contact_email, contact_phone, organizer_info, user_customized, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      1,
      'College Esports Championship',
      99,
      'open',
      '2026-12-12T09:00',
      '2026-12-16T23:59',
      '17 Dec 2026 to 19 Dec 2026',
      'MCE Motihari Auditorium',
      48,
      0,
      0,
      1,
      0,
      0,
      1,
      'mce-esports@upi',
      'MCE Motihari Esports Committee',
      'Scan the official QR code using any UPI app, pay the exact team entry fee, and enter your Transaction / UTR Reference ID while submitting your squad registration.',
      'Before 16 Dec 2026 (11:59 PM)',
      '',
      '',
      1,
      1,
      1,
      'Registrations OPEN until 16 Dec 2026! Tournament runs 17 Dec 2026 to 19 Dec 2026 at MCE Motihari Auditorium.',
      'shivamkumarsv616@gmail.com',
      '8578828580',
      'Student Sports & Gaming Council — Super Admin Contact (Shivam Kumar)',
      0,
      now
    );
  } else if (!existingSettings.user_customized) {
    // Sync legacy untouched seed defaults only when admin has NOT customized settings
    await db.run(
      `
      UPDATE settings
      SET contact_email = 'shivamkumarsv616@gmail.com',
          contact_phone = '8578828580',
          organizer_info = 'Student Sports & Gaming Council — Super Admin Contact (Shivam Kumar)'
      WHERE id = 1 AND contact_email = 'esports-committee@college.edu'
    `
    );

    await db.run(
      `
      UPDATE settings
      SET registration_status = 'open',
          registration_end = '2026-12-16T23:59',
          tournament_date = '17 Dec 2026 to 19 Dec 2026',
          venue = 'MCE Motihari Auditorium',
          ff_prize_confirmed = 1,
          bgmi_prize_confirmed = 1,
          payment_upi_id = CASE WHEN payment_upi_id = 'Configure via Admin Settings' THEN 'mce-esports@upi' ELSE payment_upi_id END,
          payment_account_name = CASE WHEN payment_account_name = 'College Esports Committee' THEN 'MCE Motihari Esports Committee' ELSE payment_account_name END,
          payment_deadline = 'Before 16 Dec 2026 (11:59 PM)',
          announcement_text = 'Registrations OPEN until 16 Dec 2026! Tournament runs 17 Dec 2026 to 19 Dec 2026 at MCE Motihari Auditorium.',
          updated_at = ?
      WHERE id = 1 AND (tournament_date = '2027-01-18' OR venue = 'Main College Auditorium & Gaming Arena')
    `,
      now
    );
  }

  // Ensure scoring rules & payout slots exist for all defined games
  const allGames = await db.all<{ slug: string; name: string }>('SELECT slug, name FROM games');
  for (const g of allGames) {
    const rule = await db.get('SELECT game FROM scoring_rules WHERE game = ?', g.slug);
    if (!rule) {
      const defaultPlacement =
        g.slug === 'freefire'
          ? { '1': 12, '2': 9, '3': 8, '4': 7, '5': 6, '6': 5, '7': 4, '8': 3, '9': 2, '10': 1, '11': 0, '12': 0 }
          : { '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1, '9': 0, '10': 0, '11': 0, '12': 0 };
      const defaultTieBreaker =
        g.slug === 'freefire'
          ? 'Higher total placement points, then total Booyahs (1st place finishes), then total kills, then best single-match placement.'
          : 'Higher total placement points, then total wins (1st place finishes), then total kills, then best single-match placement.';

      await db.run(
        'INSERT INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule) VALUES (?, ?, ?, ?)',
        g.slug,
        1,
        JSON.stringify(defaultPlacement),
        defaultTieBreaker
      );
    }

    for (const position of ['winner', 'runner_up'] as const) {
      const exists = await db.get('SELECT id FROM payouts WHERE game = ? AND position = ?', g.slug, position);
      if (!exists) {
        await db.run(
          `
          INSERT INTO payouts (game, position, team_id, prize_amount, payment_reference, payment_date, status, verified_by_name, updated_at)
          VALUES (?, ?, NULL, 0, '', '', 'pending', '', ?)
        `,
          g.slug,
          position,
          now
        );
      }
    }
  }
}

export async function logAudit(
  adminId: number | null,
  adminName: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
  executor: DbClient = db
) {
  await executor.run(
    `
    INSERT INTO audit_logs (admin_id, admin_name, action, target_type, target_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,
    adminId,
    adminName,
    action,
    targetType,
    targetId,
    details,
    new Date().toISOString()
  );
}
