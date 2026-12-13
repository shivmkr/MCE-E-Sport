import { z } from 'zod';

export function sanitizeText(value: unknown, maxLen = 120): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function normalizePhone(value: unknown): string {
  if (typeof value !== 'string') return '';
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

const phoneRegex = /^[6-9]\d{9}$/;
const ffUidRegex = /^\d{8,12}$/;
const bgmiUidRegex = /^\d{9,12}$/;
const utrRegex = /^[A-Za-z0-9_-]{8,32}$/;

export function isValidGameUid(patternOrGame: string, uid: string): boolean {
  const clean = uid.trim();
  if (patternOrGame === 'freefire') return ffUidRegex.test(clean);
  if (patternOrGame === 'bgmi') return bgmiUidRegex.test(clean);
  try {
    const rx = new RegExp(patternOrGame);
    return rx.test(clean);
  } catch {
    return /^[A-Za-z0-9_#-]{3,32}$/.test(clean);
  }
}

export const customFieldSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9_]{2,40}$/, 'Field ID must use lowercase letters, numbers, or underscores'),
  label: z.string().trim().min(2, 'Field label is required').max(60),
  type: z.enum(['text', 'number', 'select']),
  required: z.boolean().default(false),
  placeholder: z.string().trim().max(80).optional().default(''),
  options: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
});

export const gameConfigSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,24}$/, 'Game slug must be 2–24 lowercase characters'),
  name: z.string().trim().min(2, 'Game name is required').max(50),
  shortCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2,4}$/, 'Prefix must be 2–4 uppercase letters (e.g., VL, CM)'),
  subtitle: z.string().trim().max(80).optional().default(''),
  teamSize: z.number().int().min(1).max(10),
  entryFee: z.number().int().min(0).max(10000),
  maxTeams: z.number().int().min(2).max(500),
  uidLabel: z.string().trim().min(2).max(40).default('Game UID / ID'),
  uidPattern: z.string().trim().min(1).max(120).default('^[A-Za-z0-9_#-]{3,30}$'),
  uidHint: z.string().trim().max(80).optional().default('Enter valid player in-game ID'),
  requireRollNo: z.boolean().default(true),
  isActive: z.boolean().default(true),
  customFields: z.array(customFieldSchema).max(12).optional().default([]),
});

export const playerSchema = z.object({
  fullName: z.string().trim().min(2, 'Player full name must be at least 2 characters').max(80),
  rollNo: z.string().trim().max(30).optional().default(''),
  inGameName: z.string().trim().min(2, 'In-game name must be at least 2 characters').max(40),
  gameUid: z.string().trim().min(2, 'Game UID is too short').max(40),
  phone: z.string().trim().optional().default(''),
});

export const registrationSchema = z.object({
  game: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,30}$/, 'Select a valid game'),
  teamName: z.string().trim().min(2, 'Team name must be at least 2 characters').max(50),
  captainName: z.string().trim().min(2, 'Captain name must be at least 2 characters').max(80),
  captainEmail: z.string().trim().email('Enter a valid team leader email address').max(120),
  captainPhone: z.string().trim().refine((val) => phoneRegex.test(normalizePhone(val)), {
    message: 'Enter a valid 10-digit Indian mobile number starting with 6–9',
  }),
  college: z.string().trim().min(2, 'College name is required').max(120),
  department: z.string().trim().min(1, 'Department is required').max(80),
  semester: z.string().trim().min(1, 'Semester is required').max(30),
  players: z.array(playerSchema).min(1, 'At least 1 player is required').max(10, 'Maximum 10 players allowed per squad'),
  customResponses: z.record(z.string(), z.string().max(300)).optional().default({}),
  agreements: z.object({
    rules: z.literal(true, { message: 'You must agree to the tournament rules' }),
    eligibility: z.literal(true, { message: 'You must confirm all players are eligible' }),
    refundPolicy: z.literal(true, { message: 'You must acknowledge the payment and refund policy' }),
    accuracy: z.literal(true, { message: 'You must confirm submitted details are accurate' }),
  }),
  transactionId: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine((val) => val === '' || utrRegex.test(val), {
      message: 'Transaction ID / UTR must be 8–32 alphanumeric characters',
    }),
  paymentDate: z.string().trim().max(32).optional().default(''),
});

export const paymentSubmitSchema = z.object({
  registrationId: z.string().trim().regex(/^[A-Z]{2,4}\d{3,}$/i, 'Invalid Registration ID format (e.g., FF001 or BG001)'),
  transactionId: z
    .string()
    .trim()
    .regex(utrRegex, 'Transaction ID / UTR must be 8–32 alphanumeric characters'),
  paymentDate: z.string().trim().min(8, 'Payment date is required').max(32),
});

export const supportMessageSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email('Valid email address is required').max(120),
  registrationId: z.string().trim().max(20).optional().default(''),
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10, 'Message must be at least 10 characters').max(1500),
});

export function detectImageMimeFromMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}
