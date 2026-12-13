import express, { Router } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db, UPLOADS_DIR, logAudit } from './db';
import {
  AuthenticatedRequest,
  hashPassword,
  verifyPassword,
  verifyEnvPasscode,
  signAdminToken,
  revokeAdminToken,
  requireAdmin,
} from './auth';
import {
  sanitizeText,
  normalizePhone,
  isValidGameUid,
  registrationSchema,
  paymentSubmitSchema,
  supportMessageSchema,
  gameConfigSchema,
  detectImageMimeFromMagicBytes,
} from './validation';
import {
  sendRegistrationConfirmationEmail,
  sendNewRegistrationAdminEmail,
  sendApprovalConfirmationEmail,
  sendAdminPasswordResetEmail,
  sendSupportNotificationEmail,
} from './email';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024, // 2 MB max
    files: 1,
  },
});

const publicWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests from this network. Please wait a few minutes and try again.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes before trying again.' },
});

function csvSafeCell(value: unknown): string {
  const str = String(value ?? '').replace(/"/g, '""');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized}"`;
}

function getSettingsRow(): any {
  return db.prepare('SELECT * FROM settings WHERE id = 1').get();
}

function parseGameRow(row: any) {
  let customFields: any[] = [];
  try {
    const parsed = JSON.parse(row.custom_fields_json || '[]');
    if (Array.isArray(parsed)) customFields = parsed;
  } catch {
    customFields = [];
  }
  return {
    slug: String(row.slug),
    name: String(row.name),
    shortCode: String(row.short_code),
    subtitle: String(row.subtitle || ''),
    teamSize: Number(row.team_size) || 4,
    entryFee: Number(row.entry_fee) || 0,
    maxTeams: Number(row.max_teams) || 48,
    uidLabel: String(row.uid_label || 'Game UID'),
    uidPattern: String(row.uid_pattern || '^[A-Za-z0-9_#-]{4,24}$'),
    uidHint: String(row.uid_hint || ''),
    requireRollNo: Boolean(row.require_roll_no),
    customFields,
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order) || 10,
  };
}

function getAllGames(activeOnly = false) {
  const sql = activeOnly
    ? 'SELECT * FROM games WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'
    : 'SELECT * FROM games ORDER BY sort_order ASC, created_at ASC';
  const rows = db.prepare(sql).all() as any[];
  return rows.map(parseGameRow);
}

function getGameRow(slug: string) {
  const clean = sanitizeText(slug, 30).toLowerCase();
  if (!clean) return null;
  const row = db.prepare('SELECT * FROM games WHERE slug = ?').get(clean) as any;
  return row ? parseGameRow(row) : null;
}

function computeLeaderboard(game: string) {
  const teams = db
    .prepare(
      `SELECT id, registration_id, team_name, college, group_id, registration_status
       FROM teams
       WHERE game = ? AND registration_status = 'approved'`
    )
    .all(game) as Array<{
    id: number;
    registration_id: string;
    team_name: string;
    college: string;
    group_id: string;
    registration_status: string;
  }>;

  const results = db
    .prepare(
      `SELECT team_id, placement, kills, placement_points, kill_points, total_points
       FROM results
       WHERE game = ?`
    )
    .all(game) as Array<{
    team_id: number;
    placement: number;
    kills: number;
    placement_points: number;
    kill_points: number;
    total_points: number;
  }>;

  const aggMap = new Map<
    number,
    {
      matchesPlayed: number;
      placementPoints: number;
      killPoints: number;
      totalPoints: number;
      kills: number;
      wins: number;
      bestPlacement: number;
    }
  >();

  for (const r of results) {
    const prev = aggMap.get(r.team_id) || {
      matchesPlayed: 0,
      placementPoints: 0,
      killPoints: 0,
      totalPoints: 0,
      kills: 0,
      wins: 0,
      bestPlacement: 999,
    };
    prev.matchesPlayed += 1;
    prev.placementPoints += r.placement_points;
    prev.killPoints += r.kill_points;
    prev.totalPoints += r.total_points;
    prev.kills += r.kills;
    if (r.placement === 1) prev.wins += 1;
    if (r.placement < prev.bestPlacement) prev.bestPlacement = r.placement;
    aggMap.set(r.team_id, prev);
  }

  const rows = teams.map((t) => {
    const stats = aggMap.get(t.id) || {
      matchesPlayed: 0,
      placementPoints: 0,
      killPoints: 0,
      totalPoints: 0,
      kills: 0,
      wins: 0,
      bestPlacement: 999,
    };
    return {
      teamId: t.id,
      registrationId: t.registration_id,
      teamName: t.team_name,
      college: t.college,
      groupId: t.group_id,
      matchesPlayed: stats.matchesPlayed,
      placementPoints: stats.placementPoints,
      killPoints: stats.killPoints,
      totalPoints: stats.totalPoints,
      kills: stats.kills,
      wins: stats.wins,
      bestPlacement: stats.bestPlacement === 999 ? null : stats.bestPlacement,
    };
  });

  // Sort by Total Points DESC, Placement Points DESC, Wins DESC, Kills DESC, Best Placement ASC
  rows.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.placementPoints !== a.placementPoints) return b.placementPoints - a.placementPoints;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.kills !== a.kills) return b.kills - a.kills;
    return (a.bestPlacement ?? 999) - (b.bestPlacement ?? 999);
  });

  return rows.map((row, idx) => ({
    rank: idx + 1,
    ...row,
  }));
}

export function createApiRouter() {
  const router = Router();

  // ==========================================
  // PUBLIC HEALTH CHECK
  // ==========================================

  router.get('/health', (_req, res) => {
    try {
      const check = db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
      if (!check || check.ok !== 1) {
        return res.status(503).json({
          status: 'error',
          service: 'mce-esport-api',
          database: 'unavailable',
        });
      }
      return res.json({
        status: 'ok',
        service: 'mce-esport-api',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      return res.status(503).json({
        status: 'error',
        service: 'mce-esport-api',
        database: 'unavailable',
      });
    }
  });

  // ==========================================
  // PUBLIC SETTINGS, QR IMAGE & RULES
  // ==========================================

  router.get('/payment-qr', (_req, res) => {
    const s = getSettingsRow();
    if (!s?.payment_qr_filename) {
      return res.status(404).json({ error: 'No custom payment QR uploaded.' });
    }
    const safeFile = path.basename(String(s.payment_qr_filename));
    const resolved = path.resolve(UPLOADS_DIR, safeFile);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'QR image file not found.' });
    }
    res.setHeader('Content-Type', s.payment_qr_mime || 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
    res.sendFile(resolved);
  });

  router.get('/settings/public', (_req, res) => {
    const s = getSettingsRow();
    const games = getAllGames(true);
    const countsRows = db
      .prepare(
        `SELECT game, COUNT(*) as total,
         SUM(CASE WHEN registration_status = 'approved' THEN 1 ELSE 0 END) as approved,
         SUM(CASE WHEN payment_status = 'payment_verified' THEN 1 ELSE 0 END) as verified
         FROM teams WHERE registration_status != 'rejected' GROUP BY game`
      )
      .all() as Array<{ game: string; total: number; approved: number; verified: number }>;

    const counts: Record<string, { registered: number; approved: number; verified: number }> = {};
    const prizes: Record<string, any> = {};

    for (const g of games) {
      const row = countsRows.find((c) => c.game === g.slug) || { total: 0, approved: 0, verified: 0 };
      const fee = g.entryFee > 0 ? g.entryFee : s.entry_fee;
      const collected = row.verified * fee;

      let firstPlace = Math.round(collected * 0.4);
      let runnerUp = Math.round(collected * 0.2);
      if (g.slug === 'freefire' && s.ff_first_prize > 0) firstPlace = s.ff_first_prize;
      if (g.slug === 'freefire' && s.ff_runner_prize > 0) runnerUp = s.ff_runner_prize;
      if (g.slug === 'bgmi' && s.bgmi_first_prize > 0) firstPlace = s.bgmi_first_prize;
      if (g.slug === 'bgmi' && s.bgmi_runner_prize > 0) runnerUp = s.bgmi_runner_prize;

      counts[g.slug] = {
        registered: row.total,
        approved: row.approved,
        verified: row.verified,
      };
      prizes[g.slug] = {
        confirmed: true,
        firstPlacePercent: 40,
        runnerUpPercent: 20,
        refundRanks: [3, 4, 5],
        refundAmount: fee,
        collectedAmount: collected,
        firstPlace,
        runnerUp,
        total: firstPlace + runnerUp + fee * 3,
      };
    }

    const payouts = db
      .prepare(
        `SELECT p.game, p.position, p.prize_amount, p.status, t.team_name, t.registration_id
         FROM payouts p
         LEFT JOIN teams t ON t.id = p.team_id`
      )
      .all() as Array<{
      game: string;
      position: 'winner' | 'runner_up';
      prize_amount: number;
      status: string;
      team_name: string | null;
      registration_id: string | null;
    }>;

    const hasCustomQr = Boolean(s.payment_qr_filename);
    const qrImageUrl = hasCustomQr ? `/api/payment-qr?v=${encodeURIComponent(s.updated_at)}` : '';

    res.json({
      tournamentName: s.tournament_name,
      entryFee: s.entry_fee,
      registrationStatus: s.registration_status,
      registrationStart: s.registration_start,
      registrationEnd: s.registration_end,
      tournamentDate: s.tournament_date,
      venue: s.venue,
      maxTeamsPerGame: s.max_teams_per_game,
      games,
      counts,
      prizes,
      winners: payouts.map((p) => ({
        game: p.game,
        position: p.position,
        prizeAmount: p.prize_amount,
        status: p.status,
        teamName: p.team_name,
        registrationId: p.registration_id,
      })),
      paymentInfo: {
        upiId: s.payment_upi_id,
        accountName: s.payment_account_name,
        instructions: s.payment_instructions,
        deadline: s.payment_deadline,
        screenshotUploadEnabled: Boolean(s.screenshot_upload_enabled),
        hasCustomQr,
        qrImageUrl,
      },
      allowCrossGamePlayer: Boolean(s.allow_cross_game_player),
      schedulesPublished: Boolean(s.schedules_published),
      announcementText: s.announcement_text,
      contactEmail: s.contact_email,
      contactPhone: s.contact_phone,
      organizerInfo: s.organizer_info,
    });
  });

  router.get('/rules/public', (_req, res) => {
    const rules = db.prepare('SELECT * FROM scoring_rules').all() as Array<{
      game: string;
      kill_point_value: number;
      placement_points_json: string;
      tie_breaker_rule: string;
    }>;

    const result: Record<string, any> = {};
    for (const r of rules) {
      result[r.game] = {
        killPointValue: r.kill_point_value,
        placementPoints: JSON.parse(r.placement_points_json),
        tieBreakerRule: r.tie_breaker_rule,
      };
    }
    res.json({ scoringRules: result });
  });

  // ==========================================
  // PUBLIC REGISTRATION & STATUS LOOKUP
  // ==========================================

  router.post('/registrations', publicWriteLimiter, upload.single('screenshot'), async (req, res) => {
    const settings = getSettingsRow();
    if (settings.registration_status !== 'open') {
      return res.status(403).json({
        error:
          'Registration is currently closed pending college administration and publisher clearance. Please check back once the organizer opens registrations.',
      });
    }

    let rawBody: any = req.body || {};
    if (typeof rawBody.players === 'string') {
      try {
        rawBody = { ...rawBody, players: JSON.parse(rawBody.players) };
      } catch {
        return res.status(400).json({ error: 'Invalid player roster format.' });
      }
    }
    if (typeof rawBody.agreements === 'string') {
      try {
        rawBody = { ...rawBody, agreements: JSON.parse(rawBody.agreements) };
      } catch {
        return res.status(400).json({ error: 'Invalid agreement confirmation format.' });
      }
    }
    if (typeof rawBody.customResponses === 'string') {
      try {
        rawBody = { ...rawBody, customResponses: JSON.parse(rawBody.customResponses) };
      } catch {
        return res.status(400).json({ error: 'Invalid custom form responses format.' });
      }
    }

    const parsed = registrationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid registration details',
        issues: parsed.error.issues,
      });
    }

    const data = parsed.data;
    const gameRow = getGameRow(data.game);
    if (!gameRow || !gameRow.isActive) {
      return res.status(400).json({
        error: 'The selected game is not currently active for tournament registration.',
      });
    }

    const game = gameRow.slug;
    const teamFee = gameRow.entryFee >= 0 ? gameRow.entryFee : settings.entry_fee;
    const maxTeams = gameRow.maxTeams || settings.max_teams_per_game;
    const teamName = sanitizeText(data.teamName, 50);
    const captainName = sanitizeText(data.captainName, 80);
    const captainEmail = sanitizeText(data.captainEmail, 120).toLowerCase();
    const captainPhone = normalizePhone(data.captainPhone);
    const college = sanitizeText(data.college, 120);
    const department = sanitizeText(data.department, 80);
    const semester = sanitizeText(data.semester, 30);
    const inlineTransactionId = sanitizeText(data.transactionId || '', 32).toUpperCase();
    const inlinePaymentDate = sanitizeText(data.paymentDate || '', 32) || new Date().toISOString().slice(0, 10);

    if (req.file && !inlineTransactionId) {
      return res.status(400).json({
        error: 'Please enter the Payment Transaction ID / UTR when attaching a payment screenshot.',
      });
    }

    if (data.players.length !== gameRow.teamSize) {
      return res.status(400).json({
        error: `${gameRow.name} requires exactly ${gameRow.teamSize} player${gameRow.teamSize === 1 ? '' : 's'} per team.`,
      });
    }

    // Validate custom form fields defined for this game
    const cleanCustomResponses: Record<string, string> = {};
    for (const field of gameRow.customFields) {
      const rawVal = data.customResponses?.[field.id] ?? '';
      const cleanVal = sanitizeText(String(rawVal), 240);
      if (field.required && !cleanVal) {
        return res.status(400).json({
          error: `Please complete the required field: "${field.label}".`,
        });
      }
      if (cleanVal && field.type === 'select' && Array.isArray(field.options) && field.options.length > 0) {
        if (!field.options.includes(cleanVal)) {
          return res.status(400).json({
            error: `Invalid selection for "${field.label}".`,
          });
        }
      }
      if (cleanVal) {
        cleanCustomResponses[field.label] = cleanVal;
      }
    }

    // Validate all players, Roll Numbers (if required) & UIDs
    const cleanPlayers = data.players.map((p, idx) => ({
      slot: idx + 1,
      fullName: sanitizeText(p.fullName, 80),
      rollNo: sanitizeText(p.rollNo || '', 30).toUpperCase(),
      inGameName: sanitizeText(p.inGameName, 40),
      gameUid: sanitizeText(p.gameUid, 40).replace(/\s+/g, ''),
      phone: idx === 0 ? captainPhone : normalizePhone(p.phone || ''),
    }));

    for (const p of cleanPlayers) {
      if (gameRow.requireRollNo && p.rollNo.length < 2) {
        return res.status(400).json({
          error: `Player ${p.slot} (${p.fullName || 'Unnamed'}) must provide a valid college Roll No.`,
        });
      }
      if (!isValidGameUid(gameRow.uidPattern, p.gameUid)) {
        return res.status(400).json({
          error: `Player ${p.slot} (${p.inGameName || 'Unnamed'}) has an invalid ${gameRow.uidLabel}${
            gameRow.uidHint ? ` (${gameRow.uidHint})` : ''
          }.`,
        });
      }
    }

    // Check duplicate UIDs & duplicate college roll numbers within the same squad submission
    const uidSet = new Set(cleanPlayers.map((p) => p.gameUid));
    if (uidSet.size !== cleanPlayers.length) {
      return res.status(400).json({
        error: `Each of the ${cleanPlayers.length} players must have a unique ${gameRow.uidLabel}.`,
      });
    }
    const nonEmptyRolls = cleanPlayers.map((p) => p.rollNo).filter(Boolean);
    if (new Set(nonEmptyRolls).size !== nonEmptyRolls.length) {
      return res.status(400).json({
        error: 'Each player in the squad must have a unique college Roll No.',
      });
    }

    let screenshotFilename = '';
    let screenshotMime = '';
    if (req.file) {
      if (!settings.screenshot_upload_enabled) {
        return res.status(400).json({ error: 'Screenshot uploads are currently disabled by the administrator.' });
      }
      const detectedMime = detectImageMimeFromMagicBytes(req.file.buffer);
      if (!detectedMime) {
        return res.status(400).json({
          error: 'Invalid screenshot image format. Only valid PNG, JPEG, or WebP images up to 2 MB are allowed.',
        });
      }
      const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
      screenshotFilename = `${crypto.randomUUID()}.${ext}`;
      screenshotMime = detectedMime;
      const destPath = path.resolve(UPLOADS_DIR, screenshotFilename);
      if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload path.' });
      }
      fs.writeFileSync(destPath, req.file.buffer);
    }

    const prefix = gameRow.shortCode;
    const now = new Date().toISOString();
    const initialPaymentStatus = inlineTransactionId ? 'under_verification' : 'awaiting_payment';

    try {
      db.exec('BEGIN IMMEDIATE;');

      // Check capacity inside transaction
      const countRow = db
        .prepare("SELECT COUNT(*) as cnt FROM teams WHERE game = ? AND registration_status != 'rejected'")
        .get(game) as { cnt: number };

      if (countRow.cnt >= maxTeams) {
        db.exec('ROLLBACK;');
        if (screenshotFilename) {
          const p = path.resolve(UPLOADS_DIR, screenshotFilename);
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
        return res.status(409).json({
          error: `Maximum team capacity (${maxTeams}) for ${gameRow.name} has been reached.`,
        });
      }

      // Check duplicate team name in this game
      const dupTeam = db
        .prepare('SELECT id FROM teams WHERE game = ? AND LOWER(team_name) = LOWER(?)')
        .get(game, teamName);
      if (dupTeam) {
        db.exec('ROLLBACK;');
        if (screenshotFilename) {
          const p = path.resolve(UPLOADS_DIR, screenshotFilename);
          if (fs.existsSync(p)) fs.unlinkSync(p);
        }
        return res.status(409).json({
          error: `A team named "${teamName}" is already registered for ${gameRow.name}.`,
        });
      }

      if (inlineTransactionId) {
        const dupTx = db
          .prepare('SELECT id FROM payments WHERE UPPER(transaction_id) = ?')
          .get(inlineTransactionId);
        if (dupTx) {
          db.exec('ROLLBACK;');
          if (screenshotFilename) {
            const p = path.resolve(UPLOADS_DIR, screenshotFilename);
            if (fs.existsSync(p)) fs.unlinkSync(p);
          }
          return res.status(409).json({
            error: 'This Transaction ID / UTR has already been submitted. Each team must submit a unique payment transaction.',
          });
        }
      }

      // Check duplicate player UIDs within the same game (and cross-game if disabled)
      for (const p of cleanPlayers) {
        const dupUid = db
          .prepare('SELECT t.registration_id FROM players pl JOIN teams t ON t.id = pl.team_id WHERE pl.game = ? AND pl.game_uid = ?')
          .get(game, p.gameUid) as { registration_id: string } | undefined;

        if (dupUid) {
          db.exec('ROLLBACK;');
          if (screenshotFilename) {
            const fp = path.resolve(UPLOADS_DIR, screenshotFilename);
            if (fs.existsSync(fp)) fs.unlinkSync(fp);
          }
          return res.status(409).json({
            error: `Player ID ${p.gameUid} (${p.inGameName}) is already registered in ${gameRow.name} (${dupUid.registration_id}).`,
          });
        }

        if (!settings.allow_cross_game_player) {
          const crossDup = db
            .prepare('SELECT t.registration_id FROM players pl JOIN teams t ON t.id = pl.team_id WHERE pl.game != ? AND pl.game_uid = ?')
            .get(game, p.gameUid) as { registration_id: string } | undefined;
          if (crossDup) {
            db.exec('ROLLBACK;');
            if (screenshotFilename) {
              const fp = path.resolve(UPLOADS_DIR, screenshotFilename);
              if (fs.existsSync(fp)) fs.unlinkSync(fp);
            }
            return res.status(409).json({
              error: `Cross-game participation is currently disabled by tournament rules (UID ${p.gameUid} found in ${crossDup.registration_id}).`,
            });
          }
        }
      }

      // Generate atomic sequential Registration ID: FF001, BG001, VL001, etc.
      const lastRow = db
        .prepare('SELECT registration_id FROM teams WHERE game = ? ORDER BY id DESC LIMIT 1')
        .get(game) as { registration_id: string } | undefined;

      let nextNum = 1;
      if (lastRow?.registration_id) {
        const numMatch = lastRow.registration_id.match(/(\d+)$/);
        const parsedNum = numMatch ? parseInt(numMatch[1], 10) : NaN;
        if (!Number.isNaN(parsedNum)) {
          nextNum = parsedNum + 1;
        }
      }
      const registrationId = `${prefix}${String(nextNum).padStart(3, '0')}`;

      const insertTeam = db
        .prepare(
          `INSERT INTO teams (
            registration_id, game, team_name, captain_name, captain_email, captain_phone,
            college, department, semester, custom_responses_json, payment_status, registration_status,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?)`
        )
        .run(
          registrationId,
          game,
          teamName,
          captainName,
          captainEmail,
          captainPhone,
          college,
          department,
          semester,
          JSON.stringify(cleanCustomResponses),
          initialPaymentStatus,
          now,
          now
        );

      const teamId = Number(insertTeam.lastInsertRowid);

      const insertPlayer = db.prepare(
        `INSERT INTO players (team_id, slot, game, full_name, in_game_name, game_uid, roll_no, phone)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of cleanPlayers) {
        insertPlayer.run(teamId, p.slot, game, p.fullName, p.inGameName, p.gameUid, p.rollNo, p.phone);
      }

      if (inlineTransactionId) {
        db.prepare(
          `INSERT INTO payments (
            team_id, amount, transaction_id, payment_date,
            screenshot_filename, screenshot_mime, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'under_verification', ?)`
        ).run(
          teamId,
          teamFee,
          inlineTransactionId,
          inlinePaymentDate,
          screenshotFilename,
          screenshotMime,
          now
        );
      }

      db.exec('COMMIT;');

      const paymentStatusLabel = inlineTransactionId ? 'Under Verification' : 'Awaiting Payment';
      const adminNotifyEmail = (
        process.env.ADMIN_NOTIFICATION_EMAIL ||
        settings.contact_email ||
        'shivamkumarsv616@gmail.com'
      ).trim();

      let leaderStatus: 'sent' | 'failed' | 'not_configured' = 'not_configured';
      let adminStatus: 'sent' | 'failed' | 'not_configured' = 'not_configured';
      const emailErrors: string[] = [];

      try {
        const leaderRes = await sendRegistrationConfirmationEmail({
          to: captainEmail,
          registrationId,
          teamName,
          game,
          gameTitle: gameRow.name,
          teamSize: gameRow.teamSize,
          captainName,
          entryFee: teamFee,
          paymentStatus: paymentStatusLabel,
        });
        leaderStatus = leaderRes.sent
          ? 'sent'
          : leaderRes.provider === 'none'
          ? 'not_configured'
          : 'failed';
        if (leaderRes.error) emailErrors.push(`Leader: ${leaderRes.error}`);
      } catch {
        leaderStatus = 'failed';
        emailErrors.push('Leader: Delivery error');
      }

      try {
        const adminRes = await sendNewRegistrationAdminEmail({
          adminEmail: adminNotifyEmail,
          registrationId,
          teamName,
          game,
          gameTitle: gameRow.name,
          captainName,
          captainEmail,
          captainPhone,
          college,
          transactionId: inlineTransactionId,
          paymentStatus: paymentStatusLabel,
        });
        adminStatus = adminRes.sent
          ? 'sent'
          : adminRes.provider === 'none'
          ? 'not_configured'
          : 'failed';
        if (adminRes.error) emailErrors.push(`Admin: ${adminRes.error}`);
      } catch {
        adminStatus = 'failed';
        emailErrors.push('Admin: Delivery error');
      }

      try {
        db.prepare(
          'UPDATE teams SET leader_email_status = ?, admin_email_status = ?, email_error = ? WHERE id = ?'
        ).run(leaderStatus, adminStatus, emailErrors.join(' | ').slice(0, 300), teamId);
      } catch (statusErr: any) {
        console.warn('Unable to update email delivery status:', statusErr?.message);
      }

      const emailSent = leaderStatus === 'sent';
      return res.status(201).json({
        success: true,
        emailSent,
        adminEmailSent: adminStatus === 'sent',
        registration: {
          registrationId,
          game,
          gameName: gameRow.name,
          teamSize: gameRow.teamSize,
          teamName,
          captainName,
          captainEmail,
          college,
          department,
          semester,
          entryFee: teamFee,
          paymentStatus: initialPaymentStatus,
          registrationStatus: 'pending_approval',
          createdAt: now,
          emailSent,
        },
      });
    } catch (err: any) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback if not active
      }
      if (screenshotFilename) {
        const p = path.resolve(UPLOADS_DIR, screenshotFilename);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      console.error('Registration error:', err);
      return res.status(500).json({ error: 'Unable to complete registration. Please verify details and try again.' });
    }
  });

  // Public status check — requires BOTH Registration ID and Captain Phone for privacy
  function handleStatusLookup(regIdInput: string, phoneInput: string, res: express.Response) {
    const registrationId = sanitizeText(regIdInput, 20).toUpperCase();
    const captainPhone = normalizePhone(phoneInput);

    if (!/^[A-Z]{2,4}\d{3,}$/.test(registrationId) || !/^[6-9]\d{9}$/.test(captainPhone)) {
      return res.status(400).json({
        error: 'Please enter a valid Registration ID (e.g. FF001) and the 10-digit captain mobile number.',
      });
    }

    const team = db
      .prepare(
        `SELECT id, registration_id, game, team_name, captain_name, captain_phone,
                college, department, semester, custom_responses_json, payment_status, registration_status,
                group_id, match_id_label, created_at
         FROM teams WHERE registration_id = ?`
      )
      .get(registrationId) as any;

    if (!team || team.captain_phone !== captainPhone) {
      return res.status(404).json({
        error: 'No matching team found for that Registration ID and captain phone number.',
      });
    }

    const gameRow = getGameRow(team.game);

    const players = db
      .prepare('SELECT slot, in_game_name, game_uid FROM players WHERE team_id = ? ORDER BY slot ASC')
      .all(team.id) as Array<{ slot: number; in_game_name: string; game_uid: string }>;

    const latestPayment = db
      .prepare('SELECT status, payment_date, verification_date, admin_note FROM payments WHERE team_id = ? ORDER BY id DESC LIMIT 1')
      .get(team.id) as any;

    const settings = getSettingsRow();
    let teamMatches: any[] = [];
    if (team.registration_status === 'approved' && settings.schedules_published) {
      const allGameMatches = db
        .prepare(
          `SELECT id, game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status
           FROM matches WHERE game = ? AND is_published = 1 ORDER BY match_date ASC, match_time ASC`
        )
        .all(team.game) as any[];

      teamMatches = allGameMatches
        .filter((m) => {
          const teamsList: string[] = JSON.parse(m.participating_teams_json || '[]');
          return (
            teamsList.includes(team.registration_id) ||
            (team.group_id && m.group_id.toLowerCase() === team.group_id.toLowerCase())
          );
        })
        .map((m) => ({
          id: m.id,
          matchNumber: m.match_number,
          groupId: m.group_id,
          matchDate: m.match_date,
          matchTime: m.match_time,
          instructions: m.instructions,
          status: m.status,
        }));
    }

    let customResponses: Record<string, string> = {};
    try {
      customResponses = JSON.parse(team.custom_responses_json || '{}');
    } catch {
      customResponses = {};
    }

    // Never expose raw phone numbers or payment screenshots in status lookup
    return res.json({
      registrationId: team.registration_id,
      game: team.game,
      gameName: gameRow?.name || team.game.toUpperCase(),
      teamName: team.team_name,
      captainName: team.captain_name,
      college: team.college,
      department: team.department,
      semester: team.semester,
      customResponses,
      paymentStatus: team.payment_status,
      registrationStatus: team.registration_status,
      groupId: team.group_id,
      matchIdLabel: team.match_id_label,
      createdAt: team.created_at,
      players: players.map((p) => ({
        slot: p.slot,
        inGameName: p.in_game_name,
        gameUid: p.game_uid,
      })),
      paymentSummary: latestPayment
        ? {
            status: latestPayment.status,
            paymentDate: latestPayment.payment_date,
            verificationDate: latestPayment.verification_date,
            note: latestPayment.status === 'payment_rejected' ? latestPayment.admin_note : '',
          }
        : null,
      matches: teamMatches,
    });
  }

  router.post('/registrations/lookup', publicWriteLimiter, (req, res) => {
    handleStatusLookup(req.body?.registrationId || '', req.body?.captainPhone || '', res);
  });

  router.get('/registrations/:registrationId', publicWriteLimiter, (req, res) => {
    const phone = String(req.headers['x-captain-phone'] || req.query.phone || '');
    handleStatusLookup(req.params.registrationId, phone, res);
  });

  // ==========================================
  // PUBLIC PAYMENT SUBMISSION
  // ==========================================

  router.post('/payments/submit', publicWriteLimiter, upload.single('screenshot'), (req, res) => {
    const settings = getSettingsRow();
    const parsed = paymentSubmitSchema.safeParse({
      registrationId: req.body?.registrationId,
      transactionId: req.body?.transactionId,
      paymentDate: req.body?.paymentDate,
    });

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid payment details',
      });
    }

    const registrationId = parsed.data.registrationId.toUpperCase();
    const transactionId = parsed.data.transactionId.toUpperCase();
    const paymentDate = sanitizeText(parsed.data.paymentDate, 32);

    const team = db
      .prepare('SELECT id, registration_id, game, team_name, payment_status, registration_status FROM teams WHERE registration_id = ?')
      .get(registrationId) as any;

    if (!team) {
      return res.status(404).json({ error: `Registration ID ${registrationId} was not found.` });
    }

    if (team.registration_status === 'rejected' || team.registration_status === 'disqualified') {
      return res.status(400).json({ error: 'This registration is rejected or disqualified and cannot accept payments.' });
    }

    if (team.payment_status === 'payment_verified') {
      return res.status(400).json({ error: 'Payment for this team has already been verified.' });
    }

    if (settings.registration_status !== 'open' && team.payment_status === 'awaiting_payment') {
      return res.status(403).json({
        error: 'Payment collection is currently closed pending college administration clearance.',
      });
    }

    const dupTx = db
      .prepare('SELECT id, team_id FROM payments WHERE UPPER(transaction_id) = ?')
      .get(transactionId) as { id: number; team_id: number } | undefined;

    if (dupTx) {
      return res.status(409).json({
        error: 'This Transaction ID / UTR has already been submitted. Each team must submit a unique payment transaction.',
      });
    }

    const gameRow = getGameRow(team.game);
    const amount = gameRow && gameRow.entryFee >= 0 ? gameRow.entryFee : settings.entry_fee;

    let screenshotFilename = '';
    let screenshotMime = '';

    if (req.file) {
      if (!settings.screenshot_upload_enabled) {
        return res.status(400).json({ error: 'Screenshot uploads are currently disabled by the administrator.' });
      }
      const detectedMime = detectImageMimeFromMagicBytes(req.file.buffer);
      if (!detectedMime) {
        return res.status(400).json({
          error: 'Invalid screenshot image format. Only valid PNG, JPEG, or WebP images up to 2 MB are allowed.',
        });
      }
      const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
      screenshotFilename = `${crypto.randomUUID()}.${ext}`;
      screenshotMime = detectedMime;
      const destPath = path.resolve(UPLOADS_DIR, screenshotFilename);
      if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload path.' });
      }
      fs.writeFileSync(destPath, req.file.buffer);
    }

    const now = new Date().toISOString();
    try {
      db.exec('BEGIN IMMEDIATE;');
      db.prepare(
        `INSERT INTO payments (
          team_id, amount, transaction_id, payment_date,
          screenshot_filename, screenshot_mime, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'under_verification', ?)`
      ).run(team.id, amount, transactionId, paymentDate, screenshotFilename, screenshotMime, now);

      db.prepare("UPDATE teams SET payment_status = 'under_verification', updated_at = ? WHERE id = ?").run(now, team.id);
      db.exec('COMMIT;');

      return res.status(201).json({
        success: true,
        receipt: {
          registrationId: team.registration_id,
          teamName: team.team_name,
          game: team.game,
          amount,
          paymentStatus: 'under_verification',
          registrationStatus: team.registration_status,
          submittedAt: now,
        },
      });
    } catch (err: any) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      if (screenshotFilename) {
        const p = path.resolve(UPLOADS_DIR, screenshotFilename);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      console.error('Payment submission error:', err);
      return res.status(500).json({ error: 'Failed to submit payment details.' });
    }
  });

  // ==========================================
  // PUBLIC MATCHES, LEADERBOARDS & SUPPORT
  // ==========================================

  router.get('/matches', (req, res) => {
    const settings = getSettingsRow();
    if (!settings.schedules_published) {
      return res.json({ published: false, matches: [] });
    }
    const rawGame = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
    const gameFilter = rawGame && rawGame !== 'all' ? rawGame : null;
    const rows = gameFilter
      ? (db
          .prepare(
            `SELECT id, game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status
             FROM matches WHERE is_published = 1 AND game = ? ORDER BY match_date ASC, match_time ASC, match_number ASC`
          )
          .all(gameFilter) as any[])
      : (db
          .prepare(
            `SELECT id, game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status
             FROM matches WHERE is_published = 1 ORDER BY match_date ASC, match_time ASC, match_number ASC`
          )
          .all() as any[]);

    res.json({
      published: true,
      matches: rows.map((m) => ({
        id: m.id,
        game: m.game,
        matchNumber: m.match_number,
        groupId: m.group_id,
        participatingTeams: JSON.parse(m.participating_teams_json || '[]'),
        matchDate: m.match_date,
        matchTime: m.match_time,
        instructions: m.instructions,
        status: m.status,
      })),
    });
  });

  router.get('/leaderboard', (req, res) => {
    const g = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
    if (g) {
      return res.json({
        game: g,
        leaderboard: computeLeaderboard(g),
      });
    }
    const games = getAllGames(true);
    const out: Record<string, any> = {};
    for (const item of games) {
      out[item.slug] = computeLeaderboard(item.slug);
    }
    return res.json(out);
  });

  router.get('/leaderboard/:game', (req, res) => {
    const game = sanitizeText(req.params.game, 30).toLowerCase();
    res.json({
      game,
      leaderboard: computeLeaderboard(game),
    });
  });

  router.post('/support', publicWriteLimiter, async (req, res) => {
    const parsed = supportMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid support request' });
    }
    const { name, email, registrationId, subject, message } = parsed.data;
    const cleanName = sanitizeText(name, 80);
    const cleanEmail = sanitizeText(email, 120);
    const cleanRegId = sanitizeText(registrationId || '', 20).toUpperCase();
    const cleanSubject = sanitizeText(subject, 120);
    const cleanMessage = sanitizeText(message, 1500);

    db.prepare(
      `INSERT INTO support_messages (name, email, registration_id, subject, message, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`
    ).run(cleanName, cleanEmail, cleanRegId, cleanSubject, cleanMessage, new Date().toISOString());

    const settings = getSettingsRow();
    const adminEmail = settings?.contact_email || 'shivamkumarsv616@gmail.com';
    let emailSent = false;
    try {
      const delivery = await sendSupportNotificationEmail({
        adminEmail,
        senderName: cleanName,
        senderEmail: cleanEmail,
        registrationId: cleanRegId,
        subject: cleanSubject,
        message: cleanMessage,
      });
      emailSent = delivery.sent;
    } catch {
      emailSent = false;
    }

    res.status(201).json({
      success: true,
      emailSent,
      message: emailSent
        ? `Support inquiry recorded and forwarded directly to ${adminEmail}.`
        : 'Support inquiry recorded for the organizing committee. They will respond to your email shortly.',
    });
  });

  // ==========================================
  // ADMIN AUTHENTICATION & FIRST-RUN SETUP
  // ==========================================

  router.get('/admin/auth-status', (_req, res) => {
    const adminCount = (db.prepare('SELECT COUNT(*) as cnt FROM admins WHERE is_active = 1').get() as { cnt: number }).cnt;
    const envPasscodeConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    res.json({
      hasAdminAccount: adminCount > 0,
      envPasscodeConfigured,
    });
  });

  // One-time atomic bootstrap route when no admin exists and no ADMIN_PASSCODE is configured
  router.post('/admin/bootstrap', authLimiter, (req, res) => {
    if ((process.env.ADMIN_PASSCODE || '').trim()) {
      return res.status(403).json({
        error: 'Admin passcode is managed via environment settings. Use the standard login form.',
      });
    }

    const name = sanitizeText(req.body?.name, 80);
    const email = sanitizeText(req.body?.email, 120).toLowerCase();
    const password = String(req.body?.password || '');

    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
      return res.status(400).json({
        error: 'Provide your organizer name, valid email address, and a strong password (at least 8 characters).',
      });
    }

    try {
      db.exec('BEGIN IMMEDIATE;');
      const adminCount = (db.prepare('SELECT COUNT(*) as cnt FROM admins').get() as { cnt: number }).cnt;
      if (adminCount > 0) {
        db.exec('ROLLBACK;');
        return res.status(403).json({ error: 'An admin account has already been claimed. Please log in instead.' });
      }

      const passwordHash = hashPassword(password);
      const now = new Date().toISOString();
      const info = db
        .prepare('INSERT INTO admins (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .run(name, email, passwordHash, 'super_admin', now);
      const adminId = Number(info.lastInsertRowid);
      logAudit(adminId, name, 'ADMIN_BOOTSTRAP', 'admin', String(adminId), `Initial organizer account created (${email})`);
      db.exec('COMMIT;');

      const token = signAdminToken({ id: adminId, name, email, role: 'super_admin' });
      return res.status(201).json({
        token,
        admin: { id: adminId, name, email, role: 'super_admin' },
      });
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      console.error('Admin bootstrap error:', err);
      return res.status(500).json({ error: 'Failed to initialize admin account.' });
    }
  });

  router.post('/admin/login', authLimiter, (req, res) => {
    const email = sanitizeText(req.body?.email || '', 120).toLowerCase();
    const password = String(req.body?.password || '');

    if (!password) {
      return res.status(400).json({ error: 'Password or organizer passcode is required.' });
    }

    // Check configured ADMIN_PASSCODE first (always overrides if configured)
    if (verifyEnvPasscode(password)) {
      const adminEmail =
        email || (process.env.ADMIN_EMAIL || 'shivamkumarsv616@gmail.com').trim().toLowerCase();
      const token = signAdminToken({
        id: 0,
        name: 'Shivam Kumar (Super Admin)',
        email: adminEmail,
        role: 'super_admin',
      });
      logAudit(null, 'Shivam Kumar', 'ADMIN_LOGIN', 'auth', adminEmail, 'Signed in via configured ADMIN_PASSCODE');
      return res.json({
        token,
        admin: { id: 0, name: 'Shivam Kumar (Super Admin)', email: adminEmail, role: 'super_admin' },
      });
    }

    if (!email) {
      return res.status(400).json({ error: 'Organizer email is required.' });
    }

    const admin = db
      .prepare('SELECT id, name, email, password_hash, role, is_active FROM admins WHERE LOWER(email) = ?')
      .get(email) as
      | { id: number; name: string; email: string; password_hash: string; role: string; is_active: number }
      | undefined;

    if (!admin || admin.is_active !== 1 || !verifyPassword(password, admin.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signAdminToken({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
    });
    logAudit(admin.id, admin.name, 'ADMIN_LOGIN', 'auth', String(admin.id), 'Signed in to organizer dashboard');

    return res.json({
      token,
      admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
    });
  });

  router.post('/admin/forgot-password', authLimiter, async (req, res) => {
    const email = sanitizeText(req.body?.email || '', 120).toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid administrator email address.' });
    }

    const admin = db
      .prepare('SELECT id, name, email, is_active FROM admins WHERE LOWER(email) = ?')
      .get(email) as { id: number; name: string; email: string; is_active: number } | undefined;

    // Generic message when email not found to avoid enumeration
    if (!admin || admin.is_active !== 1) {
      return res.json({
        success: true,
        emailSent: false,
        message: 'If this email belongs to an active Super Admin account, a reset verification code has been dispatched.',
      });
    }

    const resetCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const tokenHash = crypto.createHash('sha256').update(resetCode).digest('hex');
    const expiresAt = Date.now() + 15 * 60 * 1000;
    const now = new Date().toISOString();

    db.prepare('UPDATE password_resets SET used = 1 WHERE admin_id = ? AND used = 0').run(admin.id);
    db.prepare(
      'INSERT INTO password_resets (admin_id, email, token_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(admin.id, admin.email, tokenHash, expiresAt, now);

    const delivery = await sendAdminPasswordResetEmail({
      to: admin.email,
      resetCode,
      expiresMinutes: 15,
    });

    logAudit(
      admin.id,
      admin.name,
      'ADMIN_PASSWORD_RESET_REQUEST',
      'auth',
      admin.email,
      delivery.sent ? `Reset code sent via ${delivery.provider}` : 'Reset code generated (email provider not configured)'
    );

    return res.json({
      success: true,
      emailSent: delivery.sent,
      message: delivery.sent
        ? 'A 15-minute verification code has been emailed to the Super Admin address.'
        : 'Transactional email is not configured on the server. Configure SMTP_* or RESEND_API_KEY in environment secrets, or reset using your configured ADMIN_PASSCODE.',
    });
  });

  router.post('/admin/reset-password', authLimiter, (req, res) => {
    const email = sanitizeText(req.body?.email || '', 120).toLowerCase();
    const resetCode = sanitizeText(req.body?.resetCode || '', 32).toUpperCase();
    const adminPasscode = String(req.body?.adminPasscode || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid administrator email is required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }

    const admin = db
      .prepare('SELECT id, name, email, is_active FROM admins WHERE LOWER(email) = ?')
      .get(email) as { id: number; name: string; email: string; is_active: number } | undefined;

    if (adminPasscode && verifyEnvPasscode(adminPasscode)) {
      const passwordHash = hashPassword(newPassword);
      const now = new Date().toISOString();
      if (admin) {
        db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(passwordHash, admin.id);
        logAudit(admin.id, admin.name, 'ADMIN_PASSWORD_RESET', 'auth', admin.email, 'Password reset via ADMIN_PASSCODE');
      } else if (email === 'shivamkumarsv616@gmail.com') {
        db.prepare('INSERT INTO admins (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)').run(
          'Shivam Kumar',
          email,
          passwordHash,
          'super_admin',
          now
        );
        logAudit(null, 'Shivam Kumar', 'ADMIN_PASSWORD_RESET', 'auth', email, 'Super Admin account initialized via ADMIN_PASSCODE');
      } else {
        return res.status(404).json({ error: 'Admin account not found.' });
      }
      return res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
    }

    if (!admin || admin.is_active !== 1 || !resetCode) {
      return res.status(400).json({ error: 'Valid reset verification code or ADMIN_PASSCODE is required.' });
    }

    const tokenHash = crypto.createHash('sha256').update(resetCode).digest('hex');
    const resetRow = db
      .prepare(
        `SELECT id, expires_at FROM password_resets
         WHERE admin_id = ? AND token_hash = ? AND used = 0
         ORDER BY id DESC LIMIT 1`
      )
      .get(admin.id, tokenHash) as { id: number; expires_at: number } | undefined;

    if (!resetRow || Date.now() > resetRow.expires_at) {
      return res.status(400).json({ error: 'Invalid or expired reset verification code.' });
    }

    const passwordHash = hashPassword(newPassword);
    db.exec('BEGIN IMMEDIATE;');
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(passwordHash, admin.id);
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(resetRow.id);
    db.exec('COMMIT;');

    logAudit(admin.id, admin.name, 'ADMIN_PASSWORD_RESET', 'auth', admin.email, 'Password reset via email verification code');
    return res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
  });

  router.post('/admin/change-password', requireAdmin, (req: AuthenticatedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }

    if (!req.admin || req.admin.id === 0) {
      return res.status(400).json({
        error: 'Environment passcode sessions are managed via ADMIN_PASSCODE in Secrets.',
      });
    }

    const admin = db
      .prepare('SELECT id, name, email, password_hash FROM admins WHERE id = ?')
      .get(req.admin.id) as { id: number; name: string; email: string; password_hash: string } | undefined;

    if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const passwordHash = hashPassword(newPassword);
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(passwordHash, admin.id);
    logAudit(admin.id, admin.name, 'ADMIN_PASSWORD_CHANGE', 'auth', admin.email, 'Changed organizer password');
    return res.json({ success: true, message: 'Admin password changed successfully.' });
  });

  router.post('/admin/logout', requireAdmin, (req: AuthenticatedRequest, res) => {
    const token = (req.headers.authorization || '').slice(7).trim();
    revokeAdminToken(token);
    if (req.admin) {
      logAudit(req.admin.id || null, req.admin.name, 'ADMIN_LOGOUT', 'auth', String(req.admin.id), 'Logged out');
    }
    res.json({ success: true });
  });

  router.get('/admin/profile', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({ admin: req.admin });
  });

  router.get('/admin/me', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({ admin: req.admin });
  });

  // ==========================================
  // ADMIN OVERVIEW & STATS
  // ==========================================

  router.get('/admin/overview', requireAdmin, (_req, res) => {
    const settings = getSettingsRow();
    const games = getAllGames(false);
    const totalTeams = (db.prepare('SELECT COUNT(*) as cnt FROM teams').get() as { cnt: number }).cnt;
    const gameCountsRows = db.prepare('SELECT game, COUNT(*) as cnt FROM teams GROUP BY game').all() as Array<{
      game: string;
      cnt: number;
    }>;
    const countsByGame: Record<string, number> = {};
    for (const g of games) {
      countsByGame[g.slug] = gameCountsRows.find((r) => r.game === g.slug)?.cnt || 0;
    }

    const ffTeams = countsByGame.freefire || 0;
    const bgmiTeams = countsByGame.bgmi || 0;
    const pendingPayments = (
      db.prepare("SELECT COUNT(*) as cnt FROM teams WHERE payment_status IN ('awaiting_payment', 'payment_submitted', 'under_verification')").get() as {
        cnt: number;
      }
    ).cnt;
    const verifiedPayments = (db.prepare("SELECT COUNT(*) as cnt FROM teams WHERE payment_status = 'payment_verified'").get() as { cnt: number }).cnt;
    const approvedTeams = (db.prepare("SELECT COUNT(*) as cnt FROM teams WHERE registration_status = 'approved'").get() as { cnt: number }).cnt;
    const rejectedRegistrations = (
      db.prepare("SELECT COUNT(*) as cnt FROM teams WHERE registration_status IN ('rejected', 'disqualified')").get() as { cnt: number }
    ).cnt;

    const totalCollectedRow = db
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(g.entry_fee, ?)), 0) as total
         FROM teams t
         LEFT JOIN games g ON g.slug = t.game
         WHERE t.payment_status = 'payment_verified'`
      )
      .get(settings.entry_fee) as { total: number };
    const totalCollectedAmount = Number(totalCollectedRow?.total || 0);
    const prizePoolAllocation =
      settings.ff_first_prize + settings.ff_runner_prize + settings.bgmi_first_prize + settings.bgmi_runner_prize;

    const recentAuditLogs = db
      .prepare('SELECT id, admin_name, action, target_type, target_id, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 20')
      .all();

    res.json({
      stats: {
        totalTeams,
        freefireRegistrations: ffTeams,
        bgmiRegistrations: bgmiTeams,
        countsByGame,
        pendingPayments,
        verifiedPayments,
        approvedTeams,
        rejectedRegistrations,
        totalCollectedAmount,
        prizePoolAllocation,
      },
      recentAuditLogs,
    });
  });

  // ==========================================
  // ADMIN MODULE 1 & 3: REGISTRATIONS & TEAMS
  // ==========================================

  router.get('/admin/registrations', requireAdmin, (req, res) => {
    const rawGame = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
    const game = rawGame && rawGame !== 'all' ? rawGame : null;
    const paymentStatus = sanitizeText(req.query.paymentStatus || '', 40);
    const registrationStatus = sanitizeText(req.query.registrationStatus || '', 40);
    const q = sanitizeText(req.query.q || '', 60).toLowerCase();

    let sql = 'SELECT * FROM teams WHERE 1=1';
    const params: any[] = [];

    if (game) {
      sql += ' AND game = ?';
      params.push(game);
    }
    if (paymentStatus && paymentStatus !== 'all') {
      sql += ' AND payment_status = ?';
      params.push(paymentStatus);
    }
    if (registrationStatus && registrationStatus !== 'all') {
      sql += ' AND registration_status = ?';
      params.push(registrationStatus);
    }
    if (q) {
      sql += ' AND (LOWER(registration_id) LIKE ? OR LOWER(team_name) LIKE ? OR LOWER(captain_name) LIKE ? OR LOWER(college) LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY id DESC';

    const teams = db.prepare(sql).all(...params) as any[];
    const playersStmt = db.prepare('SELECT slot, full_name, roll_no, in_game_name, game_uid, phone FROM players WHERE team_id = ? ORDER BY slot ASC');
    const paymentStmt = db.prepare(
      'SELECT id, amount, transaction_id, payment_date, screenshot_filename, status, verified_by_name, verification_date, admin_note FROM payments WHERE team_id = ? ORDER BY id DESC LIMIT 1'
    );

    const enriched = teams.map((t) => {
      const players = playersStmt.all(t.id) as any[];
      const latestPayment = paymentStmt.get(t.id) as any;
      let customResponses: Record<string, string> = {};
      try {
        customResponses = JSON.parse(t.custom_responses_json || '{}');
      } catch {
        customResponses = {};
      }
      return {
        id: t.id,
        registrationId: t.registration_id,
        game: t.game,
        teamName: t.team_name,
        captainName: t.captain_name,
        captainEmail: t.captain_email || '',
        captainPhone: t.captain_phone,
        college: t.college,
        department: t.department,
        semester: t.semester,
        customResponses,
        paymentStatus: t.payment_status,
        registrationStatus: t.registration_status,
        groupId: t.group_id,
        matchIdLabel: t.match_id_label,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        players: players.map((p) => ({
          slot: p.slot,
          fullName: p.full_name,
          rollNo: p.roll_no || '',
          inGameName: p.in_game_name,
          gameUid: p.game_uid,
          phone: p.phone,
        })),
        latestPayment: latestPayment
          ? {
              id: latestPayment.id,
              amount: latestPayment.amount,
              transactionId: latestPayment.transaction_id,
              paymentDate: latestPayment.payment_date,
              hasScreenshot: Boolean(latestPayment.screenshot_filename),
              status: latestPayment.status,
              verifiedByName: latestPayment.verified_by_name,
              verificationDate: latestPayment.verification_date,
              adminNote: latestPayment.admin_note,
            }
          : null,
      };
    });

    res.json({ teams: enriched });
  });

  router.get('/admin/registrations/export', requireAdmin, (req: AuthenticatedRequest, res) => {
    const rawGame = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
    const game = rawGame && rawGame !== 'all' ? rawGame : null;
    const teams = game
      ? (db.prepare('SELECT * FROM teams WHERE game = ? ORDER BY id ASC').all(game) as any[])
      : (db.prepare('SELECT * FROM teams ORDER BY id ASC').all() as any[]);
    const playersStmt = db.prepare('SELECT slot, full_name, roll_no, in_game_name, game_uid FROM players WHERE team_id = ? ORDER BY slot ASC');

    const playersByTeam = new Map<number, any[]>();
    let maxPlayers = 4;
    for (const t of teams) {
      const pls = playersStmt.all(t.id) as any[];
      playersByTeam.set(t.id, pls);
      if (pls.length > maxPlayers) maxPlayers = pls.length;
    }

    const headers = [
      'Registration ID',
      'Game',
      'Team Name',
      'Captain Name',
      'Captain Email',
      'Captain Phone',
      'College',
      'Department',
      'Semester',
      'Custom Fields',
      'Payment Status',
      'Registration Status',
      'Group',
      'Match ID',
    ];
    for (let i = 1; i <= maxPlayers; i++) {
      headers.push(`P${i} Name`, `P${i} Roll No`, `P${i} IGN`, `P${i} UID`);
    }
    headers.push('Registered At');

    const lines = [headers.map(csvSafeCell).join(',')];
    for (const t of teams) {
      const players = playersByTeam.get(t.id) || [];
      let customSummary = '';
      try {
        const cr = JSON.parse(t.custom_responses_json || '{}') as Record<string, string>;
        customSummary = Object.entries(cr)
          .map(([k, v]) => `${k}: ${v}`)
          .join(' | ');
      } catch {
        customSummary = '';
      }
      const row = [
        t.registration_id,
        t.game.toUpperCase(),
        t.team_name,
        t.captain_name,
        t.captain_email || '',
        t.captain_phone,
        t.college,
        t.department,
        t.semester,
        customSummary,
        t.payment_status,
        t.registration_status,
        t.group_id,
        t.match_id_label,
      ];
      for (let i = 0; i < maxPlayers; i++) {
        const p = players[i];
        row.push(p?.full_name || '', p?.roll_no || '', p?.in_game_name || '', p?.game_uid || '');
      }
      row.push(t.created_at);
      lines.push(row.map(csvSafeCell).join(','));
    }

    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'EXPORT_CSV', 'teams', game || 'all', `Exported ${teams.length} team rows`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cec-registrations-${game || 'all'}.csv"`);
    res.send(lines.join('\n'));
  });

  router.patch('/admin/registrations/:id/approve', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const teamId = Number(req.params.id);
    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as any;
    if (!team) {
      return res.status(404).json({ error: 'Team not found.' });
    }
    if (team.payment_status !== 'payment_verified') {
      return res.status(400).json({
        error: 'Payment must be verified before approving this team.',
      });
    }
    const now = new Date().toISOString();
    db.prepare("UPDATE teams SET registration_status = 'approved', updated_at = ? WHERE id = ?").run(now, teamId);
    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'APPROVE_TEAM',
      'team',
      team.registration_id,
      `Approved ${team.team_name} (${team.game})`
    );
    if (team.captain_email) {
      const gameRow = getGameRow(team.game);
      sendApprovalConfirmationEmail({
        to: team.captain_email,
        registrationId: team.registration_id,
        teamName: team.team_name,
        game: team.game,
        gameTitle: gameRow?.name,
        entryFee: gameRow?.entryFee,
      }).catch(() => {});
    }
    res.json({ success: true });
  });

  router.patch('/admin/registrations/:id/reject', requireAdmin, (req: AuthenticatedRequest, res) => {
    const teamId = Number(req.params.id);
    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as any;
    if (!team) {
      return res.status(404).json({ error: 'Team not found.' });
    }
    const reason = sanitizeText(req.body?.reason || 'Rejected by tournament administrator', 200);
    const now = new Date().toISOString();
    db.prepare("UPDATE teams SET registration_status = 'rejected', updated_at = ? WHERE id = ?").run(now, teamId);
    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'REJECT_TEAM', 'team', team.registration_id, reason);
    res.json({ success: true });
  });

  router.patch('/admin/registrations/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const teamId = Number(req.params.id);
    const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId) as any;
    if (!team) {
      return res.status(404).json({ error: 'Team not found.' });
    }

    const teamName = req.body?.teamName ? sanitizeText(req.body.teamName, 50) : team.team_name;
    const college = req.body?.college ? sanitizeText(req.body.college, 120) : team.college;
    const department = req.body?.department ? sanitizeText(req.body.department, 80) : team.department;
    const semester = req.body?.semester ? sanitizeText(req.body.semester, 30) : team.semester;
    const groupId = req.body?.groupId !== undefined ? sanitizeText(req.body.groupId, 30) : team.group_id;
    const matchIdLabel = req.body?.matchIdLabel !== undefined ? sanitizeText(req.body.matchIdLabel, 30) : team.match_id_label;
    const registrationStatus =
      req.body?.registrationStatus && ['pending_approval', 'approved', 'rejected', 'disqualified'].includes(req.body.registrationStatus)
        ? req.body.registrationStatus
        : team.registration_status;

    if (registrationStatus === 'approved' && team.payment_status !== 'payment_verified') {
      return res.status(400).json({ error: 'Cannot set status to approved until payment is verified.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE teams
       SET team_name = ?, college = ?, department = ?, semester = ?, group_id = ?, match_id_label = ?, registration_status = ?, updated_at = ?
       WHERE id = ?`
    ).run(teamName, college, department, semester, groupId, matchIdLabel, registrationStatus, now, teamId);

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'UPDATE_TEAM',
      'team',
      team.registration_id,
      `Updated group="${groupId}", matchId="${matchIdLabel}", status="${registrationStatus}"`
    );
    res.json({ success: true });
  });

  // ==========================================
  // ADMIN MODULE 2: PAYMENT VERIFICATION
  // ==========================================

  router.get('/admin/payments', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, t.registration_id, t.team_name, t.game, t.captain_name, t.registration_status
         FROM payments p
         JOIN teams t ON t.id = p.team_id
         ORDER BY p.id DESC`
      )
      .all() as any[];

    res.json({
      payments: rows.map((r) => ({
        id: r.id,
        teamId: r.team_id,
        registrationId: r.registration_id,
        teamName: r.team_name,
        game: r.game,
        captainName: r.captain_name,
        registrationStatus: r.registration_status,
        amount: r.amount,
        transactionId: r.transaction_id,
        paymentDate: r.payment_date,
        hasScreenshot: Boolean(r.screenshot_filename),
        status: r.status,
        verifiedByName: r.verified_by_name,
        verificationDate: r.verification_date,
        adminNote: r.admin_note,
        createdAt: r.created_at,
      })),
    });
  });

  // Secure authenticated screenshot retrieval (never publicly hosted)
  router.get('/admin/payments/:id/screenshot', requireAdmin, (req, res) => {
    const payment = db
      .prepare('SELECT screenshot_filename, screenshot_mime FROM payments WHERE id = ?')
      .get(Number(req.params.id)) as { screenshot_filename: string; screenshot_mime: string } | undefined;

    if (!payment || !payment.screenshot_filename) {
      return res.status(404).json({ error: 'No screenshot available for this payment.' });
    }

    const safeFile = path.basename(payment.screenshot_filename);
    const resolved = path.resolve(UPLOADS_DIR, safeFile);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'Screenshot file not found.' });
    }

    res.setHeader('Content-Type', payment.screenshot_mime || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(resolved);
  });

  router.patch('/admin/payments/:id/verify', requireAdmin, (req: AuthenticatedRequest, res) => {
    const paymentId = Number(req.params.id);
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as any;
    if (!payment) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }
    const adminNote = sanitizeText(req.body?.adminNote || 'Payment verified against bank/UPI statement', 240);
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE;');
    db.prepare(
      `UPDATE payments
       SET status = 'payment_verified', verified_by = ?, verified_by_name = ?, verification_date = ?, admin_note = ?
       WHERE id = ?`
    ).run(req.admin?.id || null, req.admin?.name || 'Admin', now, adminNote, paymentId);

    db.prepare("UPDATE teams SET payment_status = 'payment_verified', updated_at = ? WHERE id = ?").run(now, payment.team_id);
    db.exec('COMMIT;');

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'VERIFY_PAYMENT',
      'payment',
      payment.transaction_id,
      `Verified UTR ${payment.transaction_id} (${adminNote})`
    );
    res.json({ success: true });
  });

  router.patch('/admin/payments/:id/reject', requireAdmin, (req: AuthenticatedRequest, res) => {
    const paymentId = Number(req.params.id);
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as any;
    if (!payment) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }
    const adminNote = sanitizeText(req.body?.adminNote || 'Transaction reference not matched in statement', 240);
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE;');
    db.prepare(
      `UPDATE payments
       SET status = 'payment_rejected', verified_by = ?, verified_by_name = ?, verification_date = ?, admin_note = ?
       WHERE id = ?`
    ).run(req.admin?.id || null, req.admin?.name || 'Admin', now, adminNote, paymentId);

    db.prepare("UPDATE teams SET payment_status = 'payment_rejected', updated_at = ? WHERE id = ?").run(now, payment.team_id);
    db.exec('COMMIT;');

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'REJECT_PAYMENT',
      'payment',
      payment.transaction_id,
      `Rejected UTR ${payment.transaction_id}: ${adminNote}`
    );
    res.json({ success: true });
  });

  // ==========================================
  // ADMIN MODULE 4: MATCH MANAGEMENT
  // ==========================================

  router.get('/admin/matches', requireAdmin, (_req, res) => {
    const rows = db.prepare('SELECT * FROM matches ORDER BY match_date ASC, match_time ASC, id DESC').all() as any[];
    res.json({
      matches: rows.map((m) => ({
        id: m.id,
        game: m.game,
        matchNumber: m.match_number,
        groupId: m.group_id,
        participatingTeams: JSON.parse(m.participating_teams_json || '[]'),
        matchDate: m.match_date,
        matchTime: m.match_time,
        instructions: m.instructions,
        status: m.status,
        isPublished: Boolean(m.is_published),
        createdAt: m.created_at,
      })),
    });
  });

  router.post('/admin/matches', requireAdmin, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      game: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/),
      matchNumber: z.number().int().min(1).max(999),
      groupId: z.string().trim().min(1).max(40),
      participatingTeams: z.array(z.string().trim().max(20)).optional().default([]),
      matchDate: z.string().trim().min(4).max(30),
      matchTime: z.string().trim().min(2).max(20),
      instructions: z.string().trim().max(500).optional().default(''),
      status: z.enum(['upcoming', 'live', 'completed', 'postponed']).optional().default('upcoming'),
      isPublished: z.boolean().optional().default(true),
    });

    const parsed = schema.safeParse({
      ...req.body,
      matchNumber: Number(req.body?.matchNumber),
    });
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid match details' });
    }

    const d = parsed.data;
    const gameRow = getGameRow(d.game);
    if (!gameRow) {
      return res.status(400).json({ error: 'Selected game does not exist.' });
    }
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO matches (game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status, is_published, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.game,
        d.matchNumber,
        sanitizeText(d.groupId, 40),
        JSON.stringify(d.participatingTeams),
        sanitizeText(d.matchDate, 30),
        sanitizeText(d.matchTime, 20),
        sanitizeText(d.instructions, 500),
        d.status,
        d.isPublished ? 1 : 0,
        now
      );

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'CREATE_MATCH',
      'match',
      String(info.lastInsertRowid),
      `Created ${d.game} Match #${d.matchNumber} (${d.groupId})`
    );
    res.status(201).json({ success: true, id: Number(info.lastInsertRowid) });
  });

  router.patch('/admin/matches/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM matches WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const status =
      req.body?.status && ['upcoming', 'live', 'completed', 'postponed'].includes(req.body.status)
        ? req.body.status
        : existing.status;
    const groupId = req.body?.groupId !== undefined ? sanitizeText(req.body.groupId, 40) : existing.group_id;
    const matchDate = req.body?.matchDate !== undefined ? sanitizeText(req.body.matchDate, 30) : existing.match_date;
    const matchTime = req.body?.matchTime !== undefined ? sanitizeText(req.body.matchTime, 20) : existing.match_time;
    const instructions = req.body?.instructions !== undefined ? sanitizeText(req.body.instructions, 500) : existing.instructions;
    const isPublished = req.body?.isPublished !== undefined ? (req.body.isPublished ? 1 : 0) : existing.is_published;
    const participatingTeamsJson = Array.isArray(req.body?.participatingTeams)
      ? JSON.stringify(req.body.participatingTeams)
      : existing.participating_teams_json;

    db.prepare(
      `UPDATE matches
       SET group_id = ?, match_date = ?, match_time = ?, instructions = ?, status = ?, is_published = ?, participating_teams_json = ?
       WHERE id = ?`
    ).run(groupId, matchDate, matchTime, instructions, status, isPublished, participatingTeamsJson, id);

    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_MATCH', 'match', String(id), `Updated match #${existing.match_number} -> ${status}`);
    res.json({ success: true });
  });

  router.delete('/admin/matches/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, match_number, game FROM matches WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    db.prepare('DELETE FROM matches WHERE id = ?').run(id);
    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'DELETE_MATCH', 'match', String(id), `Deleted ${existing.game} Match #${existing.match_number}`);
    res.json({ success: true });
  });

  // ==========================================
  // ADMIN MODULE 5: SCORING MANAGEMENT
  // ==========================================

  router.get('/admin/results', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, t.registration_id, t.team_name, m.match_number, m.group_id
         FROM results r
         JOIN teams t ON t.id = r.team_id
         JOIN matches m ON m.id = r.match_id
         ORDER BY r.updated_at DESC, r.id DESC`
      )
      .all() as any[];

    res.json({
      results: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        matchNumber: r.match_number,
        groupId: r.group_id,
        game: r.game,
        teamId: r.team_id,
        registrationId: r.registration_id,
        teamName: r.team_name,
        placement: r.placement,
        kills: r.kills,
        placementPoints: r.placement_points,
        killPoints: r.kill_points,
        totalPoints: r.total_points,
        verifiedByName: r.verified_by_name,
        updatedAt: r.updated_at,
      })),
    });
  });

  router.post('/admin/results', requireAdmin, (req: AuthenticatedRequest, res) => {
    const matchId = Number(req.body?.matchId);
    const teamId = Number(req.body?.teamId);
    const placement = Number(req.body?.placement);
    const kills = Number(req.body?.kills);

    if (!Number.isInteger(matchId) || !Number.isInteger(teamId) || !Number.isInteger(placement) || placement < 1 || !Number.isInteger(kills) || kills < 0) {
      return res.status(400).json({ error: 'Provide valid match, team, placement (>=1), and kills (>=0).' });
    }

    const match = db.prepare('SELECT id, game, match_number FROM matches WHERE id = ?').get(matchId) as any;
    const team = db.prepare('SELECT id, game, registration_id, team_name, registration_status FROM teams WHERE id = ?').get(teamId) as any;

    if (!match || !team) {
      return res.status(404).json({ error: 'Selected match or team does not exist.' });
    }
    if (match.game !== team.game) {
      return res.status(400).json({ error: 'Team game and match game must match.' });
    }
    if (team.registration_status !== 'approved') {
      return res.status(400).json({ error: 'Only approved teams can receive official match scores.' });
    }

    const rule = (db.prepare('SELECT kill_point_value, placement_points_json FROM scoring_rules WHERE game = ?').get(match.game) as
      | { kill_point_value: number; placement_points_json: string }
      | undefined) || {
      kill_point_value: 1,
      placement_points_json: JSON.stringify({ '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1 }),
    };
    let placementTable: Record<string, number> = {};
    try {
      placementTable = JSON.parse(rule.placement_points_json || '{}');
    } catch {
      placementTable = {};
    }
    const placementPoints =
      req.body?.placementPoints !== undefined && req.body?.placementPoints !== ''
        ? Math.max(0, Math.round(Number(req.body.placementPoints)))
        : placementTable[String(placement)] ?? 0;
    const killPoints =
      req.body?.killPoints !== undefined && req.body?.killPoints !== ''
        ? Math.max(0, Math.round(Number(req.body.killPoints)))
        : kills * rule.kill_point_value;
    const totalPoints = placementPoints + killPoints;
    const now = new Date().toISOString();

    const existing = db.prepare('SELECT id FROM results WHERE match_id = ? AND team_id = ?').get(matchId, teamId) as { id: number } | undefined;
    if (existing) {
      db.prepare(
        `UPDATE results
         SET placement = ?, kills = ?, placement_points = ?, kill_points = ?, total_points = ?, verified_by = ?, verified_by_name = ?, updated_at = ?
         WHERE id = ?`
      ).run(placement, kills, placementPoints, killPoints, totalPoints, req.admin?.id || null, req.admin?.name || 'Admin', now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO results (match_id, game, team_id, placement, kills, placement_points, kill_points, total_points, verified_by, verified_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        matchId,
        match.game,
        teamId,
        placement,
        kills,
        placementPoints,
        killPoints,
        totalPoints,
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        now,
        now
      );
    }

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'RECORD_SCORE',
      'result',
      `${team.registration_id}-M${match.match_number}`,
      `${team.team_name}: Rank #${placement}, ${kills} kills => ${totalPoints} pts`
    );

    res.json({ success: true, placementPoints, killPoints, totalPoints });
  });

  router.patch('/admin/results/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM results WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Result entry not found.' });
    }
    const placement = req.body?.placement !== undefined ? Math.max(1, Math.round(Number(req.body.placement))) : existing.placement;
    const kills = req.body?.kills !== undefined ? Math.max(0, Math.round(Number(req.body.kills))) : existing.kills;
    const rule = (db.prepare('SELECT kill_point_value, placement_points_json FROM scoring_rules WHERE game = ?').get(existing.game) as
      | { kill_point_value: number; placement_points_json: string }
      | undefined) || {
      kill_point_value: 1,
      placement_points_json: '{}',
    };
    let placementTable: Record<string, number> = {};
    try {
      placementTable = JSON.parse(rule.placement_points_json || '{}');
    } catch {
      placementTable = {};
    }
    const placementPoints =
      req.body?.placementPoints !== undefined
        ? Math.max(0, Math.round(Number(req.body.placementPoints)))
        : placementTable[String(placement)] ?? 0;
    const killPoints =
      req.body?.killPoints !== undefined ? Math.max(0, Math.round(Number(req.body.killPoints))) : kills * rule.kill_point_value;
    const totalPoints = placementPoints + killPoints;
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE results
       SET placement = ?, kills = ?, placement_points = ?, kill_points = ?, total_points = ?, verified_by = ?, verified_by_name = ?, updated_at = ?
       WHERE id = ?`
    ).run(placement, kills, placementPoints, killPoints, totalPoints, req.admin?.id || null, req.admin?.name || 'Admin', now, id);

    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_SCORE', 'result', String(id), `Updated score -> ${totalPoints} pts`);
    res.json({ success: true, placementPoints, killPoints, totalPoints });
  });

  // ==========================================
  // ADMIN MODULE 6: PRIZE & PAYOUT MANAGEMENT
  // ==========================================

  router.get('/admin/payouts', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, t.registration_id, t.team_name
         FROM payouts p
         LEFT JOIN teams t ON t.id = p.team_id
         ORDER BY p.game ASC, p.position ASC`
      )
      .all() as any[];
    res.json({
      payouts: rows.map((r) => ({
        id: r.id,
        game: r.game,
        position: r.position,
        teamId: r.team_id,
        registrationId: r.registration_id,
        teamName: r.team_name,
        prizeAmount: r.prize_amount,
        paymentReference: r.payment_reference,
        paymentDate: r.payment_date,
        status: r.status,
        verifiedByName: r.verified_by_name,
        updatedAt: r.updated_at,
      })),
    });
  });

  router.patch('/admin/payouts/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM payouts WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Payout slot not found.' });
    }

    const teamId = req.body?.teamId ? Number(req.body.teamId) : null;
    const prizeAmount = Math.max(0, Math.round(Number(req.body?.prizeAmount ?? existing.prize_amount)));
    const paymentReference = sanitizeText(req.body?.paymentReference || '', 80);
    const paymentDate = sanitizeText(req.body?.paymentDate || '', 30);
    const status = req.body?.status === 'confirmed_paid' ? 'confirmed_paid' : 'pending';

    if (status === 'confirmed_paid' && (!teamId || !paymentReference || !paymentDate)) {
      return res.status(400).json({
        error: 'Cannot mark a prize as paid without a winning team, payment reference, and payment date.',
      });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE payouts
       SET team_id = ?, prize_amount = ?, payment_reference = ?, payment_date = ?, status = ?, verified_by = ?, verified_by_name = ?, updated_at = ?
       WHERE id = ?`
    ).run(teamId, prizeAmount, paymentReference, paymentDate, status, req.admin?.id || null, req.admin?.name || 'Admin', now, id);

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'UPDATE_PAYOUT',
      'payout',
      `${existing.game}-${existing.position}`,
      `Amount ₹${prizeAmount}, status=${status}, ref=${paymentReference || 'none'}`
    );
    res.json({ success: true });
  });

  // ==========================================
  // ADMIN MODULE 7: SETTINGS, SCORING RULES, SUPPORT & AUDIT
  // ==========================================

  router.get('/admin/settings', requireAdmin, (_req, res) => {
    const s = getSettingsRow();
    const rules = db.prepare('SELECT * FROM scoring_rules').all() as any[];
    const games = getAllGames(false);
    const hasCustomQr = Boolean(s.payment_qr_filename);
    const qrImageUrl = hasCustomQr ? `/api/payment-qr?v=${encodeURIComponent(s.updated_at)}` : '';
    res.json({
      settings: {
        tournamentName: s.tournament_name,
        entryFee: s.entry_fee,
        registrationStatus: s.registration_status,
        registrationStart: s.registration_start,
        registrationEnd: s.registration_end,
        tournamentDate: s.tournament_date,
        venue: s.venue,
        maxTeamsPerGame: s.max_teams_per_game,
        ffFirstPrize: s.ff_first_prize,
        ffRunnerPrize: s.ff_runner_prize,
        ffPrizeConfirmed: Boolean(s.ff_prize_confirmed),
        bgmiFirstPrize: s.bgmi_first_prize,
        bgmiRunnerPrize: s.bgmi_runner_prize,
        bgmiPrizeConfirmed: Boolean(s.bgmi_prize_confirmed),
        paymentUpiId: s.payment_upi_id,
        paymentAccountName: s.payment_account_name,
        paymentInstructions: s.payment_instructions,
        paymentDeadline: s.payment_deadline,
        hasCustomQr,
        qrImageUrl,
        screenshotUploadEnabled: Boolean(s.screenshot_upload_enabled),
        allowCrossGamePlayer: Boolean(s.allow_cross_game_player),
        schedulesPublished: Boolean(s.schedules_published),
        announcementText: s.announcement_text,
        contactEmail: s.contact_email,
        contactPhone: s.contact_phone,
        organizerInfo: s.organizer_info,
      },
      games,
      scoringRules: rules.map((r) => ({
        game: r.game,
        killPointValue: r.kill_point_value,
        placementPoints: JSON.parse(r.placement_points_json),
        tieBreakerRule: r.tie_breaker_rule,
      })),
    });
  });

  router.patch('/admin/settings', requireAdmin, (req: AuthenticatedRequest, res) => {
    const cur = getSettingsRow();
    const b = req.body || {};
    const now = new Date().toISOString();

    const registrationStatus = b.registrationStatus === 'open' || b.registrationStatus === 'closed' ? b.registrationStatus : cur.registration_status;

    db.prepare(
      `UPDATE settings SET
        tournament_name = ?, entry_fee = ?, registration_status = ?,
        registration_start = ?, registration_end = ?, tournament_date = ?, venue = ?,
        max_teams_per_game = ?, ff_first_prize = ?, ff_runner_prize = ?, ff_prize_confirmed = ?,
        bgmi_first_prize = ?, bgmi_runner_prize = ?, bgmi_prize_confirmed = ?,
        payment_upi_id = ?, payment_account_name = ?, payment_instructions = ?, payment_deadline = ?,
        screenshot_upload_enabled = ?, allow_cross_game_player = ?, schedules_published = ?,
        announcement_text = ?, contact_email = ?, contact_phone = ?, organizer_info = ?,
        user_customized = 1, updated_at = ?
       WHERE id = 1`
    ).run(
      b.tournamentName !== undefined ? sanitizeText(b.tournamentName, 80) : cur.tournament_name,
      b.entryFee !== undefined ? Math.max(0, Math.round(Number(b.entryFee))) : cur.entry_fee,
      registrationStatus,
      b.registrationStart !== undefined ? sanitizeText(b.registrationStart, 40) : cur.registration_start,
      b.registrationEnd !== undefined ? sanitizeText(b.registrationEnd, 40) : cur.registration_end,
      b.tournamentDate !== undefined ? sanitizeText(b.tournamentDate, 60) : cur.tournament_date,
      b.venue !== undefined ? sanitizeText(b.venue, 120) : cur.venue,
      b.maxTeamsPerGame !== undefined ? Math.max(4, Math.round(Number(b.maxTeamsPerGame))) : cur.max_teams_per_game,
      b.ffFirstPrize !== undefined ? Math.max(0, Math.round(Number(b.ffFirstPrize))) : cur.ff_first_prize,
      b.ffRunnerPrize !== undefined ? Math.max(0, Math.round(Number(b.ffRunnerPrize))) : cur.ff_runner_prize,
      b.ffPrizeConfirmed !== undefined ? (b.ffPrizeConfirmed ? 1 : 0) : cur.ff_prize_confirmed,
      b.bgmiFirstPrize !== undefined ? Math.max(0, Math.round(Number(b.bgmiFirstPrize))) : cur.bgmi_first_prize,
      b.bgmiRunnerPrize !== undefined ? Math.max(0, Math.round(Number(b.bgmiRunnerPrize))) : cur.bgmi_runner_prize,
      b.bgmiPrizeConfirmed !== undefined ? (b.bgmiPrizeConfirmed ? 1 : 0) : cur.bgmi_prize_confirmed,
      b.paymentUpiId !== undefined ? sanitizeText(b.paymentUpiId, 80) : cur.payment_upi_id,
      b.paymentAccountName !== undefined ? sanitizeText(b.paymentAccountName, 80) : cur.payment_account_name,
      b.paymentInstructions !== undefined ? sanitizeText(b.paymentInstructions, 500) : cur.payment_instructions,
      b.paymentDeadline !== undefined ? sanitizeText(b.paymentDeadline, 80) : cur.payment_deadline,
      b.screenshotUploadEnabled !== undefined ? (b.screenshotUploadEnabled ? 1 : 0) : cur.screenshot_upload_enabled,
      b.allowCrossGamePlayer !== undefined ? (b.allowCrossGamePlayer ? 1 : 0) : cur.allow_cross_game_player,
      b.schedulesPublished !== undefined ? (b.schedulesPublished ? 1 : 0) : cur.schedules_published,
      b.announcementText !== undefined ? sanitizeText(b.announcementText, 300) : cur.announcement_text,
      b.contactEmail !== undefined ? sanitizeText(b.contactEmail, 120) : cur.contact_email,
      b.contactPhone !== undefined ? sanitizeText(b.contactPhone, 30) : cur.contact_phone,
      b.organizerInfo !== undefined ? sanitizeText(b.organizerInfo, 160) : cur.organizer_info,
      now
    );

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'UPDATE_SETTINGS',
      'settings',
      '1',
      `Registration=${registrationStatus}, Venue=${b.venue ?? cur.venue}, Closing=${b.registrationEnd ?? cur.registration_end}`
    );

    res.json({ success: true });
  });

  // Upload or replace custom payment QR image
  router.post('/admin/settings/payment-qr', requireAdmin, upload.single('qrImage'), (req: AuthenticatedRequest, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'Please select a PNG, JPEG, or WebP QR code image (max 2 MB).' });
    }
    const detectedMime = detectImageMimeFromMagicBytes(req.file.buffer);
    if (!detectedMime) {
      return res.status(400).json({
        error: 'Invalid QR image file. Only PNG, JPEG, or WebP images up to 2 MB are allowed.',
      });
    }

    const cur = getSettingsRow();
    const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
    const qrFilename = `payment-qr-${crypto.randomUUID()}.${ext}`;
    const destPath = path.resolve(UPLOADS_DIR, qrFilename);
    if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid storage path.' });
    }

    fs.writeFileSync(destPath, req.file.buffer);

    if (cur?.payment_qr_filename) {
      const oldResolved = path.resolve(UPLOADS_DIR, path.basename(String(cur.payment_qr_filename)));
      if (oldResolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldResolved)) {
        try {
          fs.unlinkSync(oldResolved);
        } catch {
          // ignore cleanup failure
        }
      }
    }

    const now = new Date().toISOString();
    db.prepare(
      'UPDATE settings SET payment_qr_filename = ?, payment_qr_mime = ?, user_customized = 1, updated_at = ? WHERE id = 1'
    ).run(qrFilename, detectedMime, now);

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'UPDATE_PAYMENT_QR',
      'settings',
      '1',
      `Updated payment QR image (${detectedMime})`
    );

    res.json({
      success: true,
      hasCustomQr: true,
      qrImageUrl: `/api/payment-qr?v=${encodeURIComponent(now)}`,
    });
  });

  // Revert to default demo QR
  router.delete('/admin/settings/payment-qr', requireAdmin, (req: AuthenticatedRequest, res) => {
    const cur = getSettingsRow();
    if (cur?.payment_qr_filename) {
      const oldResolved = path.resolve(UPLOADS_DIR, path.basename(String(cur.payment_qr_filename)));
      if (oldResolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldResolved)) {
        try {
          fs.unlinkSync(oldResolved);
        } catch {
          // ignore
        }
      }
    }

    const now = new Date().toISOString();
    db.prepare(
      "UPDATE settings SET payment_qr_filename = '', payment_qr_mime = '', user_customized = 1, updated_at = ? WHERE id = 1"
    ).run(now);

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'RESET_PAYMENT_QR',
      'settings',
      '1',
      'Reverted payment QR to built-in demo QR'
    );

    res.json({ success: true, hasCustomQr: false, qrImageUrl: '' });
  });

  // ==========================================
  // ADMIN MODULE 8: GAMES & CUSTOM FORMS
  // ==========================================

  router.get('/admin/games', requireAdmin, (_req, res) => {
    res.json({ games: getAllGames(false) });
  });

  router.post('/admin/games', requireAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = gameConfigSchema.safeParse({
      slug: req.body?.slug,
      name: req.body?.name,
      shortCode: req.body?.shortCode,
      subtitle: req.body?.subtitle || '',
      teamSize: Number(req.body?.teamSize ?? 4),
      entryFee: Number(req.body?.entryFee ?? 99),
      maxTeams: Number(req.body?.maxTeams ?? 48),
      uidLabel: req.body?.uidLabel || 'Game UID / ID',
      uidPattern: req.body?.uidPattern || '^[A-Za-z0-9_#-]{3,30}$',
      uidHint: req.body?.uidHint || '',
      requireRollNo: req.body?.requireRollNo !== false,
      isActive: req.body?.isActive !== false,
      customFields: Array.isArray(req.body?.customFields) ? req.body.customFields : [],
    });

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid game configuration.' });
    }

    const d = parsed.data;
    try {
      new RegExp(d.uidPattern);
    } catch {
      return res.status(400).json({ error: 'UID validation regex pattern is invalid.' });
    }

    const existingSlug = db.prepare('SELECT slug FROM games WHERE slug = ?').get(d.slug);
    if (existingSlug) {
      return res.status(409).json({ error: `A game with slug "${d.slug}" already exists.` });
    }
    const existingCode = db.prepare('SELECT slug FROM games WHERE UPPER(short_code) = ?').get(d.shortCode);
    if (existingCode) {
      return res.status(409).json({ error: `Prefix "${d.shortCode}" is already used by another game.` });
    }

    const now = new Date().toISOString();
    const maxSortRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as maxOrder FROM games').get() as { maxOrder: number };
    const nextOrder = Number(maxSortRow?.maxOrder || 0) + 1;

    try {
      db.exec('BEGIN IMMEDIATE;');
      db.prepare(
        `INSERT INTO games (
          slug, name, short_code, subtitle, team_size, entry_fee, max_teams,
          uid_label, uid_pattern, uid_hint, require_roll_no, custom_fields_json,
          is_active, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        d.slug,
        sanitizeText(d.name, 50),
        d.shortCode,
        sanitizeText(d.subtitle || '', 80),
        d.teamSize,
        d.entryFee,
        d.maxTeams,
        sanitizeText(d.uidLabel, 40),
        d.uidPattern,
        sanitizeText(d.uidHint || '', 80),
        d.requireRollNo ? 1 : 0,
        JSON.stringify(d.customFields),
        d.isActive ? 1 : 0,
        nextOrder,
        now
      );

      db.prepare(
        'INSERT OR IGNORE INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule) VALUES (?, ?, ?, ?)'
      ).run(
        d.slug,
        1,
        JSON.stringify({ '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1 }),
        'Higher total points, then total placement points, then total wins, then total kills.'
      );

      for (const pos of ['winner', 'runner_up'] as const) {
        db.prepare(
          `INSERT OR IGNORE INTO payouts (game, position, team_id, prize_amount, payment_reference, payment_date, status, verified_by_name, updated_at)
           VALUES (?, ?, NULL, 0, '', '', 'pending', '', ?)`
        ).run(d.slug, pos, now);
      }
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      console.error('Create game error:', err);
      return res.status(500).json({ error: 'Failed to create game.' });
    }

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'CREATE_GAME',
      'games',
      d.slug,
      `Added ${d.name} (${d.shortCode}), Squad=${d.teamSize}, Fee=₹${d.entryFee}, CustomFields=${d.customFields.length}`
    );

    return res.status(201).json({ success: true, game: getGameRow(d.slug) });
  });

  router.patch('/admin/games/:slug', requireAdmin, (req: AuthenticatedRequest, res) => {
    const slug = sanitizeText(req.params.slug, 30).toLowerCase();
    const existing = getGameRow(slug);
    if (!existing) {
      return res.status(404).json({ error: 'Game not found.' });
    }

    const parsed = gameConfigSchema.safeParse({
      slug,
      name: req.body?.name ?? existing.name,
      shortCode: req.body?.shortCode ?? existing.shortCode,
      subtitle: req.body?.subtitle ?? existing.subtitle,
      teamSize: Number(req.body?.teamSize ?? existing.teamSize),
      entryFee: Number(req.body?.entryFee ?? existing.entryFee),
      maxTeams: Number(req.body?.maxTeams ?? existing.maxTeams),
      uidLabel: req.body?.uidLabel ?? existing.uidLabel,
      uidPattern: req.body?.uidPattern ?? existing.uidPattern,
      uidHint: req.body?.uidHint ?? existing.uidHint,
      requireRollNo: req.body?.requireRollNo !== undefined ? Boolean(req.body.requireRollNo) : existing.requireRollNo,
      isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive,
      customFields: req.body?.customFields !== undefined ? req.body.customFields : existing.customFields,
    });

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid game configuration.' });
    }

    const d = parsed.data;
    try {
      new RegExp(d.uidPattern);
    } catch {
      return res.status(400).json({ error: 'UID validation regex pattern is invalid.' });
    }

    if (d.shortCode !== existing.shortCode) {
      const conflict = db
        .prepare('SELECT slug FROM games WHERE UPPER(short_code) = ? AND slug != ?')
        .get(d.shortCode, slug);
      if (conflict) {
        return res.status(409).json({ error: `Prefix "${d.shortCode}" is already used by another game.` });
      }
    }

    db.prepare(
      `UPDATE games SET
        name = ?, short_code = ?, subtitle = ?, team_size = ?, entry_fee = ?, max_teams = ?,
        uid_label = ?, uid_pattern = ?, uid_hint = ?, require_roll_no = ?, custom_fields_json = ?,
        is_active = ?
       WHERE slug = ?`
    ).run(
      sanitizeText(d.name, 50),
      d.shortCode,
      sanitizeText(d.subtitle || '', 80),
      d.teamSize,
      d.entryFee,
      d.maxTeams,
      sanitizeText(d.uidLabel, 40),
      d.uidPattern,
      sanitizeText(d.uidHint || '', 80),
      d.requireRollNo ? 1 : 0,
      JSON.stringify(d.customFields),
      d.isActive ? 1 : 0,
      slug
    );

    logAudit(
      req.admin?.id || null,
      req.admin?.name || 'Admin',
      'UPDATE_GAME',
      'games',
      slug,
      `Updated ${d.name}: Squad=${d.teamSize}, Fee=₹${d.entryFee}, Active=${d.isActive}, Fields=${d.customFields.length}`
    );

    return res.json({ success: true, game: getGameRow(slug) });
  });

  router.delete('/admin/games/:slug', requireAdmin, (req: AuthenticatedRequest, res) => {
    const slug = sanitizeText(req.params.slug, 30).toLowerCase();
    const existing = getGameRow(slug);
    if (!existing) {
      return res.status(404).json({ error: 'Game not found.' });
    }

    const regCount = (db.prepare('SELECT COUNT(*) as cnt FROM teams WHERE game = ?').get(slug) as { cnt: number }).cnt;
    if (regCount > 0) {
      return res.status(409).json({
        error: `Cannot delete ${existing.name} because ${regCount} team(s) are already registered. Turn off "Active" instead to hide it from new registrations.`,
      });
    }

    db.exec('BEGIN IMMEDIATE;');
    db.prepare('DELETE FROM games WHERE slug = ?').run(slug);
    db.prepare('DELETE FROM scoring_rules WHERE game = ?').run(slug);
    db.prepare('DELETE FROM payouts WHERE game = ?').run(slug);
    db.exec('COMMIT;');

    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'DELETE_GAME', 'games', slug, `Deleted game ${existing.name}`);
    return res.json({ success: true });
  });

  router.patch('/admin/scoring-rules/:game', requireAdmin, (req: AuthenticatedRequest, res) => {
    const game = sanitizeText(req.params.game, 30).toLowerCase();
    if (!getGameRow(game)) {
      return res.status(400).json({ error: 'Invalid or unknown game parameter.' });
    }
    const killPointValue = Math.max(0, Math.round(Number(req.body?.killPointValue ?? 1)));
    const tieBreakerRule = sanitizeText(req.body?.tieBreakerRule || '', 260);
    const placementPoints = req.body?.placementPoints;
    if (!placementPoints || typeof placementPoints !== 'object') {
      return res.status(400).json({ error: 'Placement points object is required.' });
    }

    db.prepare(
      `INSERT INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(game) DO UPDATE SET
         kill_point_value = excluded.kill_point_value,
         placement_points_json = excluded.placement_points_json,
         tie_breaker_rule = excluded.tie_breaker_rule`
    ).run(game, killPointValue, JSON.stringify(placementPoints), tieBreakerRule);

    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_SCORING_RULES', 'scoring_rules', game, `Kill=${killPointValue} pt`);
    res.json({ success: true });
  });

  router.get('/admin/support', requireAdmin, (_req, res) => {
    const messages = db.prepare('SELECT * FROM support_messages ORDER BY id DESC LIMIT 100').all();
    res.json({ messages });
  });

  router.patch('/admin/support/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
    db.prepare('UPDATE support_messages SET status = ? WHERE id = ?').run(status, id);
    logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_SUPPORT', 'support', String(id), `Marked ${status}`);
    res.json({ success: true });
  });

  router.get('/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
    res.json({ logs });
  });

  return router;
}
