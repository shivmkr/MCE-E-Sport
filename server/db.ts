import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'tournament.db');
export const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : DEFAULT_DB_PATH;
const DATA_DIR = path.dirname(DB_PATH);
export const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(DATA_DIR, 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

// Enable WAL mode, busy timeout for concurrency, and foreign keys for relational integrity
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'super_admin',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      registration_id TEXT UNIQUE NOT NULL,
      game TEXT NOT NULL CHECK(game IN ('freefire', 'bgmi')),
      team_name TEXT NOT NULL,
      captain_name TEXT NOT NULL,
      captain_email TEXT NOT NULL DEFAULT '',
      captain_phone TEXT NOT NULL,
      college TEXT NOT NULL,
      department TEXT NOT NULL,
      semester TEXT NOT NULL,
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
      slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 4),
      game TEXT NOT NULL CHECK(game IN ('freefire', 'bgmi')),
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
      game TEXT NOT NULL CHECK(game IN ('freefire', 'bgmi')),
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
      game TEXT NOT NULL CHECK(game IN ('freefire', 'bgmi')),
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
      screenshot_upload_enabled INTEGER NOT NULL DEFAULT 1,
      allow_cross_game_player INTEGER NOT NULL DEFAULT 1,
      schedules_published INTEGER NOT NULL DEFAULT 1,
      announcement_text TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      organizer_info TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scoring_rules (
      game TEXT PRIMARY KEY CHECK(game IN ('freefire', 'bgmi')),
      kill_point_value INTEGER NOT NULL DEFAULT 1,
      placement_points_json TEXT NOT NULL,
      tie_breaker_rule TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game TEXT NOT NULL CHECK(game IN ('freefire', 'bgmi')),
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

  // Safe schema migration for existing DBs missing captain_email, email status columns, or player roll_no
  const teamCols = db.prepare('PRAGMA table_info(teams)').all() as Array<{ name: string }>;
  if (!teamCols.some((c) => c.name === 'captain_email')) {
    db.exec("ALTER TABLE teams ADD COLUMN captain_email TEXT NOT NULL DEFAULT '';");
  }
  if (!teamCols.some((c) => c.name === 'leader_email_status')) {
    db.exec("ALTER TABLE teams ADD COLUMN leader_email_status TEXT NOT NULL DEFAULT 'pending';");
  }
  if (!teamCols.some((c) => c.name === 'admin_email_status')) {
    db.exec("ALTER TABLE teams ADD COLUMN admin_email_status TEXT NOT NULL DEFAULT 'pending';");
  }
  if (!teamCols.some((c) => c.name === 'email_error')) {
    db.exec("ALTER TABLE teams ADD COLUMN email_error TEXT NOT NULL DEFAULT '';");
  }
  const playerCols = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!playerCols.some((c) => c.name === 'roll_no')) {
    db.exec("ALTER TABLE players ADD COLUMN roll_no TEXT NOT NULL DEFAULT '';");
  }

  const now = new Date().toISOString();

  // Seed default configuration row if missing.
  const existingSettings = db.prepare('SELECT id FROM settings WHERE id = 1').get();
  if (!existingSettings) {
    db.prepare(`
      INSERT INTO settings (
        id, tournament_name, entry_fee, registration_status,
        registration_start, registration_end, tournament_date, venue,
        max_teams_per_game, ff_first_prize, ff_runner_prize, ff_prize_confirmed,
        bgmi_first_prize, bgmi_runner_prize, bgmi_prize_confirmed,
        payment_upi_id, payment_account_name, payment_instructions, payment_deadline,
        screenshot_upload_enabled, allow_cross_game_player, schedules_published,
        announcement_text, contact_email, contact_phone, organizer_info, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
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
      'Scan the official demo QR code using any UPI app, pay exactly ₹99 per 4-player team, and enter your Transaction / UTR Reference ID while submitting your squad registration.',
      'Before 16 Dec 2026 (11:59 PM)',
      1,
      1,
      1,
      'Registrations OPEN until 16 Dec 2026! Tournament runs 17 Dec 2026 to 19 Dec 2026 at MCE Motihari Auditorium.',
      'shivamkumarsv616@gmail.com',
      '8578828580',
      'Student Sports & Gaming Council — Super Admin Contact (Shivam Kumar)',
      now
    );
  } else {
    // Sync legacy seed defaults if still untouched
    db.prepare(`
      UPDATE settings
      SET contact_email = 'shivamkumarsv616@gmail.com',
          contact_phone = '8578828580',
          organizer_info = 'Student Sports & Gaming Council — Super Admin Contact (Shivam Kumar)'
      WHERE id = 1 AND contact_email = 'esports-committee@college.edu'
    `).run();

    db.prepare(`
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
    `).run(now);
  }

  // Seed default scoring rules for Free Fire & BGMI
  const ffRule = db.prepare("SELECT game FROM scoring_rules WHERE game = 'freefire'").get();
  if (!ffRule) {
    db.prepare('INSERT INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule) VALUES (?, ?, ?, ?)')
      .run(
        'freefire',
        1,
        JSON.stringify({ '1': 12, '2': 9, '3': 8, '4': 7, '5': 6, '6': 5, '7': 4, '8': 3, '9': 2, '10': 1, '11': 0, '12': 0 }),
        'Higher total placement points, then total Booyahs (1st place finishes), then total kills, then best single-match placement.'
      );
  }

  const bgmiRule = db.prepare("SELECT game FROM scoring_rules WHERE game = 'bgmi'").get();
  if (!bgmiRule) {
    db.prepare('INSERT INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule) VALUES (?, ?, ?, ?)')
      .run(
        'bgmi',
        1,
        JSON.stringify({ '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1, '9': 0, '10': 0, '11': 0, '12': 0, '13': 0, '14': 0, '15': 0, '16': 0 }),
        'Higher total placement points, then total Winner Winner Chicken Dinners, then total finishes/kills, then final match rank.'
      );
  }

  // Ensure payout slots exist for Winner & Runner-up per game
  for (const game of ['freefire', 'bgmi'] as const) {
    for (const position of ['winner', 'runner_up'] as const) {
      const exists = db.prepare('SELECT id FROM payouts WHERE game = ? AND position = ?').get(game, position);
      if (!exists) {
        db.prepare(`
          INSERT INTO payouts (game, position, team_id, prize_amount, payment_reference, payment_date, status, verified_by_name, updated_at)
          VALUES (?, ?, NULL, 0, '', '', 'pending', '', ?)
        `).run(game, position, now);
      }
    }
  }
}

export function logAudit(adminId: number | null, adminName: string, action: string, targetType: string, targetId: string, details: string) {
  db.prepare(`
    INSERT INTO audit_logs (admin_id, admin_name, action, target_type, target_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(adminId, adminName, action, targetType, targetId, details, new Date().toISOString());
}
