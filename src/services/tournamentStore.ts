import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  SUPER_ADMIN_EMAIL,
} from '../firebase';
import {
  AdminOverviewStats,
  AdminPaymentRecord,
  AdminPayoutRecord,
  AdminResultRecord,
  AdminTeamRecord,
  AuditLogRecord,
  CustomFormField,
  GameConfig,
  GameKey,
  GamePrizeBreakdown,
  LeaderboardEntry,
  MatchScheduleItem,
  PublicSettings,
  PublicWinnerInfo,
  RegistrationReceipt,
  ScoringRule,
  StatusLookupResult,
  SupportMessageRecord,
} from '../types';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export interface SettingsDocData {
  tournamentName: string;
  entryFee: number;
  registrationStatus: 'open' | 'closed';
  registrationStart: string;
  registrationEnd: string;
  tournamentDate: string;
  venue: string;
  maxTeamsPerGame: number;
  allowCrossGamePlayer: boolean;
  schedulesPublished: boolean;
  announcementText: string;
  contactEmail: string;
  contactPhone: string;
  organizerInfo: string;
  paymentUpiId: string;
  paymentAccountName: string;
  paymentInstructions: string;
  paymentDeadline: string;
  screenshotUploadEnabled: boolean;
  hasCustomQr: boolean;
  qrUpdatedAt: string;
  ffPrizeConfirmed: boolean;
  ffFirstPrize: number;
  ffRunnerPrize: number;
  bgmiPrizeConfirmed: boolean;
  bgmiFirstPrize: number;
  bgmiRunnerPrize: number;
  userCustomized: boolean;
}

export const DEFAULT_SETTINGS_DATA: SettingsDocData = {
  tournamentName: 'College Esports Championship 2026',
  entryFee: 99,
  registrationStatus: 'open',
  registrationStart: '2026-11-01T09:00',
  registrationEnd: '2026-12-16T23:59',
  tournamentDate: '17 Dec 2026 to 19 Dec 2026',
  venue: 'MCE Motihari Auditorium',
  maxTeamsPerGame: 48,
  allowCrossGamePlayer: true,
  schedulesPublished: true,
  announcementText:
    'Registrations Open till 16 Dec 2026 · MCE Motihari Auditorium · 17–19 Dec 2026',
  contactEmail: SUPER_ADMIN_EMAIL,
  contactPhone: '8578828580',
  organizerInfo: 'Student Sports & Gaming Council — MCE Motihari',
  paymentUpiId: 'mce-esports@upi',
  paymentAccountName: 'MCE Motihari Esports Committee',
  paymentInstructions:
    'Scan the QR code above to pay ₹99 per squad, then enter your 8–32 character UPI Transaction / UTR ID below.',
  paymentDeadline: '16 Dec 2026, 11:59 PM',
  screenshotUploadEnabled: true,
  hasCustomQr: false,
  qrUpdatedAt: '',
  ffPrizeConfirmed: false,
  ffFirstPrize: 0,
  ffRunnerPrize: 0,
  bgmiPrizeConfirmed: false,
  bgmiFirstPrize: 0,
  bgmiRunnerPrize: 0,
  userCustomized: false,
};

export const DEFAULT_GAMES_LIST: GameConfig[] = [
  {
    slug: 'freefire',
    name: 'Free Fire',
    shortCode: 'FF',
    subtitle: 'Battle Royale Squad',
    teamSize: 4,
    entryFee: 99,
    maxTeams: 48,
    uidLabel: 'Free Fire UID',
    uidPattern: '^\\d{8,12}$',
    uidHint: '8–12 digits',
    requireRollNo: true,
    customFields: [],
    isActive: true,
    sortOrder: 1,
  },
  {
    slug: 'bgmi',
    name: 'BGMI',
    shortCode: 'BG',
    subtitle: 'Battlegrounds Mobile India',
    teamSize: 4,
    entryFee: 99,
    maxTeams: 48,
    uidLabel: 'BGMI Character ID',
    uidPattern: '^\\d{9,12}$',
    uidHint: '9–12 digits',
    requireRollNo: true,
    customFields: [],
    isActive: true,
    sortOrder: 2,
  },
];

export const DEFAULT_PLACEMENT_POINTS: Record<string, number> = {
  '1': 12,
  '2': 9,
  '3': 8,
  '4': 7,
  '5': 6,
  '6': 5,
  '7': 4,
  '8': 3,
  '9': 2,
  '10': 1,
  '11': 0,
  '12': 0,
  '13': 0,
  '14': 0,
  '15': 0,
  '16': 0,
};

export const DEFAULT_SCORING_RULES: Record<string, ScoringRule> = {
  freefire: {
    game: 'freefire',
    killPointValue: 1,
    placementPoints: { ...DEFAULT_PLACEMENT_POINTS },
    tieBreakerRule:
      'Higher total placement points, then total match wins (Booyah!), then total kills, then best single-match placement.',
  },
  bgmi: {
    game: 'bgmi',
    killPointValue: 1,
    placementPoints: { ...DEFAULT_PLACEMENT_POINTS },
    tieBreakerRule:
      'Higher total placement points, then Chicken Dinners (wins), then total finishes, then best single-match rank.',
  },
};

function toIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function makeNumericId(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 1) + 1;
}

export function normalizeIndianPhone(phone: string): string {
  return phone.replace(/\D/g, '').replace(/^91(\d{10})$/, '$1');
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeStatusLookupHash(
  registrationId: string,
  captainPhone: string
): Promise<string> {
  const cleanId = registrationId.trim().toUpperCase();
  const cleanPhone = normalizeIndianPhone(captainPhone);
  return sha256Hex(`${cleanId}:${cleanPhone}`);
}

async function buildUniqueLockKey(
  lockType: 'team' | 'uid' | 'roll' | 'tx',
  game: string,
  rawVal: string
): Promise<string> {
  const normalized = rawVal.trim().toLowerCase();
  const hash = await sha256Hex(`${lockType}:${game}:${normalized}`);
  return `${lockType}_${hash.slice(0, 40)}`;
}

export async function compressImageToDataUrl(
  file: File,
  options: { maxWidth?: number; targetMaxBytes?: number; preferPng?: boolean } = {}
): Promise<{ dataUrl: string; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }> {
  const { maxWidth = 1100, targetMaxBytes = 380_000, preferPng = false } = options;

  const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new ValidationError('Only PNG, JPEG, or WebP images are supported.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new ValidationError('Image file size must be 5 MB or less.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new ValidationError('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  if (
    preferPng &&
    file.type === 'image/png' &&
    rawDataUrl.length <= targetMaxBytes &&
    /^data:image\/png;base64,/.test(rawDataUrl)
  ) {
    return { dataUrl: rawDataUrl, mimeType: 'image/png' };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new ValidationError('Invalid or corrupted image file.'));
    el.src = rawDataUrl;
  });

  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new ValidationError('Browser image canvas is unavailable.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (preferPng) {
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= targetMaxBytes) {
      return { dataUrl: pngUrl, mimeType: 'image/png' };
    }
  }

  const qualities = [0.82, 0.68, 0.54, 0.4];
  for (const q of qualities) {
    const jpegUrl = canvas.toDataURL('image/jpeg', q);
    if (jpegUrl.length <= 680_000) {
      return { dataUrl: jpegUrl, mimeType: 'image/jpeg' };
    }
  }

  throw new ValidationError('Image is too large even after compression. Please use a smaller image.');
}

function sanitizeSettingsForDoc(input: Partial<SettingsDocData>): SettingsDocData {
  const clamp = (val: unknown, fallback: string, max: number) =>
    String(val ?? fallback).trim().slice(0, max);

  const rawStatus = input.registrationStatus === 'closed' ? 'closed' : 'open';
  const entryFeeNum = Number(input.entryFee);
  const maxTeamsNum = Number(input.maxTeamsPerGame);

  return {
    tournamentName: clamp(
      input.tournamentName || DEFAULT_SETTINGS_DATA.tournamentName,
      DEFAULT_SETTINGS_DATA.tournamentName,
      120
    ),
    entryFee:
      Number.isFinite(entryFeeNum) && entryFeeNum >= 0
        ? Math.min(100000, Math.round(entryFeeNum))
        : DEFAULT_SETTINGS_DATA.entryFee,
    registrationStatus: rawStatus,
    registrationStart: clamp(input.registrationStart, DEFAULT_SETTINGS_DATA.registrationStart, 40),
    registrationEnd: clamp(input.registrationEnd, DEFAULT_SETTINGS_DATA.registrationEnd, 40),
    tournamentDate: clamp(
      input.tournamentDate || DEFAULT_SETTINGS_DATA.tournamentDate,
      DEFAULT_SETTINGS_DATA.tournamentDate,
      80
    ),
    venue: clamp(input.venue || DEFAULT_SETTINGS_DATA.venue, DEFAULT_SETTINGS_DATA.venue, 160),
    maxTeamsPerGame:
      Number.isFinite(maxTeamsNum) && maxTeamsNum >= 4
        ? Math.min(500, Math.round(maxTeamsNum))
        : DEFAULT_SETTINGS_DATA.maxTeamsPerGame,
    allowCrossGamePlayer: Boolean(
      input.allowCrossGamePlayer ?? DEFAULT_SETTINGS_DATA.allowCrossGamePlayer
    ),
    schedulesPublished: Boolean(
      input.schedulesPublished ?? DEFAULT_SETTINGS_DATA.schedulesPublished
    ),
    announcementText: clamp(input.announcementText, '', 300),
    contactEmail: clamp(input.contactEmail, DEFAULT_SETTINGS_DATA.contactEmail, 120),
    contactPhone: clamp(input.contactPhone, DEFAULT_SETTINGS_DATA.contactPhone, 30),
    organizerInfo: clamp(input.organizerInfo, DEFAULT_SETTINGS_DATA.organizerInfo, 200),
    paymentUpiId: clamp(input.paymentUpiId, DEFAULT_SETTINGS_DATA.paymentUpiId, 100),
    paymentAccountName: clamp(
      input.paymentAccountName,
      DEFAULT_SETTINGS_DATA.paymentAccountName,
      120
    ),
    paymentInstructions: clamp(
      input.paymentInstructions,
      DEFAULT_SETTINGS_DATA.paymentInstructions,
      400
    ),
    paymentDeadline: clamp(input.paymentDeadline, DEFAULT_SETTINGS_DATA.paymentDeadline, 80),
    screenshotUploadEnabled: Boolean(
      input.screenshotUploadEnabled ?? DEFAULT_SETTINGS_DATA.screenshotUploadEnabled
    ),
    hasCustomQr: Boolean(input.hasCustomQr),
    qrUpdatedAt: clamp(input.qrUpdatedAt, '', 40),
    ffPrizeConfirmed: Boolean(input.ffPrizeConfirmed),
    ffFirstPrize: Math.max(0, Number(input.ffFirstPrize) || 0),
    ffRunnerPrize: Math.max(0, Number(input.ffRunnerPrize) || 0),
    bgmiPrizeConfirmed: Boolean(input.bgmiPrizeConfirmed),
    bgmiFirstPrize: Math.max(0, Number(input.bgmiFirstPrize) || 0),
    bgmiRunnerPrize: Math.max(0, Number(input.bgmiRunnerPrize) || 0),
    userCustomized: Boolean(input.userCustomized ?? true),
  };
}

function buildPublicPrizeBreakdown(
  games: GameConfig[],
  settingsData: SettingsDocData,
  counts: Record<string, { registered: number; approved: number; verified: number }>,
  collectedByGame: Record<string, number>
): Record<string, GamePrizeBreakdown> {
  const prizes: Record<string, GamePrizeBreakdown> = {};
  for (const g of games) {
    const collected = collectedByGame[g.slug] ?? 0;
    const isFf = g.slug === 'freefire';
    const isBgmi = g.slug === 'bgmi';

    const confirmed = isFf
      ? settingsData.ffPrizeConfirmed
      : isBgmi
      ? settingsData.bgmiPrizeConfirmed
      : false;
    const manualFirst = isFf
      ? settingsData.ffFirstPrize
      : isBgmi
      ? settingsData.bgmiFirstPrize
      : 0;
    const manualRunner = isFf
      ? settingsData.ffRunnerPrize
      : isBgmi
      ? settingsData.bgmiRunnerPrize
      : 0;

    const firstPlace =
      confirmed && manualFirst > 0 ? manualFirst : Math.round(collected * 0.4);
    const runnerUp =
      confirmed && manualRunner > 0 ? manualRunner : Math.round(collected * 0.2);

    prizes[g.slug] = {
      confirmed,
      firstPlacePercent: 40,
      runnerUpPercent: 20,
      refundRanks: [3, 4, 5],
      refundAmount: g.entryFee,
      collectedAmount: collected,
      firstPlace,
      runnerUp,
      total: firstPlace + runnerUp,
    };
  }
  return prizes;
}

// ==================================================
// PUBLIC DATA QUERIES
// ==================================================

export async function fetchPublicSettings(): Promise<PublicSettings> {
  let settingsDoc: SettingsDocData = { ...DEFAULT_SETTINGS_DATA };
  try {
    const snap = await getDoc(doc(db, 'settings', 'public'));
    if (snap.exists()) {
      settingsDoc = sanitizeSettingsForDoc({
        ...DEFAULT_SETTINGS_DATA,
        ...(snap.data() as Partial<SettingsDocData>),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/public');
  }

  let gamesList: GameConfig[] = [];
  try {
    const q = query(
      collection(db, 'games'),
      where('isActive', '==', true),
      limit(30)
    );
    const snap = await getDocs(q);
    gamesList = snap.docs
      .map((d) => d.data() as GameConfig)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'games');
  }

  if (gamesList.length === 0) {
    gamesList = DEFAULT_GAMES_LIST.map((g) => ({
      ...g,
      entryFee: settingsDoc.entryFee,
      maxTeams: settingsDoc.maxTeamsPerGame,
    }));
  }

  const counts: Record<string, { registered: number; approved: number; verified: number }> = {};
  const collectedByGame: Record<string, number> = {};
  for (const g of gamesList) {
    counts[g.slug] = { registered: 0, approved: 0, verified: 0 };
    collectedByGame[g.slug] = 0;
  }

  try {
    const teamsQ = query(
      collection(db, 'public_teams'),
      where('game', '>', ''),
      limit(300)
    );
    const teamsSnap = await getDocs(teamsQ);
    for (const d of teamsSnap.docs) {
      const t = d.data();
      const slug = String(t.game || '');
      if (!counts[slug]) {
        counts[slug] = { registered: 0, approved: 0, verified: 0 };
        collectedByGame[slug] = 0;
      }
      if (t.registrationStatus !== 'rejected' && t.registrationStatus !== 'disqualified') {
        counts[slug].registered += 1;
      }
      if (t.registrationStatus === 'approved') {
        counts[slug].approved += 1;
      }
      if (t.paymentStatus === 'payment_verified') {
        counts[slug].verified += 1;
        collectedByGame[slug] += Number(t.entryFee) || settingsDoc.entryFee || 99;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'public_teams');
  }

  let winners: PublicWinnerInfo[] = [];
  try {
    const wQ = query(
      collection(db, 'public_winners'),
      where('game', '>', ''),
      limit(30)
    );
    const wSnap = await getDocs(wQ);
    winners = wSnap.docs.map((d) => {
      const w = d.data();
      return {
        game: String(w.game),
        position: w.position === 'runner_up' ? 'runner_up' : 'winner',
        prizeAmount: Number(w.prizeAmount) || 0,
        status: w.status === 'confirmed_paid' ? 'confirmed_paid' : 'pending',
        teamName: w.teamName ? String(w.teamName) : null,
        registrationId: w.registrationId ? String(w.registrationId) : null,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'public_winners');
  }

  let qrImageUrl = '';
  if (settingsDoc.hasCustomQr) {
    try {
      const qrSnap = await getDoc(doc(db, 'public_assets', 'payment_qr'));
      if (qrSnap.exists()) {
        qrImageUrl = String(qrSnap.data().dataUrl || '');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'public_assets/payment_qr');
    }
  }

  const prizes = buildPublicPrizeBreakdown(gamesList, settingsDoc, counts, collectedByGame);

  return {
    tournamentName: settingsDoc.tournamentName,
    entryFee: settingsDoc.entryFee,
    registrationStatus: settingsDoc.registrationStatus,
    registrationStart: settingsDoc.registrationStart,
    registrationEnd: settingsDoc.registrationEnd,
    tournamentDate: settingsDoc.tournamentDate,
    venue: settingsDoc.venue,
    maxTeamsPerGame: settingsDoc.maxTeamsPerGame,
    games: gamesList,
    counts,
    prizes,
    winners,
    paymentInfo: {
      upiId: settingsDoc.paymentUpiId,
      accountName: settingsDoc.paymentAccountName,
      instructions: settingsDoc.paymentInstructions,
      deadline: settingsDoc.paymentDeadline,
      screenshotUploadEnabled: settingsDoc.screenshotUploadEnabled,
      hasCustomQr: Boolean(settingsDoc.hasCustomQr && qrImageUrl),
      qrImageUrl,
    },
    allowCrossGamePlayer: settingsDoc.allowCrossGamePlayer,
    schedulesPublished: settingsDoc.schedulesPublished,
    announcementText: settingsDoc.announcementText,
    contactEmail: settingsDoc.contactEmail,
    contactPhone: settingsDoc.contactPhone,
    organizerInfo: settingsDoc.organizerInfo,
  };
}

export async function fetchPublicScoringRules(): Promise<Record<string, ScoringRule>> {
  const result: Record<string, ScoringRule> = { ...DEFAULT_SCORING_RULES };
  try {
    const q = query(
      collection(db, 'scoring_rules'),
      where('game', '>', ''),
      limit(30)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const r = d.data();
      const game = String(r.game || d.id);
      result[game] = {
        game,
        killPointValue: Number(r.killPointValue) || 1,
        placementPoints: (r.placementPoints || {}) as Record<string, number>,
        tieBreakerRule: String(r.tieBreakerRule || ''),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'scoring_rules');
  }
  return result;
}

export async function fetchPublicMatches(
  game: GameKey
): Promise<{ published: boolean; matches: MatchScheduleItem[] }> {
  let schedulesPublished = true;
  try {
    const sSnap = await getDoc(doc(db, 'settings', 'public'));
    if (sSnap.exists()) {
      schedulesPublished = sSnap.data().schedulesPublished !== false;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/public');
  }

  if (!schedulesPublished) {
    return { published: false, matches: [] };
  }

  try {
    const q = query(
      collection(db, 'matches'),
      where('isPublished', '==', true),
      where('game', '==', game),
      limit(50)
    );
    const snap = await getDocs(q);
    const matches: MatchScheduleItem[] = snap.docs
      .map((d) => {
        const m = d.data();
        return {
          id: Number(m.id) || 0,
          game: String(m.game),
          matchNumber: Number(m.matchNumber) || 1,
          groupId: String(m.groupId || ''),
          participatingTeams: Array.isArray(m.participatingTeams)
            ? m.participatingTeams.map(String)
            : [],
          matchDate: String(m.matchDate || ''),
          matchTime: String(m.matchTime || ''),
          instructions: String(m.instructions || ''),
          status: (m.status || 'upcoming') as MatchScheduleItem['status'],
          isPublished: Boolean(m.isPublished),
        };
      })
      .sort((a, b) => a.matchNumber - b.matchNumber);

    return { published: true, matches };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'matches');
  }
}

export async function fetchPublicLeaderboard(game: GameKey): Promise<LeaderboardEntry[]> {
  try {
    const q = query(
      collection(db, 'public_teams'),
      where('game', '==', game),
      where('registrationStatus', '==', 'approved'),
      limit(100)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const t = d.data();
      return {
        teamId: Number(t.numericId) || makeNumericId(d.id),
        registrationId: String(t.registrationId || d.id),
        teamName: String(t.teamName || ''),
        college: String(t.college || ''),
        groupId: String(t.groupId || ''),
        matchesPlayed: Number(t.matchesPlayed) || 0,
        placementPoints: Number(t.placementPoints) || 0,
        killPoints: Number(t.killPoints) || 0,
        totalPoints: Number(t.totalPoints) || 0,
        kills: Number(t.kills) || 0,
        wins: Number(t.wins) || 0,
        bestPlacement:
          typeof t.bestPlacement === 'number' ? t.bestPlacement : null,
      };
    });

    items.sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.placementPoints !== a.placementPoints)
        return b.placementPoints - a.placementPoints;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.kills !== a.kills) return b.kills - a.kills;
      const aBest = a.bestPlacement ?? 999;
      const bBest = b.bestPlacement ?? 999;
      if (aBest !== bBest) return aBest - bBest;
      return a.registrationId.localeCompare(b.registrationId);
    });

    return items.map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'public_teams');
  }
}

export interface SubmitRegistrationInput {
  gameConfig: GameConfig;
  teamName: string;
  captainName: string;
  captainEmail: string;
  captainPhone: string;
  college: string;
  department: string;
  semester: string;
  players: {
    fullName: string;
    rollNo: string;
    inGameName: string;
    gameUid: string;
    phone: string;
  }[];
  customResponses: Record<string, string>;
  agreements: {
    rules: boolean;
    eligibility: boolean;
    refundPolicy: boolean;
    accuracy: boolean;
  };
  transactionId: string;
  paymentDate: string;
  screenshotFile: File | null;
}

export async function submitRegistrationToFirebase(
  input: SubmitRegistrationInput
): Promise<RegistrationReceipt> {
  const { gameConfig } = input;
  const gameSlug = gameConfig.slug.trim().toLowerCase();
  const cleanPhone = normalizeIndianPhone(input.captainPhone);
  const cleanEmail = input.captainEmail.trim().toLowerCase();
  const cleanTx = input.transactionId.trim().toUpperCase();
  const cleanTeamName = input.teamName.trim().slice(0, 60);

  let compressedScreenshot: {
    dataUrl: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  } | null = null;
  if (input.screenshotFile) {
    compressedScreenshot = await compressImageToDataUrl(input.screenshotFile, {
      maxWidth: 1100,
      targetMaxBytes: 420_000,
    });
  }

  // Build deterministic unique lock keys prior to transaction
  const teamLockKey = await buildUniqueLockKey('team', gameSlug, cleanTeamName);
  const txLockKey = await buildUniqueLockKey('tx', gameSlug, cleanTx);
  const uidLockEntries = await Promise.all(
    input.players.map(async (p) => ({
      uid: p.gameUid.trim(),
      key: await buildUniqueLockKey('uid', gameSlug, p.gameUid),
    }))
  );
  const rollLockEntries = gameConfig.requireRollNo
    ? await Promise.all(
        input.players
          .filter((p) => p.rollNo.trim().length > 0)
          .map(async (p) => ({
            rollNo: p.rollNo.trim().toUpperCase(),
            key: await buildUniqueLockKey('roll', gameSlug, p.rollNo),
          }))
      )
    : [];

  const sanitizedCustomResponses: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.customResponses || {})) {
    if (Object.keys(sanitizedCustomResponses).length >= 20) break;
    const cleanKey = k.trim().slice(0, 60);
    if (cleanKey) {
      sanitizedCustomResponses[cleanKey] = String(v ?? '').trim().slice(0, 200);
    }
  }

  try {
    const receipt = await runTransaction(db, async (tx) => {
      const settingsSnap = await tx.get(doc(db, 'settings', 'public'));
      if (settingsSnap.exists() && settingsSnap.data().registrationStatus !== 'open') {
        throw new ValidationError(
          'Registrations are currently closed by tournament administrators.'
        );
      }

      const counterRef = doc(db, 'counters', gameSlug);
      const teamLockRef = doc(db, 'unique_locks', teamLockKey);
      const txLockRef = doc(db, 'unique_locks', txLockKey);

      const [counterSnap, teamLockSnap, txLockSnap, uidSnaps, rollSnaps] = await Promise.all([
        tx.get(counterRef),
        tx.get(teamLockRef),
        tx.get(txLockRef),
        Promise.all(uidLockEntries.map((e) => tx.get(doc(db, 'unique_locks', e.key)))),
        Promise.all(rollLockEntries.map((e) => tx.get(doc(db, 'unique_locks', e.key)))),
      ]);

      if (teamLockSnap.exists()) {
        throw new ValidationError(
          `Team name "${cleanTeamName}" is already registered in ${gameConfig.name}.`
        );
      }
      if (txLockSnap.exists()) {
        throw new ValidationError(
          `Payment UTR / Transaction ID "${cleanTx}" has already been submitted.`
        );
      }
      for (let i = 0; i < uidSnaps.length; i++) {
        if (uidSnaps[i].exists()) {
          throw new ValidationError(
            `${gameConfig.uidLabel} "${uidLockEntries[i].uid}" is already registered in ${gameConfig.name}.`
          );
        }
      }
      for (let i = 0; i < rollSnaps.length; i++) {
        if (rollSnaps[i].exists()) {
          throw new ValidationError(
            `College Roll No. "${rollLockEntries[i].rollNo}" is already registered in ${gameConfig.name}.`
          );
        }
      }

      const seq = counterSnap.exists() ? Number(counterSnap.data().nextSeq) || 1 : 1;
      if (seq > gameConfig.maxTeams) {
        throw new ValidationError(
          `All ${gameConfig.maxTeams} squad slots for ${gameConfig.name} are currently full.`
        );
      }

      const regId = `${gameConfig.shortCode}${String(seq).padStart(3, '0')}`;
      const numericId = makeNumericId(regId);
      const lookupHash = await computeStatusLookupHash(regId, cleanPhone);

      const playersPayload = input.players.map((p, idx) => ({
        slot: idx + 1,
        fullName: p.fullName.trim().slice(0, 80),
        rollNo: p.rollNo.trim().toUpperCase().slice(0, 30),
        inGameName: p.inGameName.trim().slice(0, 40),
        gameUid: p.gameUid.trim().slice(0, 30),
        phone: idx === 0 ? cleanPhone : '',
      }));

      const playersSummary = playersPayload.map((p) => ({
        slot: p.slot,
        inGameName: p.inGameName,
        gameUid: p.gameUid,
      }));

      const nowTs = serverTimestamp();

      // Write counter
      if (counterSnap.exists()) {
        tx.update(counterRef, {
          nextSeq: seq + 1,
          lastRegId: regId,
          updatedAt: nowTs,
        });
      } else {
        tx.set(counterRef, {
          game: gameSlug,
          nextSeq: 2,
          lastRegId: regId,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      }

      // Write private registration doc
      tx.set(doc(db, 'registrations', regId), {
        registrationId: regId,
        numericId,
        game: gameSlug,
        gameName: gameConfig.name.slice(0, 50),
        teamName: cleanTeamName,
        captainName: input.captainName.trim().slice(0, 80),
        captainEmail: cleanEmail.slice(0, 120),
        captainPhone: cleanPhone,
        college: input.college.trim().slice(0, 120),
        department: input.department.trim().slice(0, 80),
        semester: input.semester.trim().slice(0, 30),
        players: playersPayload,
        customResponses: sanitizedCustomResponses,
        agreements: {
          rules: true,
          eligibility: true,
          refundPolicy: true,
          accuracy: true,
        },
        entryFee: gameConfig.entryFee,
        transactionId: cleanTx,
        paymentDate: input.paymentDate.slice(0, 30),
        hasScreenshot: Boolean(compressedScreenshot),
        paymentStatus: 'under_verification',
        registrationStatus: 'pending_approval',
        groupId: '',
        matchIdLabel: '',
        adminNote: '',
        verifiedByName: '',
        verificationDate: '',
        lookupHash,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // Write zero-PII public team projection
      tx.set(doc(db, 'public_teams', regId), {
        registrationId: regId,
        numericId,
        game: gameSlug,
        gameName: gameConfig.name.slice(0, 50),
        teamName: cleanTeamName,
        college: input.college.trim().slice(0, 120),
        entryFee: gameConfig.entryFee,
        paymentStatus: 'under_verification',
        registrationStatus: 'pending_approval',
        groupId: '',
        matchIdLabel: '',
        matchesPlayed: 0,
        placementPoints: 0,
        killPoints: 0,
        totalPoints: 0,
        kills: 0,
        wins: 0,
        bestPlacement: null,
        playersSummary,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // Write zero-PII hashed status lookup doc
      tx.set(doc(db, 'status_lookups', lookupHash), {
        registrationId: regId,
        game: gameSlug,
        gameName: gameConfig.name.slice(0, 50),
        teamName: cleanTeamName,
        captainName: input.captainName.trim().slice(0, 80),
        college: input.college.trim().slice(0, 120),
        department: input.department.trim().slice(0, 80),
        semester: input.semester.trim().slice(0, 30),
        customResponses: sanitizedCustomResponses,
        paymentStatus: 'under_verification',
        registrationStatus: 'pending_approval',
        groupId: '',
        matchIdLabel: '',
        playersSummary,
        paymentSummary: {
          status: 'under_verification',
          paymentDate: input.paymentDate.slice(0, 30),
          verificationDate: '',
          note: '',
        },
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      // Write uniqueness locks
      tx.set(teamLockRef, {
        lockType: 'team',
        game: gameSlug,
        regId,
        createdAt: nowTs,
      });
      tx.set(txLockRef, {
        lockType: 'tx',
        game: gameSlug,
        regId,
        createdAt: nowTs,
      });
      for (const e of uidLockEntries) {
        tx.set(doc(db, 'unique_locks', e.key), {
          lockType: 'uid',
          game: gameSlug,
          regId,
          createdAt: nowTs,
        });
      }
      for (const e of rollLockEntries) {
        tx.set(doc(db, 'unique_locks', e.key), {
          lockType: 'roll',
          game: gameSlug,
          regId,
          createdAt: nowTs,
        });
      }

      if (compressedScreenshot) {
        tx.set(doc(db, 'payment_screenshots', regId), {
          registrationId: regId,
          mimeType: compressedScreenshot.mimeType,
          dataUrl: compressedScreenshot.dataUrl,
          createdAt: nowTs,
        });
      }

      return {
        registrationId: regId,
        game: gameSlug,
        gameName: gameConfig.name,
        teamSize: gameConfig.teamSize,
        teamName: cleanTeamName,
        captainName: input.captainName.trim(),
        captainEmail: cleanEmail,
        college: input.college.trim(),
        department: input.department.trim(),
        semester: input.semester.trim(),
        entryFee: gameConfig.entryFee,
        paymentStatus: 'under_verification' as const,
        registrationStatus: 'pending_approval' as const,
        createdAt: new Date().toISOString(),
        emailSent: false,
      };
    });

    return receipt;
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    handleFirestoreError(err, OperationType.WRITE, 'registrations');
  }
}

export async function lookupRegistrationStatus(
  registrationId: string,
  captainPhone: string
): Promise<StatusLookupResult> {
  const cleanRegId = registrationId.trim().toUpperCase();
  const cleanPhone = normalizeIndianPhone(captainPhone);
  if (!cleanRegId || !/^[6-9]\d{9}$/.test(cleanPhone)) {
    throw new ValidationError(
      'Enter a valid Registration ID and 10-digit captain mobile number.'
    );
  }

  const lookupHash = await computeStatusLookupHash(cleanRegId, cleanPhone);

  let data: Record<string, any>;
  try {
    const snap = await getDoc(doc(db, 'status_lookups', lookupHash));
    if (!snap.exists()) {
      throw new ValidationError(
        'No registration found matching that Registration ID and captain mobile number.'
      );
    }
    data = snap.data();
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    handleFirestoreError(err, OperationType.GET, `status_lookups/${lookupHash}`);
  }

  let teamMatches: StatusLookupResult['matches'] = [];
  if (data.registrationStatus === 'approved') {
    try {
      const mQ = query(
        collection(db, 'matches'),
        where('isPublished', '==', true),
        where('game', '==', String(data.game)),
        limit(50)
      );
      const mSnap = await getDocs(mQ);
      teamMatches = mSnap.docs
        .map((d) => d.data())
        .filter((m) => {
          const teams = Array.isArray(m.participatingTeams) ? m.participatingTeams : [];
          return (
            (data.groupId && m.groupId === data.groupId) ||
            teams.includes(cleanRegId)
          );
        })
        .map((m) => ({
          id: Number(m.id) || 0,
          matchNumber: Number(m.matchNumber) || 1,
          groupId: String(m.groupId || ''),
          matchDate: String(m.matchDate || ''),
          matchTime: String(m.matchTime || ''),
          instructions: String(m.instructions || ''),
          status: (m.status || 'upcoming') as MatchScheduleItem['status'],
          isPublished: Boolean(m.isPublished),
        }))
        .sort((a, b) => a.matchNumber - b.matchNumber);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'matches');
    }
  }

  return {
    registrationId: String(data.registrationId),
    game: String(data.game),
    gameName: String(data.gameName || ''),
    teamName: String(data.teamName),
    captainName: String(data.captainName),
    college: String(data.college),
    department: String(data.department),
    semester: String(data.semester),
    customResponses: (data.customResponses || {}) as Record<string, string>,
    paymentStatus: data.paymentStatus,
    registrationStatus: data.registrationStatus,
    groupId: String(data.groupId || ''),
    matchIdLabel: String(data.matchIdLabel || ''),
    createdAt: toIsoString(data.createdAt) || new Date().toISOString(),
    players: Array.isArray(data.playersSummary) ? data.playersSummary : [],
    paymentSummary: data.paymentSummary || null,
    matches: teamMatches,
  };
}

export async function submitSupportMessage(input: {
  name: string;
  email: string;
  registrationId: string;
  subject: string;
  message: string;
}): Promise<{ success: boolean; message: string }> {
  const id = Date.now();
  const docId = String(id);
  const nowTs = serverTimestamp();

  try {
    await setDoc(doc(db, 'support_messages', docId), {
      id,
      name: input.name.trim().slice(0, 80),
      email: input.email.trim().toLowerCase().slice(0, 120),
      registration_id: input.registrationId.trim().toUpperCase().slice(0, 20),
      subject: input.subject.trim().slice(0, 140),
      message: input.message.trim().slice(0, 2000),
      status: 'open',
      createdAt: nowTs,
      updatedAt: nowTs,
    });
    return {
      success: true,
      message: `Inquiry received! Your message is saved and visible to Super Admin (${SUPER_ADMIN_EMAIL}) in the Admin Dashboard.`,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `support_messages/${docId}`);
  }
}

// ==================================================
// ADMIN BOOTSTRAP & OPERATIONS
// ==================================================

async function writeAuditLog(
  action: string,
  targetType: string,
  targetId: string,
  details: string
) {
  const user = auth.currentUser;
  if (!user) return;
  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await setDoc(doc(db, 'audit_logs', logId), {
    adminUid: user.uid,
    adminName: (user.displayName || user.email || 'Super Admin').slice(0, 80),
    action: action.slice(0, 80),
    targetType: targetType.slice(0, 40),
    targetId: targetId.slice(0, 80),
    details: details.slice(0, 400),
    createdAt: serverTimestamp(),
  });
}

export async function ensureAdminSeeded(user: {
  uid: string;
  email: string;
  displayName: string | null;
}): Promise<void> {
  const nowTs = serverTimestamp();

  try {
    const adminRef = doc(db, 'admins', user.uid);
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists()) {
      await setDoc(adminRef, {
        uid: user.uid,
        email: user.email,
        name: (user.displayName || 'Shivam Kumar').slice(0, 80),
        role: 'super_admin',
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${user.uid}`);
  }

  try {
    const settingsRef = doc(db, 'settings', 'public');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(settingsRef, {
        ...DEFAULT_SETTINGS_DATA,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      for (const g of DEFAULT_GAMES_LIST) {
        batch.set(doc(db, 'games', g.slug), {
          ...g,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
        const rule = DEFAULT_SCORING_RULES[g.slug];
        batch.set(doc(db, 'scoring_rules', g.slug), {
          ...rule,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
        for (const pos of ['winner', 'runner_up'] as const) {
          const pid = makeNumericId(`${g.slug}__${pos}`);
          batch.set(doc(db, 'payouts', `${g.slug}__${pos}`), {
            id: pid,
            game: g.slug,
            position: pos,
            teamId: null,
            registrationId: null,
            teamName: null,
            prizeAmount: 0,
            paymentReference: '',
            paymentDate: '',
            status: 'pending',
            verifiedByName: '',
            createdAt: nowTs,
            updatedAt: nowTs,
          });
          batch.set(doc(db, 'public_winners', `${g.slug}__${pos}`), {
            game: g.slug,
            position: pos,
            prizeAmount: 0,
            status: 'pending',
            teamName: null,
            registrationId: null,
            createdAt: nowTs,
            updatedAt: nowTs,
          });
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/public');
  }
}

export interface AdminBundleData {
  stats: AdminOverviewStats;
  auditLogs: AuditLogRecord[];
  teams: AdminTeamRecord[];
  payments: AdminPaymentRecord[];
  matches: MatchScheduleItem[];
  results: AdminResultRecord[];
  payouts: AdminPayoutRecord[];
  adminSettings: SettingsDocData & { qrImageUrl: string };
  games: GameConfig[];
  scoringRules: ScoringRule[];
  supportMessages: SupportMessageRecord[];
}

export async function loadAdminDashboardBundle(): Promise<AdminBundleData> {
  try {
    const [
      settingsSnap,
      gamesSnap,
      regsSnap,
      matchesSnap,
      resultsSnap,
      payoutsSnap,
      rulesSnap,
      supportSnap,
      logsSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'settings', 'public')),
      getDocs(query(collection(db, 'games'), limit(30))),
      getDocs(query(collection(db, 'registrations'), limit(300))),
      getDocs(query(collection(db, 'matches'), limit(100))),
      getDocs(query(collection(db, 'results'), limit(300))),
      getDocs(query(collection(db, 'payouts'), limit(30))),
      getDocs(query(collection(db, 'scoring_rules'), limit(30))),
      getDocs(query(collection(db, 'support_messages'), limit(100))),
      getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(40))),
    ]);

    const settingsDoc: SettingsDocData = settingsSnap.exists()
      ? sanitizeSettingsForDoc({
          ...DEFAULT_SETTINGS_DATA,
          ...(settingsSnap.data() as Partial<SettingsDocData>),
        })
      : { ...DEFAULT_SETTINGS_DATA };

    let qrImageUrl = '';
    if (settingsDoc.hasCustomQr) {
      const qrSnap = await getDoc(doc(db, 'public_assets', 'payment_qr'));
      if (qrSnap.exists()) {
        qrImageUrl = String(qrSnap.data().dataUrl || '');
      }
    }

    const games: GameConfig[] = gamesSnap.docs
      .map((d) => d.data() as GameConfig)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

    const teams: AdminTeamRecord[] = regsSnap.docs
      .map((d) => {
        const r = d.data();
        const numId = Number(r.numericId) || makeNumericId(d.id);
        return {
          id: numId,
          registrationId: String(r.registrationId || d.id),
          game: String(r.game),
          teamName: String(r.teamName || ''),
          captainName: String(r.captainName || ''),
          captainEmail: String(r.captainEmail || ''),
          captainPhone: String(r.captainPhone || ''),
          college: String(r.college || ''),
          department: String(r.department || ''),
          semester: String(r.semester || ''),
          customResponses: (r.customResponses || {}) as Record<string, string>,
          paymentStatus: r.paymentStatus,
          registrationStatus: r.registrationStatus,
          groupId: String(r.groupId || ''),
          matchIdLabel: String(r.matchIdLabel || ''),
          createdAt: toIsoString(r.createdAt),
          updatedAt: toIsoString(r.updatedAt),
          players: Array.isArray(r.players) ? r.players : [],
          latestPayment: r.transactionId
            ? {
                id: numId,
                amount: Number(r.entryFee) || settingsDoc.entryFee,
                transactionId: String(r.transactionId),
                paymentDate: String(r.paymentDate || ''),
                hasScreenshot: Boolean(r.hasScreenshot),
                status: r.paymentStatus,
                verifiedByName: String(r.verifiedByName || ''),
                verificationDate: String(r.verificationDate || ''),
                adminNote: String(r.adminNote || ''),
              }
            : null,
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const payments: AdminPaymentRecord[] = teams
      .filter((t) => Boolean(t.latestPayment))
      .map((t) => ({
        id: t.id,
        teamId: t.id,
        registrationId: t.registrationId,
        teamName: t.teamName,
        game: t.game,
        captainName: t.captainName,
        registrationStatus: t.registrationStatus,
        amount: t.latestPayment!.amount,
        transactionId: t.latestPayment!.transactionId,
        paymentDate: t.latestPayment!.paymentDate,
        hasScreenshot: t.latestPayment!.hasScreenshot,
        status: t.latestPayment!.status,
        verifiedByName: t.latestPayment!.verifiedByName,
        verificationDate: t.latestPayment!.verificationDate,
        adminNote: t.latestPayment!.adminNote,
        createdAt: t.createdAt,
      }));

    const matches: MatchScheduleItem[] = matchesSnap.docs
      .map((d) => {
        const m = d.data();
        return {
          id: Number(m.id) || Number(d.id) || 0,
          game: String(m.game),
          matchNumber: Number(m.matchNumber) || 1,
          groupId: String(m.groupId || ''),
          participatingTeams: Array.isArray(m.participatingTeams)
            ? m.participatingTeams.map(String)
            : [],
          matchDate: String(m.matchDate || ''),
          matchTime: String(m.matchTime || ''),
          instructions: String(m.instructions || ''),
          status: (m.status || 'upcoming') as MatchScheduleItem['status'],
          isPublished: Boolean(m.isPublished),
        };
      })
      .sort((a, b) => a.matchNumber - b.matchNumber);

    const results: AdminResultRecord[] = resultsSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: Number(r.id) || makeNumericId(d.id),
          matchId: Number(r.matchId) || 0,
          matchNumber: Number(r.matchNumber) || 1,
          groupId: String(r.groupId || ''),
          game: String(r.game),
          teamId: Number(r.teamId) || 0,
          registrationId: String(r.registrationId || ''),
          teamName: String(r.teamName || ''),
          placement: Number(r.placement) || 1,
          kills: Number(r.kills) || 0,
          placementPoints: Number(r.placementPoints) || 0,
          killPoints: Number(r.killPoints) || 0,
          totalPoints: Number(r.totalPoints) || 0,
          verifiedByName: String(r.verifiedByName || ''),
          updatedAt: toIsoString(r.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const payouts: AdminPayoutRecord[] = payoutsSnap.docs
      .map((d) => {
        const p = d.data();
        return {
          id: Number(p.id) || makeNumericId(d.id),
          game: String(p.game),
          position: (p.position === 'runner_up' ? 'runner_up' : 'winner') as AdminPayoutRecord['position'],
          teamId: p.teamId ? Number(p.teamId) : null,
          registrationId: p.registrationId ? String(p.registrationId) : null,
          teamName: p.teamName ? String(p.teamName) : null,
          prizeAmount: Number(p.prizeAmount) || 0,
          paymentReference: String(p.paymentReference || ''),
          paymentDate: String(p.paymentDate || ''),
          status: (p.status === 'confirmed_paid' ? 'confirmed_paid' : 'pending') as AdminPayoutRecord['status'],
          verifiedByName: String(p.verifiedByName || ''),
          updatedAt: toIsoString(p.updatedAt),
        };
      })
      .sort((a, b) => a.game.localeCompare(b.game) || a.position.localeCompare(b.position));

    const scoringRules: ScoringRule[] = rulesSnap.docs.map((d) => {
      const r = d.data();
      return {
        game: String(r.game || d.id),
        killPointValue: Number(r.killPointValue) || 1,
        placementPoints: (r.placementPoints || {}) as Record<string, number>,
        tieBreakerRule: String(r.tieBreakerRule || ''),
      };
    });

    const supportMessages: SupportMessageRecord[] = supportSnap.docs
      .map((d) => {
        const s = d.data();
        return {
          id: Number(s.id) || Number(d.id) || 0,
          name: String(s.name || ''),
          email: String(s.email || ''),
          registration_id: String(s.registration_id || ''),
          subject: String(s.subject || ''),
          message: String(s.message || ''),
          status: (s.status === 'resolved' ? 'resolved' : 'open') as SupportMessageRecord['status'],
          created_at: toIsoString(s.createdAt),
        };
      })
      .sort((a, b) => b.id - a.id);

    const auditLogs: AuditLogRecord[] = logsSnap.docs.map((d, idx) => {
      const l = d.data();
      return {
        id: idx + 1,
        admin_id: 1,
        admin_name: String(l.adminName || 'Super Admin'),
        action: String(l.action || ''),
        target_type: String(l.targetType || ''),
        target_id: String(l.targetId || ''),
        details: String(l.details || ''),
        created_at: toIsoString(l.createdAt),
      };
    });

    // Overview KPIs
    const countsByGame: Record<string, number> = {};
    for (const g of games) countsByGame[g.slug] = 0;

    let pendingPayments = 0;
    let verifiedPayments = 0;
    let approvedTeams = 0;
    let rejectedRegistrations = 0;
    let totalCollectedAmount = 0;

    for (const t of teams) {
      countsByGame[t.game] = (countsByGame[t.game] ?? 0) + 1;
      if (t.paymentStatus === 'under_verification' || t.paymentStatus === 'payment_submitted') {
        pendingPayments += 1;
      }
      if (t.paymentStatus === 'payment_verified') {
        verifiedPayments += 1;
        totalCollectedAmount += t.latestPayment?.amount ?? settingsDoc.entryFee;
      }
      if (t.registrationStatus === 'approved') {
        approvedTeams += 1;
      }
      if (t.registrationStatus === 'rejected' || t.registrationStatus === 'disqualified') {
        rejectedRegistrations += 1;
      }
    }

    const prizePoolAllocation = Math.round(totalCollectedAmount * 0.6);

    return {
      stats: {
        totalTeams: teams.length,
        freefireRegistrations: countsByGame.freefire ?? 0,
        bgmiRegistrations: countsByGame.bgmi ?? 0,
        countsByGame,
        pendingPayments,
        verifiedPayments,
        approvedTeams,
        rejectedRegistrations,
        totalCollectedAmount,
        prizePoolAllocation,
      },
      auditLogs,
      teams,
      payments,
      matches,
      results,
      payouts,
      adminSettings: {
        ...settingsDoc,
        qrImageUrl,
      },
      games,
      scoringRules,
      supportMessages,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_bundle');
  }
}

export async function adminFetchPaymentScreenshot(registrationId: string): Promise<string> {
  try {
    const snap = await getDoc(doc(db, 'payment_screenshots', registrationId));
    if (!snap.exists()) {
      throw new ValidationError('Payment screenshot was not uploaded or not found.');
    }
    return String(snap.data().dataUrl || '');
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    handleFirestoreError(err, OperationType.GET, `payment_screenshots/${registrationId}`);
  }
}

async function updateTeamAndLookups(
  registrationId: string,
  updates: {
    registrationStatus?: AdminTeamRecord['registrationStatus'];
    paymentStatus?: AdminTeamRecord['paymentStatus'];
    groupId?: string;
    matchIdLabel?: string;
    adminNote?: string;
    verifiedByName?: string;
    verificationDate?: string;
  },
  auditAction: string,
  auditDetails: string
) {
  try {
    const regRef = doc(db, 'registrations', registrationId);
    const regSnap = await getDoc(regRef);
    if (!regSnap.exists()) {
      throw new ValidationError(`Registration ${registrationId} not found.`);
    }
    const existing = regSnap.data();
    const lookupHash = String(existing.lookupHash || '');
    const nowTs = serverTimestamp();

    const nextRegStatus = updates.registrationStatus ?? existing.registrationStatus;
    const nextPayStatus = updates.paymentStatus ?? existing.paymentStatus;
    const nextGroupId = updates.groupId !== undefined ? updates.groupId.trim().slice(0, 40) : existing.groupId;
    const nextMatchLabel =
      updates.matchIdLabel !== undefined
        ? updates.matchIdLabel.trim().slice(0, 40)
        : existing.matchIdLabel;
    const nextNote =
      updates.adminNote !== undefined ? updates.adminNote.trim().slice(0, 300) : existing.adminNote;
    const nextVerifier =
      updates.verifiedByName !== undefined ? updates.verifiedByName.slice(0, 80) : existing.verifiedByName;
    const nextVerDate =
      updates.verificationDate !== undefined
        ? updates.verificationDate.slice(0, 40)
        : existing.verificationDate;

    const batch = writeBatch(db);
    batch.update(regRef, {
      registrationStatus: nextRegStatus,
      paymentStatus: nextPayStatus,
      groupId: nextGroupId,
      matchIdLabel: nextMatchLabel,
      adminNote: nextNote,
      verifiedByName: nextVerifier,
      verificationDate: nextVerDate,
      updatedAt: nowTs,
    });

    batch.update(doc(db, 'public_teams', registrationId), {
      registrationStatus: nextRegStatus,
      paymentStatus: nextPayStatus,
      groupId: nextGroupId,
      matchIdLabel: nextMatchLabel,
      updatedAt: nowTs,
    });

    if (lookupHash) {
      batch.update(doc(db, 'status_lookups', lookupHash), {
        registrationStatus: nextRegStatus,
        paymentStatus: nextPayStatus,
        groupId: nextGroupId,
        matchIdLabel: nextMatchLabel,
        paymentSummary: {
          status: nextPayStatus,
          paymentDate: String(existing.paymentDate || ''),
          verificationDate: nextVerDate,
          note: nextNote,
        },
        updatedAt: nowTs,
      });
    }

    await batch.commit();
    await writeAuditLog(auditAction, 'registration', registrationId, auditDetails);
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `registrations/${registrationId}`);
  }
}

export async function adminApproveRegistration(registrationId: string) {
  const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin';
  await updateTeamAndLookups(
    registrationId,
    {
      registrationStatus: 'approved',
      verifiedByName: adminName,
      verificationDate: new Date().toISOString().slice(0, 10),
    },
    'APPROVE_TEAM',
    `Approved squad ${registrationId}`
  );
}

export async function adminRejectRegistration(registrationId: string, reason: string) {
  const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin';
  await updateTeamAndLookups(
    registrationId,
    {
      registrationStatus: 'rejected',
      adminNote: reason,
      verifiedByName: adminName,
      verificationDate: new Date().toISOString().slice(0, 10),
    },
    'REJECT_TEAM',
    `Rejected squad ${registrationId}: ${reason}`
  );
}

export async function adminUpdateTeamGroupOrStatus(
  registrationId: string,
  payload: { groupId?: string; matchIdLabel?: string; registrationStatus?: AdminTeamRecord['registrationStatus'] }
) {
  const action =
    payload.registrationStatus === 'disqualified' ? 'DISQUALIFY_TEAM' : 'UPDATE_TEAM_GROUP';
  const details =
    payload.registrationStatus === 'disqualified'
      ? `Disqualified squad ${registrationId}`
      : `Updated group (${payload.groupId || '—'}) / match (${payload.matchIdLabel || '—'}) for ${registrationId}`;
  await updateTeamAndLookups(registrationId, payload, action, details);
}

export async function adminVerifyPayment(registrationId: string, adminNote: string) {
  const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin';
  await updateTeamAndLookups(
    registrationId,
    {
      paymentStatus: 'payment_verified',
      adminNote,
      verifiedByName: adminName,
      verificationDate: new Date().toISOString().slice(0, 10),
    },
    'VERIFY_PAYMENT',
    `Verified payment for ${registrationId}`
  );
}

export async function adminRejectPayment(registrationId: string, adminNote: string) {
  const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin';
  await updateTeamAndLookups(
    registrationId,
    {
      paymentStatus: 'payment_rejected',
      adminNote,
      verifiedByName: adminName,
      verificationDate: new Date().toISOString().slice(0, 10),
    },
    'REJECT_PAYMENT',
    `Rejected payment for ${registrationId}: ${adminNote}`
  );
}

export async function adminCreateMatch(payload: {
  game: GameKey;
  matchNumber: number;
  groupId: string;
  participatingTeams: string[];
  matchDate: string;
  matchTime: string;
  instructions: string;
  status: MatchScheduleItem['status'];
  isPublished: boolean;
}) {
  const id = Date.now();
  const docId = String(id);
  const nowTs = serverTimestamp();

  try {
    await setDoc(doc(db, 'matches', docId), {
      id,
      game: payload.game.trim().toLowerCase(),
      matchNumber: Math.max(1, Number(payload.matchNumber) || 1),
      groupId: payload.groupId.trim().slice(0, 40),
      participatingTeams: payload.participatingTeams.slice(0, 32),
      matchDate: payload.matchDate.trim().slice(0, 30),
      matchTime: payload.matchTime.trim().slice(0, 30),
      instructions: payload.instructions.trim().slice(0, 400),
      status: payload.status,
      isPublished: Boolean(payload.isPublished),
      createdAt: nowTs,
      updatedAt: nowTs,
    });
    await writeAuditLog(
      'CREATE_MATCH',
      'match',
      docId,
      `Scheduled ${payload.game.toUpperCase()} Match #${payload.matchNumber} (${payload.groupId})`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `matches/${docId}`);
  }
}

export async function adminUpdateMatchStatus(
  matchId: number,
  status: MatchScheduleItem['status']
) {
  const docId = String(matchId);
  try {
    await updateDoc(doc(db, 'matches', docId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog('UPDATE_MATCH', 'match', docId, `Changed match status to ${status}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${docId}`);
  }
}

export async function adminDeleteMatch(matchId: number) {
  const docId = String(matchId);
  try {
    await deleteDoc(doc(db, 'matches', docId));
    await writeAuditLog('DELETE_MATCH', 'match', docId, `Deleted match ${docId}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `matches/${docId}`);
  }
}

export async function adminRecordMatchScore(payload: {
  match: MatchScheduleItem;
  team: AdminTeamRecord;
  placement: number;
  kills: number;
  scoringRule?: ScoringRule;
}) {
  const { match, team, placement, kills, scoringRule } = payload;
  const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin';
  const killMultiplier = scoringRule?.killPointValue ?? 1;
  const placeTable = scoringRule?.placementPoints ?? DEFAULT_PLACEMENT_POINTS;
  const placementPoints = Number(placeTable[String(placement)] ?? 0);
  const killPoints = kills * killMultiplier;
  const totalPoints = placementPoints + killPoints;

  const resultDocId = `${match.id}__${team.registrationId}`;
  const resultNumericId = makeNumericId(resultDocId);
  const nowTs = serverTimestamp();

  try {
    const resultRef = doc(db, 'results', resultDocId);
    const existingResult = await getDoc(resultRef);

    await setDoc(resultRef, {
      id: resultNumericId,
      matchId: match.id,
      matchNumber: match.matchNumber,
      groupId: match.groupId,
      game: match.game,
      teamId: team.id,
      registrationId: team.registrationId,
      teamName: team.teamName,
      placement,
      kills,
      placementPoints,
      killPoints,
      totalPoints,
      verifiedByName: adminName,
      createdAt: existingResult.exists() ? existingResult.data().createdAt : nowTs,
      updatedAt: nowTs,
    });

    // Recompute aggregate team standings from all recorded results for this team
    const teamResultsSnap = await getDocs(
      query(
        collection(db, 'results'),
        where('registrationId', '==', team.registrationId),
        limit(100)
      )
    );
    let matchesPlayed = 0;
    let sumPlace = 0;
    let sumKillPts = 0;
    let sumTotal = 0;
    let sumKills = 0;
    let wins = 0;
    let bestPlacement: number | null = null;

    for (const d of teamResultsSnap.docs) {
      const r = d.data();
      matchesPlayed += 1;
      sumPlace += Number(r.placementPoints) || 0;
      sumKillPts += Number(r.killPoints) || 0;
      sumTotal += Number(r.totalPoints) || 0;
      sumKills += Number(r.kills) || 0;
      const rank = Number(r.placement) || 99;
      if (rank === 1) wins += 1;
      if (bestPlacement === null || rank < bestPlacement) bestPlacement = rank;
    }

    await updateDoc(doc(db, 'public_teams', team.registrationId), {
      matchesPlayed,
      placementPoints: sumPlace,
      killPoints: sumKillPts,
      totalPoints: sumTotal,
      kills: sumKills,
      wins,
      bestPlacement,
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog(
      'RECORD_SCORE',
      'result',
      resultDocId,
      `Recorded M#${match.matchNumber} score for ${team.registrationId}: Rank #${placement}, ${kills} kills (${totalPoints} pts)`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `results/${resultDocId}`);
  }
}

export async function adminSavePayout(
  payout: AdminPayoutRecord,
  draft: {
    teamId: string;
    prizeAmount: number;
    paymentReference: string;
    paymentDate: string;
    status: 'pending' | 'confirmed_paid';
  },
  selectedTeam: AdminTeamRecord | null
) {
  const adminName = auth.currentUser?.displayName || auth.currentUser?.email || 'Super Admin';
  const docId = `${payout.game}__${payout.position}`;
  const nowTs = serverTimestamp();

  try {
    const payoutRef = doc(db, 'payouts', docId);
    const existingSnap = await getDoc(payoutRef);
    const createdAtVal = existingSnap.exists() ? existingSnap.data().createdAt : nowTs;

    const batch = writeBatch(db);
    batch.set(payoutRef, {
      id: payout.id,
      game: payout.game,
      position: payout.position,
      teamId: selectedTeam ? selectedTeam.id : null,
      registrationId: selectedTeam ? selectedTeam.registrationId : null,
      teamName: selectedTeam ? selectedTeam.teamName : null,
      prizeAmount: Math.max(0, Number(draft.prizeAmount) || 0),
      paymentReference: draft.paymentReference.trim().slice(0, 80),
      paymentDate: draft.paymentDate.trim().slice(0, 30),
      status: draft.status,
      verifiedByName: adminName,
      createdAt: createdAtVal,
      updatedAt: nowTs,
    });

    const winnerRef = doc(db, 'public_winners', docId);
    const existingWinner = await getDoc(winnerRef);
    batch.set(winnerRef, {
      game: payout.game,
      position: payout.position,
      prizeAmount: Math.max(0, Number(draft.prizeAmount) || 0),
      status: draft.status,
      teamName: selectedTeam ? selectedTeam.teamName : null,
      registrationId: selectedTeam ? selectedTeam.registrationId : null,
      createdAt: existingWinner.exists() ? existingWinner.data().createdAt : nowTs,
      updatedAt: nowTs,
    });

    await batch.commit();
    await writeAuditLog(
      'UPDATE_PAYOUT',
      'payout',
      docId,
      `Updated ${payout.game.toUpperCase()} ${payout.position}: ${selectedTeam?.registrationId || 'TBD'} (₹${draft.prizeAmount})`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payouts/${docId}`);
  }
}

export async function adminSaveGameConfig(
  payload: {
    slug: string;
    name: string;
    shortCode: string;
    subtitle: string;
    teamSize: number;
    entryFee: number;
    maxTeams: number;
    uidLabel: string;
    uidPattern: string;
    uidHint: string;
    requireRollNo: boolean;
    isActive: boolean;
    customFields: CustomFormField[];
  },
  isEdit: boolean,
  existingSortOrder?: number
) {
  const slug = payload.slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{1,29}$/.test(slug)) {
    throw new ValidationError(
      'Game slug must be 2–30 lowercase letters, numbers, hyphens, or underscores.'
    );
  }
  const shortCode = payload.shortCode.trim().toUpperCase();
  if (!/^[A-Z]{2,4}$/.test(shortCode)) {
    throw new ValidationError('Registration ID prefix must be 2–4 uppercase letters.');
  }

  const nowTs = serverTimestamp();
  const gameRef = doc(db, 'games', slug);

  try {
    const existingSnap = await getDoc(gameRef);
    if (!isEdit && existingSnap.exists()) {
      throw new ValidationError(`A game with slug "${slug}" already exists.`);
    }

    const batch = writeBatch(db);
    batch.set(gameRef, {
      slug,
      name: payload.name.trim().slice(0, 50),
      shortCode,
      subtitle: payload.subtitle.trim().slice(0, 80),
      teamSize: Math.max(1, Math.min(10, Number(payload.teamSize) || 4)),
      entryFee: Math.max(0, Number(payload.entryFee) || 0),
      maxTeams: Math.max(4, Math.min(500, Number(payload.maxTeams) || 48)),
      uidLabel: payload.uidLabel.trim().slice(0, 40),
      uidPattern: payload.uidPattern.trim().slice(0, 120),
      uidHint: payload.uidHint.trim().slice(0, 80),
      requireRollNo: Boolean(payload.requireRollNo),
      customFields: payload.customFields.slice(0, 15),
      isActive: Boolean(payload.isActive),
      sortOrder: existingSnap.exists()
        ? Number(existingSnap.data().sortOrder) || 1
        : existingSortOrder ?? Math.floor(Date.now() % 1000),
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : nowTs,
      updatedAt: nowTs,
    });

    if (!isEdit) {
      batch.set(doc(db, 'scoring_rules', slug), {
        game: slug,
        killPointValue: 1,
        placementPoints: { ...DEFAULT_PLACEMENT_POINTS },
        tieBreakerRule:
          'Higher total placement points, then total wins, then total kills, then best single-match rank.',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      for (const pos of ['winner', 'runner_up'] as const) {
        const pid = makeNumericId(`${slug}__${pos}`);
        batch.set(doc(db, 'payouts', `${slug}__${pos}`), {
          id: pid,
          game: slug,
          position: pos,
          teamId: null,
          registrationId: null,
          teamName: null,
          prizeAmount: 0,
          paymentReference: '',
          paymentDate: '',
          status: 'pending',
          verifiedByName: '',
          createdAt: nowTs,
          updatedAt: nowTs,
        });
        batch.set(doc(db, 'public_winners', `${slug}__${pos}`), {
          game: slug,
          position: pos,
          prizeAmount: 0,
          status: 'pending',
          teamName: null,
          registrationId: null,
          createdAt: nowTs,
          updatedAt: nowTs,
        });
      }
    }

    await batch.commit();
    await writeAuditLog(
      isEdit ? 'UPDATE_GAME' : 'CREATE_GAME',
      'game',
      slug,
      `${isEdit ? 'Updated' : 'Created'} game ${payload.name} (${shortCode})`
    );
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    handleFirestoreError(err, OperationType.WRITE, `games/${slug}`);
  }
}

export async function adminToggleGameActive(game: GameConfig) {
  try {
    await updateDoc(doc(db, 'games', game.slug), {
      isActive: !game.isActive,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      'TOGGLE_GAME',
      'game',
      game.slug,
      `${game.name} set to ${!game.isActive ? 'Active' : 'Hidden'}`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `games/${game.slug}`);
  }
}

export async function adminDeleteGame(game: GameConfig) {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'games', game.slug));
    batch.delete(doc(db, 'scoring_rules', game.slug));
    batch.delete(doc(db, 'payouts', `${game.slug}__winner`));
    batch.delete(doc(db, 'payouts', `${game.slug}__runner_up`));
    batch.delete(doc(db, 'public_winners', `${game.slug}__winner`));
    batch.delete(doc(db, 'public_winners', `${game.slug}__runner_up`));
    await batch.commit();
    await writeAuditLog('DELETE_GAME', 'game', game.slug, `Deleted game ${game.name}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `games/${game.slug}`);
  }
}

export async function adminSaveSettings(input: Partial<SettingsDocData>) {
  const settingsRef = doc(db, 'settings', 'public');
  const nowTs = serverTimestamp();

  try {
    const snap = await getDoc(settingsRef);
    const currentData = snap.exists()
      ? (snap.data() as Partial<SettingsDocData>)
      : DEFAULT_SETTINGS_DATA;

    const merged = sanitizeSettingsForDoc({
      ...DEFAULT_SETTINGS_DATA,
      ...currentData,
      ...input,
      userCustomized: true,
    });

    await setDoc(settingsRef, {
      ...merged,
      createdAt: snap.exists() ? snap.data().createdAt : nowTs,
      updatedAt: nowTs,
    });

    await writeAuditLog(
      'UPDATE_SETTINGS',
      'settings',
      'public',
      `Saved settings (status=${merged.registrationStatus}, venue=${merged.venue})`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/public');
  }
}

export async function adminUploadPaymentQr(file: File) {
  const compressed = await compressImageToDataUrl(file, {
    maxWidth: 640,
    targetMaxBytes: 350_000,
    preferPng: true,
  });

  const nowTs = serverTimestamp();
  const qrUpdatedAt = new Date().toISOString();

  try {
    const assetRef = doc(db, 'public_assets', 'payment_qr');
    const settingsRef = doc(db, 'settings', 'public');
    const [assetSnap, settingsSnap] = await Promise.all([getDoc(assetRef), getDoc(settingsRef)]);

    const batch = writeBatch(db);
    batch.set(assetRef, {
      assetType: 'payment_qr',
      mimeType: compressed.mimeType,
      dataUrl: compressed.dataUrl,
      createdAt: assetSnap.exists() ? assetSnap.data().createdAt : nowTs,
      updatedAt: nowTs,
    });

    if (settingsSnap.exists()) {
      batch.update(settingsRef, {
        hasCustomQr: true,
        qrUpdatedAt,
        userCustomized: true,
        updatedAt: nowTs,
      });
    } else {
      batch.set(settingsRef, {
        ...DEFAULT_SETTINGS_DATA,
        hasCustomQr: true,
        qrUpdatedAt,
        userCustomized: true,
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    }

    await batch.commit();
    await writeAuditLog('UPLOAD_QR', 'public_assets', 'payment_qr', 'Updated custom payment QR code');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'public_assets/payment_qr');
  }
}

export async function adminResetPaymentQr() {
  const nowTs = serverTimestamp();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'public_assets', 'payment_qr'));
    batch.update(doc(db, 'settings', 'public'), {
      hasCustomQr: false,
      qrUpdatedAt: '',
      userCustomized: true,
      updatedAt: nowTs,
    });
    await batch.commit();
    await writeAuditLog('RESET_QR', 'public_assets', 'payment_qr', 'Reverted to built-in demo QR');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'public_assets/payment_qr');
  }
}

export async function adminToggleSupportStatus(msg: SupportMessageRecord) {
  const docId = String(msg.id);
  const nextStatus = msg.status === 'resolved' ? 'open' : 'resolved';
  try {
    await updateDoc(doc(db, 'support_messages', docId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(
      'SUPPORT_STATUS',
      'support',
      docId,
      `Marked inquiry #${docId} as ${nextStatus}`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_messages/${docId}`);
  }
}

export function exportTeamsToCsv(teams: AdminTeamRecord[], gameFilter: 'all' | GameKey) {
  const filtered =
    gameFilter === 'all' ? teams : teams.filter((t) => t.game === gameFilter);

  const escapeCsv = (val: unknown) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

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
    'Payment Status',
    'Registration Status',
    'Group',
    'UTR / Transaction ID',
    'Payment Date',
    'Players (Name | Roll No | IGN | UID)',
    'Custom Responses',
    'Created At',
  ];

  const rows = filtered.map((t) => [
    t.registrationId,
    t.game,
    t.teamName,
    t.captainName,
    t.captainEmail || '',
    t.captainPhone,
    t.college,
    t.department,
    t.semester,
    t.paymentStatus,
    t.registrationStatus,
    t.groupId || '',
    t.latestPayment?.transactionId || '',
    t.latestPayment?.paymentDate || '',
    t.players
      .map((p) => `${p.fullName} | ${p.rollNo || 'N/A'} | ${p.inGameName} | ${p.gameUid}`)
      .join(' ; '),
    t.customResponses
      ? Object.entries(t.customResponses)
          .map(([k, v]) => `${k}: ${v}`)
          .join(' ; ')
      : '',
    t.createdAt,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `cec-registrations-${gameFilter}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
