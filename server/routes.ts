import express, { Router } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db, DbClient, UPLOADS_DIR, getStorageInfo, logAudit } from './db';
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

const asyncHandler =
  (fn: (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => Promise<any>) =>
  (req: express.Request, res: express.Response, next: express.NextFunction) => {
    Promise.resolve(fn(req as AuthenticatedRequest, res, next)).catch(next);
  };

function csvSafeCell(value: unknown): string {
  const str = String(value ?? '').replace(/"/g, '""');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized}"`;
}

function tryWriteUploadFile(filename: string, buffer: Buffer): void {
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    const destPath = path.resolve(UPLOADS_DIR, path.basename(filename));
    if (destPath.startsWith(UPLOADS_DIR + path.sep)) {
      fs.writeFileSync(destPath, buffer);
    }
  } catch {
    // Database holds the authoritative copy; ignore ephemeral disk write failures
  }
}

function tryDeleteUploadFile(filename: string): void {
  try {
    if (!filename) return;
    const destPath = path.resolve(UPLOADS_DIR, path.basename(filename));
    if (destPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(destPath)) {
      fs.unlinkSync(destPath);
    }
  } catch {
    // ignore cleanup failures
  }
}

async function getSettingsRow(executor: DbClient = db): Promise<any> {
  return executor.get(
    `SELECT id, tournament_name, entry_fee, registration_status,
            registration_start, registration_end, tournament_date, venue,
            max_teams_per_game, ff_first_prize, ff_runner_prize, ff_prize_confirmed,
            bgmi_first_prize, bgmi_runner_prize, bgmi_prize_confirmed,
            payment_upi_id, payment_account_name, payment_instructions, payment_deadline,
            payment_qr_filename, payment_qr_mime,
            (payment_qr_data IS NOT NULL) AS has_qr_data,
            screenshot_upload_enabled, allow_cross_game_player, schedules_published,
            announcement_text, contact_email, contact_phone, organizer_info,
            user_customized, updated_at
     FROM settings WHERE id = 1`
  );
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
    requireRollNo: Boolean(Number(row.require_roll_no)),
    customFields,
    isActive: Boolean(Number(row.is_active)),
    sortOrder: Number(row.sort_order) || 10,
  };
}

async function getAllGames(activeOnly = false, executor: DbClient = db) {
  const sql = activeOnly
    ? 'SELECT * FROM games WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'
    : 'SELECT * FROM games ORDER BY sort_order ASC, created_at ASC';
  const rows = await executor.all<any>(sql);
  return rows.map(parseGameRow);
}

async function getGameRow(slug: string, executor: DbClient = db) {
  const clean = sanitizeText(slug, 30).toLowerCase();
  if (!clean) return null;
  const row = await executor.get<any>('SELECT * FROM games WHERE slug = ?', clean);
  return row ? parseGameRow(row) : null;
}

async function computeLeaderboard(game: string) {
  const teams = await db.all<{
    id: number;
    registration_id: string;
    team_name: string;
    college: string;
    group_id: string;
    registration_status: string;
  }>(
    `SELECT id, registration_id, team_name, college, group_id, registration_status
     FROM teams
     WHERE game = ? AND registration_status = 'approved'`,
    game
  );

  const results = await db.all<{
    team_id: number;
    placement: number;
    kills: number;
    placement_points: number;
    kill_points: number;
    total_points: number;
  }>(
    `SELECT team_id, placement, kills, placement_points, kill_points, total_points
     FROM results
     WHERE game = ?`,
    game
  );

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
    const teamId = Number(r.team_id);
    const placement = Number(r.placement);
    const prev = aggMap.get(teamId) || {
      matchesPlayed: 0,
      placementPoints: 0,
      killPoints: 0,
      totalPoints: 0,
      kills: 0,
      wins: 0,
      bestPlacement: 999,
    };
    prev.matchesPlayed += 1;
    prev.placementPoints += Number(r.placement_points);
    prev.killPoints += Number(r.kill_points);
    prev.totalPoints += Number(r.total_points);
    prev.kills += Number(r.kills);
    if (placement === 1) prev.wins += 1;
    if (placement < prev.bestPlacement) prev.bestPlacement = placement;
    aggMap.set(teamId, prev);
  }

  const rows = teams.map((t) => {
    const stats = aggMap.get(Number(t.id)) || {
      matchesPlayed: 0,
      placementPoints: 0,
      killPoints: 0,
      totalPoints: 0,
      kills: 0,
      wins: 0,
      bestPlacement: 999,
    };
    return {
      teamId: Number(t.id),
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

  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      try {
        const check = await db.get<{ ok: number }>('SELECT 1 AS ok');
        if (!check || Number(check.ok) !== 1) {
          return res.status(503).json({
            status: 'error',
            service: 'mce-esport-api',
            database: 'unavailable',
          });
        }
        const storage = getStorageInfo();
        return res.json({
          status: 'ok',
          service: 'mce-esport-api',
          database: 'connected',
          storageMode: storage.mode,
          persistent: storage.persistentDatabase,
          timestamp: new Date().toISOString(),
        });
      } catch {
        return res.status(503).json({
          status: 'error',
          service: 'mce-esport-api',
          database: 'unavailable',
        });
      }
    })
  );

  // ==========================================
  // PUBLIC SETTINGS, QR IMAGE & RULES
  // ==========================================

  router.get(
    '/payment-qr',
    asyncHandler(async (_req, res) => {
      const s = await db.get<{
        payment_qr_filename: string;
        payment_qr_mime: string;
        payment_qr_data: Uint8Array | Buffer | null;
      }>('SELECT payment_qr_filename, payment_qr_mime, payment_qr_data FROM settings WHERE id = 1');

      if (s?.payment_qr_data && s.payment_qr_data.length > 0) {
        res.setHeader('Content-Type', s.payment_qr_mime || 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
        return res.send(Buffer.from(s.payment_qr_data));
      }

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
      return res.sendFile(resolved);
    })
  );

  router.get(
    '/settings/public',
    asyncHandler(async (_req, res) => {
      const s = await getSettingsRow();
      const games = await getAllGames(true);
      const countsRows = await db.all<{
        game: string;
        total: number | string;
        approved: number | string;
        verified: number | string;
      }>(
        `SELECT game, COUNT(*) as total,
         SUM(CASE WHEN registration_status = 'approved' THEN 1 ELSE 0 END) as approved,
         SUM(CASE WHEN payment_status = 'payment_verified' THEN 1 ELSE 0 END) as verified
         FROM teams WHERE registration_status != 'rejected' GROUP BY game`
      );

      const counts: Record<string, { registered: number; approved: number; verified: number }> = {};
      const prizes: Record<string, any> = {};

      for (const g of games) {
        const rawRow = countsRows.find((c) => c.game === g.slug);
        const total = Number(rawRow?.total || 0);
        const approved = Number(rawRow?.approved || 0);
        const verified = Number(rawRow?.verified || 0);
        const fee = g.entryFee > 0 ? g.entryFee : Number(s.entry_fee);
        const collected = verified * fee;

        let firstPlace = Math.round(collected * 0.4);
        let runnerUp = Math.round(collected * 0.2);
        if (g.slug === 'freefire' && Number(s.ff_first_prize) > 0) firstPlace = Number(s.ff_first_prize);
        if (g.slug === 'freefire' && Number(s.ff_runner_prize) > 0) runnerUp = Number(s.ff_runner_prize);
        if (g.slug === 'bgmi' && Number(s.bgmi_first_prize) > 0) firstPlace = Number(s.bgmi_first_prize);
        if (g.slug === 'bgmi' && Number(s.bgmi_runner_prize) > 0) runnerUp = Number(s.bgmi_runner_prize);

        counts[g.slug] = {
          registered: total,
          approved,
          verified,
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

      const payouts = await db.all<{
        game: string;
        position: 'winner' | 'runner_up';
        prize_amount: number;
        status: string;
        team_name: string | null;
        registration_id: string | null;
      }>(
        `SELECT p.game, p.position, p.prize_amount, p.status, t.team_name, t.registration_id
         FROM payouts p
         LEFT JOIN teams t ON t.id = p.team_id`
      );

      const hasCustomQr = Boolean(s.has_qr_data || s.payment_qr_filename);
      const qrImageUrl = hasCustomQr ? `/api/payment-qr?v=${encodeURIComponent(s.updated_at)}` : '';

      res.json({
        tournamentName: s.tournament_name,
        entryFee: Number(s.entry_fee),
        registrationStatus: s.registration_status,
        registrationStart: s.registration_start,
        registrationEnd: s.registration_end,
        tournamentDate: s.tournament_date,
        venue: s.venue,
        maxTeamsPerGame: Number(s.max_teams_per_game),
        games,
        counts,
        prizes,
        winners: payouts.map((p) => ({
          game: p.game,
          position: p.position,
          prizeAmount: Number(p.prize_amount),
          status: p.status,
          teamName: p.team_name,
          registrationId: p.registration_id,
        })),
        paymentInfo: {
          upiId: s.payment_upi_id,
          accountName: s.payment_account_name,
          instructions: s.payment_instructions,
          deadline: s.payment_deadline,
          screenshotUploadEnabled: Boolean(Number(s.screenshot_upload_enabled)),
          hasCustomQr,
          qrImageUrl,
        },
        allowCrossGamePlayer: Boolean(Number(s.allow_cross_game_player)),
        schedulesPublished: Boolean(Number(s.schedules_published)),
        announcementText: s.announcement_text,
        contactEmail: s.contact_email,
        contactPhone: s.contact_phone,
        organizerInfo: s.organizer_info,
      });
    })
  );

  router.get(
    '/rules/public',
    asyncHandler(async (_req, res) => {
      const rules = await db.all<{
        game: string;
        kill_point_value: number;
        placement_points_json: string;
        tie_breaker_rule: string;
      }>('SELECT * FROM scoring_rules');

      const result: Record<string, any> = {};
      for (const r of rules) {
        result[r.game] = {
          killPointValue: Number(r.kill_point_value),
          placementPoints: JSON.parse(r.placement_points_json),
          tieBreakerRule: r.tie_breaker_rule,
        };
      }
      res.json({ scoringRules: result });
    })
  );

  // ==========================================
  // PUBLIC REGISTRATION & STATUS LOOKUP
  // ==========================================

  router.post(
    '/registrations',
    publicWriteLimiter,
    upload.single('screenshot'),
    asyncHandler(async (req, res) => {
      const settings = await getSettingsRow();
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
      const gameRow = await getGameRow(data.game);
      if (!gameRow || !gameRow.isActive) {
        return res.status(400).json({
          error: 'The selected game is not currently active for tournament registration.',
        });
      }

      const game = gameRow.slug;
      const teamFee = gameRow.entryFee >= 0 ? gameRow.entryFee : Number(settings.entry_fee);
      const maxTeams = gameRow.maxTeams || Number(settings.max_teams_per_game);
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
      let screenshotBuffer: Buffer | null = null;
      if (req.file) {
        if (!Number(settings.screenshot_upload_enabled)) {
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
        screenshotBuffer = req.file.buffer;
        tryWriteUploadFile(screenshotFilename, screenshotBuffer);
      }

      const prefix = gameRow.shortCode;
      const now = new Date().toISOString();
      const initialPaymentStatus = inlineTransactionId ? 'under_verification' : 'awaiting_payment';

      try {
        const txOutcome = await db.transaction(async (tx) => {
          if (tx.isPostgres) {
            await tx.exec('SELECT pg_advisory_xact_lock(72491);');
          }

          // Check capacity inside transaction
          const countRow = await tx.get<{ cnt: number | string }>(
            "SELECT COUNT(*) as cnt FROM teams WHERE game = ? AND registration_status != 'rejected'",
            game
          );

          if (Number(countRow?.cnt || 0) >= maxTeams) {
            return {
              errorStatus: 409 as const,
              errorMessage: `Maximum team capacity (${maxTeams}) for ${gameRow.name} has been reached.`,
            };
          }

          // Check duplicate team name in this game
          const dupTeam = await tx.get(
            'SELECT id FROM teams WHERE game = ? AND LOWER(team_name) = LOWER(?)',
            game,
            teamName
          );
          if (dupTeam) {
            return {
              errorStatus: 409 as const,
              errorMessage: `A team named "${teamName}" is already registered for ${gameRow.name}.`,
            };
          }

          if (inlineTransactionId) {
            const dupTx = await tx.get(
              'SELECT id FROM payments WHERE UPPER(transaction_id) = ?',
              inlineTransactionId
            );
            if (dupTx) {
              return {
                errorStatus: 409 as const,
                errorMessage:
                  'This Transaction ID / UTR has already been submitted. Each team must submit a unique payment transaction.',
              };
            }
          }

          // Check duplicate player UIDs within the same game (and cross-game if disabled)
          for (const p of cleanPlayers) {
            const dupUid = await tx.get<{ registration_id: string }>(
              'SELECT t.registration_id FROM players pl JOIN teams t ON t.id = pl.team_id WHERE pl.game = ? AND pl.game_uid = ?',
              game,
              p.gameUid
            );

            if (dupUid) {
              return {
                errorStatus: 409 as const,
                errorMessage: `Player ID ${p.gameUid} (${p.inGameName}) is already registered in ${gameRow.name} (${dupUid.registration_id}).`,
              };
            }

            if (!Number(settings.allow_cross_game_player)) {
              const crossDup = await tx.get<{ registration_id: string }>(
                'SELECT t.registration_id FROM players pl JOIN teams t ON t.id = pl.team_id WHERE pl.game != ? AND pl.game_uid = ?',
                game,
                p.gameUid
              );
              if (crossDup) {
                return {
                  errorStatus: 409 as const,
                  errorMessage: `Cross-game participation is currently disabled by tournament rules (UID ${p.gameUid} found in ${crossDup.registration_id}).`,
                };
              }
            }
          }

          // Generate atomic sequential Registration ID: FF001, BG001, VL001, etc.
          const lastRow = await tx.get<{ registration_id: string }>(
            'SELECT registration_id FROM teams WHERE game = ? ORDER BY id DESC LIMIT 1',
            game
          );

          let nextNum = 1;
          if (lastRow?.registration_id) {
            const numMatch = lastRow.registration_id.match(/(\d+)$/);
            const parsedNum = numMatch ? parseInt(numMatch[1], 10) : NaN;
            if (!Number.isNaN(parsedNum)) {
              nextNum = parsedNum + 1;
            }
          }
          const registrationId = `${prefix}${String(nextNum).padStart(3, '0')}`;

          const teamId = await tx.insertReturningId(
            `INSERT INTO teams (
              registration_id, game, team_name, captain_name, captain_email, captain_phone,
              college, department, semester, custom_responses_json, payment_status, registration_status,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?)`,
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

          for (const p of cleanPlayers) {
            await tx.run(
              `INSERT INTO players (team_id, slot, game, full_name, in_game_name, game_uid, roll_no, phone)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              teamId,
              p.slot,
              game,
              p.fullName,
              p.inGameName,
              p.gameUid,
              p.rollNo,
              p.phone
            );
          }

          if (inlineTransactionId) {
            await tx.run(
              `INSERT INTO payments (
                team_id, amount, transaction_id, payment_date,
                screenshot_filename, screenshot_mime, screenshot_data, status, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'under_verification', ?)`,
              teamId,
              teamFee,
              inlineTransactionId,
              inlinePaymentDate,
              screenshotFilename,
              screenshotMime,
              screenshotBuffer,
              now
            );
          }

          return { teamId, registrationId };
        });

        if ('errorStatus' in txOutcome) {
          tryDeleteUploadFile(screenshotFilename);
          return res.status(txOutcome.errorStatus).json({ error: txOutcome.errorMessage });
        }

        const { teamId, registrationId } = txOutcome;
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
          await db.run(
            'UPDATE teams SET leader_email_status = ?, admin_email_status = ?, email_error = ? WHERE id = ?',
            leaderStatus,
            adminStatus,
            emailErrors.join(' | ').slice(0, 300),
            teamId
          );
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
        tryDeleteUploadFile(screenshotFilename);
        if (err?.code === '23505' || String(err?.code || '').startsWith('SQLITE_CONSTRAINT')) {
          return res.status(409).json({
            error: 'Duplicate team name, player UID, or transaction reference detected. Please review your details.',
          });
        }
        console.error('Registration error:', err);
        return res.status(500).json({ error: 'Unable to complete registration. Please verify details and try again.' });
      }
    })
  );

  // Public status check — requires BOTH Registration ID and Captain Phone for privacy
  async function handleStatusLookup(regIdInput: string, phoneInput: string, res: express.Response) {
    const registrationId = sanitizeText(regIdInput, 20).toUpperCase();
    const captainPhone = normalizePhone(phoneInput);

    if (!/^[A-Z]{2,4}\d{3,}$/.test(registrationId) || !/^[6-9]\d{9}$/.test(captainPhone)) {
      return res.status(400).json({
        error: 'Please enter a valid Registration ID (e.g. FF001) and the 10-digit captain mobile number.',
      });
    }

    const team = await db.get<any>(
      `SELECT id, registration_id, game, team_name, captain_name, captain_phone,
              college, department, semester, custom_responses_json, payment_status, registration_status,
              group_id, match_id_label, created_at
       FROM teams WHERE registration_id = ?`,
      registrationId
    );

    if (!team || team.captain_phone !== captainPhone) {
      return res.status(404).json({
        error: 'No matching team found for that Registration ID and captain phone number.',
      });
    }

    const gameRow = await getGameRow(team.game);

    const players = await db.all<{ slot: number; in_game_name: string; game_uid: string }>(
      'SELECT slot, in_game_name, game_uid FROM players WHERE team_id = ? ORDER BY slot ASC',
      team.id
    );

    const latestPayment = await db.get<any>(
      'SELECT status, payment_date, verification_date, admin_note FROM payments WHERE team_id = ? ORDER BY id DESC LIMIT 1',
      team.id
    );

    const settings = await getSettingsRow();
    let teamMatches: any[] = [];
    if (team.registration_status === 'approved' && Number(settings.schedules_published)) {
      const allGameMatches = await db.all<any>(
        `SELECT id, game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status
         FROM matches WHERE game = ? AND is_published = 1 ORDER BY match_date ASC, match_time ASC`,
        team.game
      );

      teamMatches = allGameMatches
        .filter((m) => {
          const teamsList: string[] = JSON.parse(m.participating_teams_json || '[]');
          return (
            teamsList.includes(team.registration_id) ||
            (team.group_id && m.group_id.toLowerCase() === team.group_id.toLowerCase())
          );
        })
        .map((m) => ({
          id: Number(m.id),
          matchNumber: Number(m.match_number),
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
        slot: Number(p.slot),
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

  router.post(
    '/registrations/lookup',
    publicWriteLimiter,
    asyncHandler(async (req, res) => {
      await handleStatusLookup(req.body?.registrationId || '', req.body?.captainPhone || '', res);
    })
  );

  router.get(
    '/registrations/:registrationId',
    publicWriteLimiter,
    asyncHandler(async (req, res) => {
      const phone = String(req.headers['x-captain-phone'] || req.query.phone || '');
      await handleStatusLookup(req.params.registrationId, phone, res);
    })
  );

  // ==========================================
  // PUBLIC PAYMENT SUBMISSION
  // ==========================================

  router.post(
    '/payments/submit',
    publicWriteLimiter,
    upload.single('screenshot'),
    asyncHandler(async (req, res) => {
      const settings = await getSettingsRow();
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

      const team = await db.get<any>(
        'SELECT id, registration_id, game, team_name, payment_status, registration_status FROM teams WHERE registration_id = ?',
        registrationId
      );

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

      const dupTx = await db.get<{ id: number; team_id: number }>(
        'SELECT id, team_id FROM payments WHERE UPPER(transaction_id) = ?',
        transactionId
      );

      if (dupTx) {
        return res.status(409).json({
          error: 'This Transaction ID / UTR has already been submitted. Each team must submit a unique payment transaction.',
        });
      }

      const gameRow = await getGameRow(team.game);
      const amount = gameRow && gameRow.entryFee >= 0 ? gameRow.entryFee : Number(settings.entry_fee);

      let screenshotFilename = '';
      let screenshotMime = '';
      let screenshotBuffer: Buffer | null = null;

      if (req.file) {
        if (!Number(settings.screenshot_upload_enabled)) {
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
        screenshotBuffer = req.file.buffer;
        tryWriteUploadFile(screenshotFilename, screenshotBuffer);
      }

      const now = new Date().toISOString();
      try {
        await db.transaction(async (tx) => {
          await tx.run(
            `INSERT INTO payments (
              team_id, amount, transaction_id, payment_date,
              screenshot_filename, screenshot_mime, screenshot_data, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'under_verification', ?)`,
            team.id,
            amount,
            transactionId,
            paymentDate,
            screenshotFilename,
            screenshotMime,
            screenshotBuffer,
            now
          );

          await tx.run("UPDATE teams SET payment_status = 'under_verification', updated_at = ? WHERE id = ?", now, team.id);
        });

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
        tryDeleteUploadFile(screenshotFilename);
        console.error('Payment submission error:', err);
        return res.status(500).json({ error: 'Failed to submit payment details.' });
      }
    })
  );

  // ==========================================
  // PUBLIC MATCHES, LEADERBOARDS & SUPPORT
  // ==========================================

  router.get(
    '/matches',
    asyncHandler(async (req, res) => {
      const settings = await getSettingsRow();
      if (!Number(settings.schedules_published)) {
        return res.json({ published: false, matches: [] });
      }
      const rawGame = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
      const gameFilter = rawGame && rawGame !== 'all' ? rawGame : null;
      const rows = gameFilter
        ? await db.all<any>(
            `SELECT id, game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status
             FROM matches WHERE is_published = 1 AND game = ? ORDER BY match_date ASC, match_time ASC, match_number ASC`,
            gameFilter
          )
        : await db.all<any>(
            `SELECT id, game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status
             FROM matches WHERE is_published = 1 ORDER BY match_date ASC, match_time ASC, match_number ASC`
          );

      res.json({
        published: true,
        matches: rows.map((m) => ({
          id: Number(m.id),
          game: m.game,
          matchNumber: Number(m.match_number),
          groupId: m.group_id,
          participatingTeams: JSON.parse(m.participating_teams_json || '[]'),
          matchDate: m.match_date,
          matchTime: m.match_time,
          instructions: m.instructions,
          status: m.status,
        })),
      });
    })
  );

  router.get(
    '/leaderboard',
    asyncHandler(async (req, res) => {
      const g = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
      if (g) {
        return res.json({
          game: g,
          leaderboard: await computeLeaderboard(g),
        });
      }
      const games = await getAllGames(true);
      const out: Record<string, any> = {};
      for (const item of games) {
        out[item.slug] = await computeLeaderboard(item.slug);
      }
      return res.json(out);
    })
  );

  router.get(
    '/leaderboard/:game',
    asyncHandler(async (req, res) => {
      const game = sanitizeText(req.params.game, 30).toLowerCase();
      res.json({
        game,
        leaderboard: await computeLeaderboard(game),
      });
    })
  );

  router.post(
    '/support',
    publicWriteLimiter,
    asyncHandler(async (req, res) => {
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

      await db.run(
        `INSERT INTO support_messages (name, email, registration_id, subject, message, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?)`,
        cleanName,
        cleanEmail,
        cleanRegId,
        cleanSubject,
        cleanMessage,
        new Date().toISOString()
      );

      const settings = await getSettingsRow();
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
    })
  );

  // ==========================================
  // ADMIN AUTHENTICATION & FIRST-RUN SETUP
  // ==========================================

  router.get(
    '/admin/auth-status',
    asyncHandler(async (_req, res) => {
      const row = await db.get<{ cnt: number | string }>('SELECT COUNT(*) as cnt FROM admins WHERE is_active = 1');
      const adminCount = Number(row?.cnt || 0);
      const envPasscodeConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim());
      res.json({
        hasAdminAccount: adminCount > 0,
        envPasscodeConfigured,
      });
    })
  );

  // One-time atomic bootstrap route when no admin exists and no ADMIN_PASSCODE is configured
  router.post(
    '/admin/bootstrap',
    authLimiter,
    asyncHandler(async (req, res) => {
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
        const txResult = await db.transaction(async (tx) => {
          const row = await tx.get<{ cnt: number | string }>('SELECT COUNT(*) as cnt FROM admins');
          if (Number(row?.cnt || 0) > 0) {
            return { conflict: true as const };
          }

          const passwordHash = hashPassword(password);
          const now = new Date().toISOString();
          const adminId = await tx.insertReturningId(
            'INSERT INTO admins (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
            name,
            email,
            passwordHash,
            'super_admin',
            now
          );
          await logAudit(
            adminId,
            name,
            'ADMIN_BOOTSTRAP',
            'admin',
            String(adminId),
            `Initial organizer account created (${email})`,
            tx
          );
          return { conflict: false as const, adminId };
        });

        if (txResult.conflict) {
          return res.status(403).json({ error: 'An admin account has already been claimed. Please log in instead.' });
        }

        const token = signAdminToken({ id: txResult.adminId, name, email, role: 'super_admin' });
        return res.status(201).json({
          token,
          admin: { id: txResult.adminId, name, email, role: 'super_admin' },
        });
      } catch (err) {
        console.error('Admin bootstrap error:', err);
        return res.status(500).json({ error: 'Failed to initialize admin account.' });
      }
    })
  );

  router.post(
    '/admin/login',
    authLimiter,
    asyncHandler(async (req, res) => {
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
        await logAudit(null, 'Shivam Kumar', 'ADMIN_LOGIN', 'auth', adminEmail, 'Signed in via configured ADMIN_PASSCODE');
        return res.json({
          token,
          admin: { id: 0, name: 'Shivam Kumar (Super Admin)', email: adminEmail, role: 'super_admin' },
        });
      }

      if (!email) {
        return res.status(400).json({ error: 'Organizer email is required.' });
      }

      const admin = await db.get<{
        id: number;
        name: string;
        email: string;
        password_hash: string;
        role: string;
        is_active: number;
      }>('SELECT id, name, email, password_hash, role, is_active FROM admins WHERE LOWER(email) = ?', email);

      if (!admin || Number(admin.is_active) !== 1 || !verifyPassword(password, admin.password_hash)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const adminId = Number(admin.id);
      const token = signAdminToken({
        id: adminId,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      });
      await logAudit(adminId, admin.name, 'ADMIN_LOGIN', 'auth', String(adminId), 'Signed in to organizer dashboard');

      return res.json({
        token,
        admin: { id: adminId, name: admin.name, email: admin.email, role: admin.role },
      });
    })
  );

  router.post(
    '/admin/forgot-password',
    authLimiter,
    asyncHandler(async (req, res) => {
      const email = sanitizeText(req.body?.email || '', 120).toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Enter a valid administrator email address.' });
      }

      const admin = await db.get<{ id: number; name: string; email: string; is_active: number }>(
        'SELECT id, name, email, is_active FROM admins WHERE LOWER(email) = ?',
        email
      );

      // Generic message when email not found to avoid enumeration
      if (!admin || Number(admin.is_active) !== 1) {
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

      await db.run('UPDATE password_resets SET used = 1 WHERE admin_id = ? AND used = 0', admin.id);
      await db.run(
        'INSERT INTO password_resets (admin_id, email, token_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)',
        admin.id,
        admin.email,
        tokenHash,
        expiresAt,
        now
      );

      const delivery = await sendAdminPasswordResetEmail({
        to: admin.email,
        resetCode,
        expiresMinutes: 15,
      });

      await logAudit(
        Number(admin.id),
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
    })
  );

  router.post(
    '/admin/reset-password',
    authLimiter,
    asyncHandler(async (req, res) => {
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

      const admin = await db.get<{ id: number; name: string; email: string; is_active: number }>(
        'SELECT id, name, email, is_active FROM admins WHERE LOWER(email) = ?',
        email
      );

      if (adminPasscode && verifyEnvPasscode(adminPasscode)) {
        const passwordHash = hashPassword(newPassword);
        const now = new Date().toISOString();
        if (admin) {
          await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', passwordHash, admin.id);
          await logAudit(Number(admin.id), admin.name, 'ADMIN_PASSWORD_RESET', 'auth', admin.email, 'Password reset via ADMIN_PASSCODE');
        } else if (email === 'shivamkumarsv616@gmail.com') {
          await db.run(
            'INSERT INTO admins (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
            'Shivam Kumar',
            email,
            passwordHash,
            'super_admin',
            now
          );
          await logAudit(null, 'Shivam Kumar', 'ADMIN_PASSWORD_RESET', 'auth', email, 'Super Admin account initialized via ADMIN_PASSCODE');
        } else {
          return res.status(404).json({ error: 'Admin account not found.' });
        }
        return res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
      }

      if (!admin || Number(admin.is_active) !== 1 || !resetCode) {
        return res.status(400).json({ error: 'Valid reset verification code or ADMIN_PASSCODE is required.' });
      }

      const tokenHash = crypto.createHash('sha256').update(resetCode).digest('hex');
      const resetRow = await db.get<{ id: number; expires_at: number | string }>(
        `SELECT id, expires_at FROM password_resets
         WHERE admin_id = ? AND token_hash = ? AND used = 0
         ORDER BY id DESC LIMIT 1`,
        admin.id,
        tokenHash
      );

      if (!resetRow || Date.now() > Number(resetRow.expires_at)) {
        return res.status(400).json({ error: 'Invalid or expired reset verification code.' });
      }

      const passwordHash = hashPassword(newPassword);
      await db.transaction(async (tx) => {
        await tx.run('UPDATE admins SET password_hash = ? WHERE id = ?', passwordHash, admin.id);
        await tx.run('UPDATE password_resets SET used = 1 WHERE id = ?', resetRow.id);
      });

      await logAudit(Number(admin.id), admin.name, 'ADMIN_PASSWORD_RESET', 'auth', admin.email, 'Password reset via email verification code');
      return res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
    })
  );

  router.post(
    '/admin/change-password',
    requireAdmin,
    asyncHandler(async (req, res) => {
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

      const admin = await db.get<{ id: number; name: string; email: string; password_hash: string }>(
        'SELECT id, name, email, password_hash FROM admins WHERE id = ?',
        req.admin.id
      );

      if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }

      const passwordHash = hashPassword(newPassword);
      await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', passwordHash, admin.id);
      await logAudit(Number(admin.id), admin.name, 'ADMIN_PASSWORD_CHANGE', 'auth', admin.email, 'Changed organizer password');
      return res.json({ success: true, message: 'Admin password changed successfully.' });
    })
  );

  router.post(
    '/admin/logout',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const token = (req.headers.authorization || '').slice(7).trim();
      revokeAdminToken(token);
      if (req.admin) {
        await logAudit(req.admin.id || null, req.admin.name, 'ADMIN_LOGOUT', 'auth', String(req.admin.id), 'Logged out');
      }
      res.json({ success: true });
    })
  );

  router.get('/admin/profile', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({ admin: req.admin });
  });

  router.get('/admin/me', requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({ admin: req.admin });
  });

  // ==========================================
  // ADMIN OVERVIEW & STATS
  // ==========================================

  router.get(
    '/admin/overview',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const settings = await getSettingsRow();
      const games = await getAllGames(false);
      const totalTeamsRow = await db.get<{ cnt: number | string }>('SELECT COUNT(*) as cnt FROM teams');
      const totalTeams = Number(totalTeamsRow?.cnt || 0);
      const gameCountsRows = await db.all<{ game: string; cnt: number | string }>(
        'SELECT game, COUNT(*) as cnt FROM teams GROUP BY game'
      );
      const countsByGame: Record<string, number> = {};
      for (const g of games) {
        const match = gameCountsRows.find((r) => r.game === g.slug);
        countsByGame[g.slug] = Number(match?.cnt || 0);
      }

      const ffTeams = countsByGame.freefire || 0;
      const bgmiTeams = countsByGame.bgmi || 0;
      const pendingPayments = Number(
        (
          await db.get<{ cnt: number | string }>(
            "SELECT COUNT(*) as cnt FROM teams WHERE payment_status IN ('awaiting_payment', 'payment_submitted', 'under_verification')"
          )
        )?.cnt || 0
      );
      const verifiedPayments = Number(
        (await db.get<{ cnt: number | string }>("SELECT COUNT(*) as cnt FROM teams WHERE payment_status = 'payment_verified'"))?.cnt || 0
      );
      const approvedTeams = Number(
        (await db.get<{ cnt: number | string }>("SELECT COUNT(*) as cnt FROM teams WHERE registration_status = 'approved'"))?.cnt || 0
      );
      const rejectedRegistrations = Number(
        (
          await db.get<{ cnt: number | string }>(
            "SELECT COUNT(*) as cnt FROM teams WHERE registration_status IN ('rejected', 'disqualified')"
          )
        )?.cnt || 0
      );

      const totalCollectedRow = await db.get<{ total: number | string }>(
        `SELECT COALESCE(SUM(COALESCE(g.entry_fee, CAST(? AS INTEGER))), 0) as total
         FROM teams t
         LEFT JOIN games g ON g.slug = t.game
         WHERE t.payment_status = 'payment_verified'`,
        Number(settings.entry_fee)
      );
      const totalCollectedAmount = Number(totalCollectedRow?.total || 0);
      const prizePoolAllocation =
        Number(settings.ff_first_prize) +
        Number(settings.ff_runner_prize) +
        Number(settings.bgmi_first_prize) +
        Number(settings.bgmi_runner_prize);

      const recentAuditLogs = await db.all(
        'SELECT id, admin_name, action, target_type, target_id, details, created_at FROM audit_logs ORDER BY id DESC LIMIT 20'
      );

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
    })
  );

  // ==========================================
  // ADMIN MODULE 1 & 3: REGISTRATIONS & TEAMS
  // ==========================================

  router.get(
    '/admin/registrations',
    requireAdmin,
    asyncHandler(async (req, res) => {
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
        sql +=
          ' AND (LOWER(registration_id) LIKE ? OR LOWER(team_name) LIKE ? OR LOWER(captain_name) LIKE ? OR LOWER(college) LIKE ?)';
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      sql += ' ORDER BY id DESC';

      const teams = await db.all<any>(sql, ...params);

      const enriched = await Promise.all(
        teams.map(async (t) => {
          const players = await db.all<any>(
            'SELECT slot, full_name, roll_no, in_game_name, game_uid, phone FROM players WHERE team_id = ? ORDER BY slot ASC',
            t.id
          );
          const latestPayment = await db.get<any>(
            `SELECT id, amount, transaction_id, payment_date, screenshot_filename,
                    (screenshot_data IS NOT NULL) AS has_screenshot_data,
                    status, verified_by_name, verification_date, admin_note
             FROM payments WHERE team_id = ? ORDER BY id DESC LIMIT 1`,
            t.id
          );
          let customResponses: Record<string, string> = {};
          try {
            customResponses = JSON.parse(t.custom_responses_json || '{}');
          } catch {
            customResponses = {};
          }
          return {
            id: Number(t.id),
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
              slot: Number(p.slot),
              fullName: p.full_name,
              rollNo: p.roll_no || '',
              inGameName: p.in_game_name,
              gameUid: p.game_uid,
              phone: p.phone,
            })),
            latestPayment: latestPayment
              ? {
                  id: Number(latestPayment.id),
                  amount: Number(latestPayment.amount),
                  transactionId: latestPayment.transaction_id,
                  paymentDate: latestPayment.payment_date,
                  hasScreenshot: Boolean(latestPayment.has_screenshot_data || latestPayment.screenshot_filename),
                  status: latestPayment.status,
                  verifiedByName: latestPayment.verified_by_name,
                  verificationDate: latestPayment.verification_date,
                  adminNote: latestPayment.admin_note,
                }
              : null,
          };
        })
      );

      res.json({ teams: enriched });
    })
  );

  router.get(
    '/admin/registrations/export',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const rawGame = typeof req.query.game === 'string' ? sanitizeText(req.query.game, 30).toLowerCase() : '';
      const game = rawGame && rawGame !== 'all' ? rawGame : null;
      const teams = game
        ? await db.all<any>('SELECT * FROM teams WHERE game = ? ORDER BY id ASC', game)
        : await db.all<any>('SELECT * FROM teams ORDER BY id ASC');

      const playersByTeam = new Map<number, any[]>();
      let maxPlayers = 4;
      for (const t of teams) {
        const pls = await db.all<any>(
          'SELECT slot, full_name, roll_no, in_game_name, game_uid FROM players WHERE team_id = ? ORDER BY slot ASC',
          t.id
        );
        playersByTeam.set(Number(t.id), pls);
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
        const players = playersByTeam.get(Number(t.id)) || [];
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

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'EXPORT_CSV',
        'teams',
        game || 'all',
        `Exported ${teams.length} team rows`
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="cec-registrations-${game || 'all'}.csv"`);
      res.send(lines.join('\n'));
    })
  );

  router.patch(
    '/admin/registrations/:id/approve',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const teamId = Number(req.params.id);
      const team = await db.get<any>('SELECT * FROM teams WHERE id = ?', teamId);
      if (!team) {
        return res.status(404).json({ error: 'Team not found.' });
      }
      if (team.payment_status !== 'payment_verified') {
        return res.status(400).json({
          error: 'Payment must be verified before approving this team.',
        });
      }
      const now = new Date().toISOString();
      await db.run("UPDATE teams SET registration_status = 'approved', updated_at = ? WHERE id = ?", now, teamId);
      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'APPROVE_TEAM',
        'team',
        team.registration_id,
        `Approved ${team.team_name} (${team.game})`
      );
      if (team.captain_email) {
        const gameRow = await getGameRow(team.game);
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
    })
  );

  router.patch(
    '/admin/registrations/:id/reject',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const teamId = Number(req.params.id);
      const team = await db.get<any>('SELECT * FROM teams WHERE id = ?', teamId);
      if (!team) {
        return res.status(404).json({ error: 'Team not found.' });
      }
      const reason = sanitizeText(req.body?.reason || 'Rejected by tournament administrator', 200);
      const now = new Date().toISOString();
      await db.run("UPDATE teams SET registration_status = 'rejected', updated_at = ? WHERE id = ?", now, teamId);
      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'REJECT_TEAM', 'team', team.registration_id, reason);
      res.json({ success: true });
    })
  );

  router.patch(
    '/admin/registrations/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const teamId = Number(req.params.id);
      const team = await db.get<any>('SELECT * FROM teams WHERE id = ?', teamId);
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
      await db.run(
        `UPDATE teams
         SET team_name = ?, college = ?, department = ?, semester = ?, group_id = ?, match_id_label = ?, registration_status = ?, updated_at = ?
         WHERE id = ?`,
        teamName,
        college,
        department,
        semester,
        groupId,
        matchIdLabel,
        registrationStatus,
        now,
        teamId
      );

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'UPDATE_TEAM',
        'team',
        team.registration_id,
        `Updated group="${groupId}", matchId="${matchIdLabel}", status="${registrationStatus}"`
      );
      res.json({ success: true });
    })
  );

  // ==========================================
  // ADMIN MODULE 2: PAYMENT VERIFICATION
  // ==========================================

  router.get(
    '/admin/payments',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await db.all<any>(
        `SELECT p.id, p.team_id, p.amount, p.transaction_id, p.payment_date,
                p.screenshot_filename, (p.screenshot_data IS NOT NULL) AS has_screenshot_data,
                p.status, p.verified_by_name, p.verification_date, p.admin_note, p.created_at,
                t.registration_id, t.team_name, t.game, t.captain_name, t.registration_status
         FROM payments p
         JOIN teams t ON t.id = p.team_id
         ORDER BY p.id DESC`
      );

      res.json({
        payments: rows.map((r) => ({
          id: Number(r.id),
          teamId: Number(r.team_id),
          registrationId: r.registration_id,
          teamName: r.team_name,
          game: r.game,
          captainName: r.captain_name,
          registrationStatus: r.registration_status,
          amount: Number(r.amount),
          transactionId: r.transaction_id,
          paymentDate: r.payment_date,
          hasScreenshot: Boolean(r.has_screenshot_data || r.screenshot_filename),
          status: r.status,
          verifiedByName: r.verified_by_name,
          verificationDate: r.verification_date,
          adminNote: r.admin_note,
          createdAt: r.created_at,
        })),
      });
    })
  );

  // Secure authenticated screenshot retrieval (never publicly hosted)
  router.get(
    '/admin/payments/:id/screenshot',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const payment = await db.get<{
        screenshot_filename: string;
        screenshot_mime: string;
        screenshot_data: Uint8Array | Buffer | null;
      }>('SELECT screenshot_filename, screenshot_mime, screenshot_data FROM payments WHERE id = ?', Number(req.params.id));

      if (payment?.screenshot_data && payment.screenshot_data.length > 0) {
        res.setHeader('Content-Type', payment.screenshot_mime || 'image/jpeg');
        res.setHeader('Cache-Control', 'private, no-store');
        return res.send(Buffer.from(payment.screenshot_data));
      }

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
      return res.sendFile(resolved);
    })
  );

  router.patch(
    '/admin/payments/:id/verify',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const paymentId = Number(req.params.id);
      const payment = await db.get<any>('SELECT * FROM payments WHERE id = ?', paymentId);
      if (!payment) {
        return res.status(404).json({ error: 'Payment record not found.' });
      }
      const adminNote = sanitizeText(req.body?.adminNote || 'Payment verified against bank/UPI statement', 240);
      const now = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE payments
           SET status = 'payment_verified', verified_by = ?, verified_by_name = ?, verification_date = ?, admin_note = ?
           WHERE id = ?`,
          req.admin?.id || null,
          req.admin?.name || 'Admin',
          now,
          adminNote,
          paymentId
        );

        await tx.run("UPDATE teams SET payment_status = 'payment_verified', updated_at = ? WHERE id = ?", now, payment.team_id);
      });

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'VERIFY_PAYMENT',
        'payment',
        payment.transaction_id,
        `Verified UTR ${payment.transaction_id} (${adminNote})`
      );
      res.json({ success: true });
    })
  );

  router.patch(
    '/admin/payments/:id/reject',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const paymentId = Number(req.params.id);
      const payment = await db.get<any>('SELECT * FROM payments WHERE id = ?', paymentId);
      if (!payment) {
        return res.status(404).json({ error: 'Payment record not found.' });
      }
      const adminNote = sanitizeText(req.body?.adminNote || 'Transaction reference not matched in statement', 240);
      const now = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE payments
           SET status = 'payment_rejected', verified_by = ?, verified_by_name = ?, verification_date = ?, admin_note = ?
           WHERE id = ?`,
          req.admin?.id || null,
          req.admin?.name || 'Admin',
          now,
          adminNote,
          paymentId
        );

        await tx.run("UPDATE teams SET payment_status = 'payment_rejected', updated_at = ? WHERE id = ?", now, payment.team_id);
      });

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'REJECT_PAYMENT',
        'payment',
        payment.transaction_id,
        `Rejected UTR ${payment.transaction_id}: ${adminNote}`
      );
      res.json({ success: true });
    })
  );

  // ==========================================
  // ADMIN MODULE 4: MATCH MANAGEMENT
  // ==========================================

  router.get(
    '/admin/matches',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await db.all<any>('SELECT * FROM matches ORDER BY match_date ASC, match_time ASC, id DESC');
      res.json({
        matches: rows.map((m) => ({
          id: Number(m.id),
          game: m.game,
          matchNumber: Number(m.match_number),
          groupId: m.group_id,
          participatingTeams: JSON.parse(m.participating_teams_json || '[]'),
          matchDate: m.match_date,
          matchTime: m.match_time,
          instructions: m.instructions,
          status: m.status,
          isPublished: Boolean(Number(m.is_published)),
          createdAt: m.created_at,
        })),
      });
    })
  );

  router.post(
    '/admin/matches',
    requireAdmin,
    asyncHandler(async (req, res) => {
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
      const gameRow = await getGameRow(d.game);
      if (!gameRow) {
        return res.status(400).json({ error: 'Selected game does not exist.' });
      }
      const now = new Date().toISOString();
      const matchId = await db.insertReturningId(
        `INSERT INTO matches (game, match_number, group_id, participating_teams_json, match_date, match_time, instructions, status, is_published, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'CREATE_MATCH',
        'match',
        String(matchId),
        `Created ${d.game} Match #${d.matchNumber} (${d.groupId})`
      );
      res.status(201).json({ success: true, id: matchId });
    })
  );

  router.patch(
    '/admin/matches/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const existing = await db.get<any>('SELECT * FROM matches WHERE id = ?', id);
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

      await db.run(
        `UPDATE matches
         SET group_id = ?, match_date = ?, match_time = ?, instructions = ?, status = ?, is_published = ?, participating_teams_json = ?
         WHERE id = ?`,
        groupId,
        matchDate,
        matchTime,
        instructions,
        status,
        isPublished,
        participatingTeamsJson,
        id
      );

      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_MATCH', 'match', String(id), `Updated match #${existing.match_number} -> ${status}`);
      res.json({ success: true });
    })
  );

  router.delete(
    '/admin/matches/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const existing = await db.get<any>('SELECT id, match_number, game FROM matches WHERE id = ?', id);
      if (!existing) {
        return res.status(404).json({ error: 'Match not found.' });
      }
      await db.run('DELETE FROM matches WHERE id = ?', id);
      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'DELETE_MATCH', 'match', String(id), `Deleted ${existing.game} Match #${existing.match_number}`);
      res.json({ success: true });
    })
  );

  // ==========================================
  // ADMIN MODULE 5: SCORING MANAGEMENT
  // ==========================================

  router.get(
    '/admin/results',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await db.all<any>(
        `SELECT r.*, t.registration_id, t.team_name, m.match_number, m.group_id
         FROM results r
         JOIN teams t ON t.id = r.team_id
         JOIN matches m ON m.id = r.match_id
         ORDER BY r.updated_at DESC, r.id DESC`
      );

      res.json({
        results: rows.map((r) => ({
          id: Number(r.id),
          matchId: Number(r.match_id),
          matchNumber: Number(r.match_number),
          groupId: r.group_id,
          game: r.game,
          teamId: Number(r.team_id),
          registrationId: r.registration_id,
          teamName: r.team_name,
          placement: Number(r.placement),
          kills: Number(r.kills),
          placementPoints: Number(r.placement_points),
          killPoints: Number(r.kill_points),
          totalPoints: Number(r.total_points),
          verifiedByName: r.verified_by_name,
          updatedAt: r.updated_at,
        })),
      });
    })
  );

  router.post(
    '/admin/results',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const matchId = Number(req.body?.matchId);
      const teamId = Number(req.body?.teamId);
      const placement = Number(req.body?.placement);
      const kills = Number(req.body?.kills);

      if (!Number.isInteger(matchId) || !Number.isInteger(teamId) || !Number.isInteger(placement) || placement < 1 || !Number.isInteger(kills) || kills < 0) {
        return res.status(400).json({ error: 'Provide valid match, team, placement (>=1), and kills (>=0).' });
      }

      const match = await db.get<any>('SELECT id, game, match_number FROM matches WHERE id = ?', matchId);
      const team = await db.get<any>('SELECT id, game, registration_id, team_name, registration_status FROM teams WHERE id = ?', teamId);

      if (!match || !team) {
        return res.status(404).json({ error: 'Selected match or team does not exist.' });
      }
      if (match.game !== team.game) {
        return res.status(400).json({ error: 'Team game and match game must match.' });
      }
      if (team.registration_status !== 'approved') {
        return res.status(400).json({ error: 'Only approved teams can receive official match scores.' });
      }

      const rule = (await db.get<{ kill_point_value: number; placement_points_json: string }>(
        'SELECT kill_point_value, placement_points_json FROM scoring_rules WHERE game = ?',
        match.game
      )) || {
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
          : kills * Number(rule.kill_point_value);
      const totalPoints = placementPoints + killPoints;
      const now = new Date().toISOString();

      const existing = await db.get<{ id: number }>(
        'SELECT id FROM results WHERE match_id = ? AND team_id = ?',
        matchId,
        teamId
      );
      if (existing) {
        await db.run(
          `UPDATE results
           SET placement = ?, kills = ?, placement_points = ?, kill_points = ?, total_points = ?, verified_by = ?, verified_by_name = ?, updated_at = ?
           WHERE id = ?`,
          placement,
          kills,
          placementPoints,
          killPoints,
          totalPoints,
          req.admin?.id || null,
          req.admin?.name || 'Admin',
          now,
          existing.id
        );
      } else {
        await db.run(
          `INSERT INTO results (match_id, game, team_id, placement, kills, placement_points, kill_points, total_points, verified_by, verified_by_name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'RECORD_SCORE',
        'result',
        `${team.registration_id}-M${match.match_number}`,
        `${team.team_name}: Rank #${placement}, ${kills} kills => ${totalPoints} pts`
      );

      res.json({ success: true, placementPoints, killPoints, totalPoints });
    })
  );

  router.patch(
    '/admin/results/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const existing = await db.get<any>('SELECT * FROM results WHERE id = ?', id);
      if (!existing) {
        return res.status(404).json({ error: 'Result entry not found.' });
      }
      const placement = req.body?.placement !== undefined ? Math.max(1, Math.round(Number(req.body.placement))) : Number(existing.placement);
      const kills = req.body?.kills !== undefined ? Math.max(0, Math.round(Number(req.body.kills))) : Number(existing.kills);
      const rule = (await db.get<{ kill_point_value: number; placement_points_json: string }>(
        'SELECT kill_point_value, placement_points_json FROM scoring_rules WHERE game = ?',
        existing.game
      )) || {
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
        req.body?.killPoints !== undefined ? Math.max(0, Math.round(Number(req.body.killPoints))) : kills * Number(rule.kill_point_value);
      const totalPoints = placementPoints + killPoints;
      const now = new Date().toISOString();

      await db.run(
        `UPDATE results
         SET placement = ?, kills = ?, placement_points = ?, kill_points = ?, total_points = ?, verified_by = ?, verified_by_name = ?, updated_at = ?
         WHERE id = ?`,
        placement,
        kills,
        placementPoints,
        killPoints,
        totalPoints,
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        now,
        id
      );

      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_SCORE', 'result', String(id), `Updated score -> ${totalPoints} pts`);
      res.json({ success: true, placementPoints, killPoints, totalPoints });
    })
  );

  // ==========================================
  // ADMIN MODULE 6: PRIZE & PAYOUT MANAGEMENT
  // ==========================================

  router.get(
    '/admin/payouts',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const rows = await db.all<any>(
        `SELECT p.*, t.registration_id, t.team_name
         FROM payouts p
         LEFT JOIN teams t ON t.id = p.team_id
         ORDER BY p.game ASC, p.position ASC`
      );
      res.json({
        payouts: rows.map((r) => ({
          id: Number(r.id),
          game: r.game,
          position: r.position,
          teamId: r.team_id ? Number(r.team_id) : null,
          registrationId: r.registration_id,
          teamName: r.team_name,
          prizeAmount: Number(r.prize_amount),
          paymentReference: r.payment_reference,
          paymentDate: r.payment_date,
          status: r.status,
          verifiedByName: r.verified_by_name,
          updatedAt: r.updated_at,
        })),
      });
    })
  );

  router.patch(
    '/admin/payouts/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const existing = await db.get<any>('SELECT * FROM payouts WHERE id = ?', id);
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
      await db.run(
        `UPDATE payouts
         SET team_id = ?, prize_amount = ?, payment_reference = ?, payment_date = ?, status = ?, verified_by = ?, verified_by_name = ?, updated_at = ?
         WHERE id = ?`,
        teamId,
        prizeAmount,
        paymentReference,
        paymentDate,
        status,
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        now,
        id
      );

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'UPDATE_PAYOUT',
        'payout',
        `${existing.game}-${existing.position}`,
        `Amount ₹${prizeAmount}, status=${status}, ref=${paymentReference || 'none'}`
      );
      res.json({ success: true });
    })
  );

  // ==========================================
  // ADMIN MODULE 7: SETTINGS, SCORING RULES, SUPPORT & AUDIT
  // ==========================================

  router.get(
    '/admin/settings',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const s = await getSettingsRow();
      const rules = await db.all<any>('SELECT * FROM scoring_rules');
      const games = await getAllGames(false);
      const hasCustomQr = Boolean(s.has_qr_data || s.payment_qr_filename);
      const qrImageUrl = hasCustomQr ? `/api/payment-qr?v=${encodeURIComponent(s.updated_at)}` : '';
      res.json({
        settings: {
          tournamentName: s.tournament_name,
          entryFee: Number(s.entry_fee),
          registrationStatus: s.registration_status,
          registrationStart: s.registration_start,
          registrationEnd: s.registration_end,
          tournamentDate: s.tournament_date,
          venue: s.venue,
          maxTeamsPerGame: Number(s.max_teams_per_game),
          ffFirstPrize: Number(s.ff_first_prize),
          ffRunnerPrize: Number(s.ff_runner_prize),
          ffPrizeConfirmed: Boolean(Number(s.ff_prize_confirmed)),
          bgmiFirstPrize: Number(s.bgmi_first_prize),
          bgmiRunnerPrize: Number(s.bgmi_runner_prize),
          bgmiPrizeConfirmed: Boolean(Number(s.bgmi_prize_confirmed)),
          paymentUpiId: s.payment_upi_id,
          paymentAccountName: s.payment_account_name,
          paymentInstructions: s.payment_instructions,
          paymentDeadline: s.payment_deadline,
          hasCustomQr,
          qrImageUrl,
          screenshotUploadEnabled: Boolean(Number(s.screenshot_upload_enabled)),
          allowCrossGamePlayer: Boolean(Number(s.allow_cross_game_player)),
          schedulesPublished: Boolean(Number(s.schedules_published)),
          announcementText: s.announcement_text,
          contactEmail: s.contact_email,
          contactPhone: s.contact_phone,
          organizerInfo: s.organizer_info,
        },
        games,
        scoringRules: rules.map((r) => ({
          game: r.game,
          killPointValue: Number(r.kill_point_value),
          placementPoints: JSON.parse(r.placement_points_json),
          tieBreakerRule: r.tie_breaker_rule,
        })),
      });
    })
  );

  router.patch(
    '/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const cur = await getSettingsRow();
      const b = req.body || {};
      const now = new Date().toISOString();

      const registrationStatus =
        b.registrationStatus === 'open' || b.registrationStatus === 'closed' ? b.registrationStatus : cur.registration_status;

      await db.run(
        `UPDATE settings SET
          tournament_name = ?, entry_fee = ?, registration_status = ?,
          registration_start = ?, registration_end = ?, tournament_date = ?, venue = ?,
          max_teams_per_game = ?, ff_first_prize = ?, ff_runner_prize = ?, ff_prize_confirmed = ?,
          bgmi_first_prize = ?, bgmi_runner_prize = ?, bgmi_prize_confirmed = ?,
          payment_upi_id = ?, payment_account_name = ?, payment_instructions = ?, payment_deadline = ?,
          screenshot_upload_enabled = ?, allow_cross_game_player = ?, schedules_published = ?,
          announcement_text = ?, contact_email = ?, contact_phone = ?, organizer_info = ?,
          user_customized = 1, updated_at = ?
         WHERE id = 1`,
        b.tournamentName !== undefined ? sanitizeText(b.tournamentName, 80) : cur.tournament_name,
        b.entryFee !== undefined ? Math.max(0, Math.round(Number(b.entryFee))) : Number(cur.entry_fee),
        registrationStatus,
        b.registrationStart !== undefined ? sanitizeText(b.registrationStart, 40) : cur.registration_start,
        b.registrationEnd !== undefined ? sanitizeText(b.registrationEnd, 40) : cur.registration_end,
        b.tournamentDate !== undefined ? sanitizeText(b.tournamentDate, 60) : cur.tournament_date,
        b.venue !== undefined ? sanitizeText(b.venue, 120) : cur.venue,
        b.maxTeamsPerGame !== undefined ? Math.max(4, Math.round(Number(b.maxTeamsPerGame))) : Number(cur.max_teams_per_game),
        b.ffFirstPrize !== undefined ? Math.max(0, Math.round(Number(b.ffFirstPrize))) : Number(cur.ff_first_prize),
        b.ffRunnerPrize !== undefined ? Math.max(0, Math.round(Number(b.ffRunnerPrize))) : Number(cur.ff_runner_prize),
        b.ffPrizeConfirmed !== undefined ? (b.ffPrizeConfirmed ? 1 : 0) : Number(cur.ff_prize_confirmed),
        b.bgmiFirstPrize !== undefined ? Math.max(0, Math.round(Number(b.bgmiFirstPrize))) : Number(cur.bgmi_first_prize),
        b.bgmiRunnerPrize !== undefined ? Math.max(0, Math.round(Number(b.bgmiRunnerPrize))) : Number(cur.bgmi_runner_prize),
        b.bgmiPrizeConfirmed !== undefined ? (b.bgmiPrizeConfirmed ? 1 : 0) : Number(cur.bgmi_prize_confirmed),
        b.paymentUpiId !== undefined ? sanitizeText(b.paymentUpiId, 80) : cur.payment_upi_id,
        b.paymentAccountName !== undefined ? sanitizeText(b.paymentAccountName, 80) : cur.payment_account_name,
        b.paymentInstructions !== undefined ? sanitizeText(b.paymentInstructions, 500) : cur.payment_instructions,
        b.paymentDeadline !== undefined ? sanitizeText(b.paymentDeadline, 80) : cur.payment_deadline,
        b.screenshotUploadEnabled !== undefined ? (b.screenshotUploadEnabled ? 1 : 0) : Number(cur.screenshot_upload_enabled),
        b.allowCrossGamePlayer !== undefined ? (b.allowCrossGamePlayer ? 1 : 0) : Number(cur.allow_cross_game_player),
        b.schedulesPublished !== undefined ? (b.schedulesPublished ? 1 : 0) : Number(cur.schedules_published),
        b.announcementText !== undefined ? sanitizeText(b.announcementText, 300) : cur.announcement_text,
        b.contactEmail !== undefined ? sanitizeText(b.contactEmail, 120) : cur.contact_email,
        b.contactPhone !== undefined ? sanitizeText(b.contactPhone, 30) : cur.contact_phone,
        b.organizerInfo !== undefined ? sanitizeText(b.organizerInfo, 160) : cur.organizer_info,
        now
      );

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'UPDATE_SETTINGS',
        'settings',
        '1',
        `Registration=${registrationStatus}, Venue=${b.venue ?? cur.venue}, Closing=${b.registrationEnd ?? cur.registration_end}`
      );

      res.json({ success: true });
    })
  );

  // Upload or replace custom payment QR image
  router.post(
    '/admin/settings/payment-qr',
    requireAdmin,
    upload.single('qrImage'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        return res.status(400).json({ error: 'Please select a PNG, JPEG, or WebP QR code image (max 2 MB).' });
      }
      const detectedMime = detectImageMimeFromMagicBytes(req.file.buffer);
      if (!detectedMime) {
        return res.status(400).json({
          error: 'Invalid QR image file. Only PNG, JPEG, or WebP images up to 2 MB are allowed.',
        });
      }

      const cur = await getSettingsRow();
      const ext = detectedMime === 'image/png' ? 'png' : detectedMime === 'image/webp' ? 'webp' : 'jpg';
      const qrFilename = `payment-qr-${crypto.randomUUID()}.${ext}`;
      tryWriteUploadFile(qrFilename, req.file.buffer);

      if (cur?.payment_qr_filename) {
        tryDeleteUploadFile(String(cur.payment_qr_filename));
      }

      const now = new Date().toISOString();
      await db.run(
        'UPDATE settings SET payment_qr_filename = ?, payment_qr_mime = ?, payment_qr_data = ?, user_customized = 1, updated_at = ? WHERE id = 1',
        qrFilename,
        detectedMime,
        req.file.buffer,
        now
      );

      await logAudit(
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
    })
  );

  // Revert to default demo QR
  router.delete(
    '/admin/settings/payment-qr',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const cur = await getSettingsRow();
      if (cur?.payment_qr_filename) {
        tryDeleteUploadFile(String(cur.payment_qr_filename));
      }

      const now = new Date().toISOString();
      await db.run(
        "UPDATE settings SET payment_qr_filename = '', payment_qr_mime = '', payment_qr_data = NULL, user_customized = 1, updated_at = ? WHERE id = 1",
        now
      );

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'RESET_PAYMENT_QR',
        'settings',
        '1',
        'Reverted payment QR to built-in demo QR'
      );

      res.json({ success: true, hasCustomQr: false, qrImageUrl: '' });
    })
  );

  // ==========================================
  // ADMIN MODULE 8: GAMES & CUSTOM FORMS
  // ==========================================

  router.get(
    '/admin/games',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json({ games: await getAllGames(false) });
    })
  );

  router.post(
    '/admin/games',
    requireAdmin,
    asyncHandler(async (req, res) => {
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

      const existingSlug = await db.get('SELECT slug FROM games WHERE slug = ?', d.slug);
      if (existingSlug) {
        return res.status(409).json({ error: `A game with slug "${d.slug}" already exists.` });
      }
      const existingCode = await db.get('SELECT slug FROM games WHERE UPPER(short_code) = ?', d.shortCode);
      if (existingCode) {
        return res.status(409).json({ error: `Prefix "${d.shortCode}" is already used by another game.` });
      }

      const now = new Date().toISOString();
      const maxSortRow = await db.get<{ maxOrder: number | string }>(
        'SELECT COALESCE(MAX(sort_order), 0) as "maxOrder" FROM games'
      );
      const nextOrder = Number(maxSortRow?.maxOrder || 0) + 1;

      try {
        await db.transaction(async (tx) => {
          await tx.run(
            `INSERT INTO games (
              slug, name, short_code, subtitle, team_size, entry_fee, max_teams,
              uid_label, uid_pattern, uid_hint, require_roll_no, custom_fields_json,
              is_active, sort_order, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

          await tx.run(
            `INSERT INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (game) DO NOTHING`,
            d.slug,
            1,
            JSON.stringify({ '1': 10, '2': 6, '3': 5, '4': 4, '5': 3, '6': 2, '7': 1, '8': 1 }),
            'Higher total points, then total placement points, then total wins, then total kills.'
          );

          for (const pos of ['winner', 'runner_up'] as const) {
            await tx.run(
              `INSERT INTO payouts (game, position, team_id, prize_amount, payment_reference, payment_date, status, verified_by_name, updated_at)
               VALUES (?, ?, NULL, 0, '', '', 'pending', '', ?)
               ON CONFLICT (game, position) DO NOTHING`,
              d.slug,
              pos,
              now
            );
          }
        });
      } catch (err) {
        console.error('Create game error:', err);
        return res.status(500).json({ error: 'Failed to create game.' });
      }

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'CREATE_GAME',
        'games',
        d.slug,
        `Added ${d.name} (${d.shortCode}), Squad=${d.teamSize}, Fee=₹${d.entryFee}, CustomFields=${d.customFields.length}`
      );

      return res.status(201).json({ success: true, game: await getGameRow(d.slug) });
    })
  );

  router.patch(
    '/admin/games/:slug',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const slug = sanitizeText(req.params.slug, 30).toLowerCase();
      const existing = await getGameRow(slug);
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
        const conflict = await db.get(
          'SELECT slug FROM games WHERE UPPER(short_code) = ? AND slug != ?',
          d.shortCode,
          slug
        );
        if (conflict) {
          return res.status(409).json({ error: `Prefix "${d.shortCode}" is already used by another game.` });
        }
      }

      await db.run(
        `UPDATE games SET
          name = ?, short_code = ?, subtitle = ?, team_size = ?, entry_fee = ?, max_teams = ?,
          uid_label = ?, uid_pattern = ?, uid_hint = ?, require_roll_no = ?, custom_fields_json = ?,
          is_active = ?
         WHERE slug = ?`,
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

      await logAudit(
        req.admin?.id || null,
        req.admin?.name || 'Admin',
        'UPDATE_GAME',
        'games',
        slug,
        `Updated ${d.name}: Squad=${d.teamSize}, Fee=₹${d.entryFee}, Active=${d.isActive}, Fields=${d.customFields.length}`
      );

      return res.json({ success: true, game: await getGameRow(slug) });
    })
  );

  router.delete(
    '/admin/games/:slug',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const slug = sanitizeText(req.params.slug, 30).toLowerCase();
      const existing = await getGameRow(slug);
      if (!existing) {
        return res.status(404).json({ error: 'Game not found.' });
      }

      const regCountRow = await db.get<{ cnt: number | string }>('SELECT COUNT(*) as cnt FROM teams WHERE game = ?', slug);
      const regCount = Number(regCountRow?.cnt || 0);
      if (regCount > 0) {
        return res.status(409).json({
          error: `Cannot delete ${existing.name} because ${regCount} team(s) are already registered. Turn off "Active" instead to hide it from new registrations.`,
        });
      }

      await db.transaction(async (tx) => {
        await tx.run('DELETE FROM games WHERE slug = ?', slug);
        await tx.run('DELETE FROM scoring_rules WHERE game = ?', slug);
        await tx.run('DELETE FROM payouts WHERE game = ?', slug);
      });

      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'DELETE_GAME', 'games', slug, `Deleted game ${existing.name}`);
      return res.json({ success: true });
    })
  );

  router.patch(
    '/admin/scoring-rules/:game',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const game = sanitizeText(req.params.game, 30).toLowerCase();
      if (!(await getGameRow(game))) {
        return res.status(400).json({ error: 'Invalid or unknown game parameter.' });
      }
      const killPointValue = Math.max(0, Math.round(Number(req.body?.killPointValue ?? 1)));
      const tieBreakerRule = sanitizeText(req.body?.tieBreakerRule || '', 260);
      const placementPoints = req.body?.placementPoints;
      if (!placementPoints || typeof placementPoints !== 'object') {
        return res.status(400).json({ error: 'Placement points object is required.' });
      }

      await db.run(
        `INSERT INTO scoring_rules (game, kill_point_value, placement_points_json, tie_breaker_rule)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(game) DO UPDATE SET
           kill_point_value = excluded.kill_point_value,
           placement_points_json = excluded.placement_points_json,
           tie_breaker_rule = excluded.tie_breaker_rule`,
        game,
        killPointValue,
        JSON.stringify(placementPoints),
        tieBreakerRule
      );

      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_SCORING_RULES', 'scoring_rules', game, `Kill=${killPointValue} pt`);
      res.json({ success: true });
    })
  );

  router.get(
    '/admin/support',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const messages = await db.all('SELECT * FROM support_messages ORDER BY id DESC LIMIT 100');
      res.json({ messages });
    })
  );

  router.patch(
    '/admin/support/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
      await db.run('UPDATE support_messages SET status = ? WHERE id = ?', status, id);
      await logAudit(req.admin?.id || null, req.admin?.name || 'Admin', 'UPDATE_SUPPORT', 'support', String(id), `Marked ${status}`);
      res.json({ success: true });
    })
  );

  router.get(
    '/admin/audit-logs',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const logs = await db.all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100');
      res.json({ logs });
    })
  );

  return router;
}
