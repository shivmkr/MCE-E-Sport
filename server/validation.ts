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

export function isValidGameUid(game: 'freefire' | 'bgmi', uid: string): boolean {
  const clean = uid.trim();
  return game === 'freefire' ? ffUidRegex.test(clean) : bgmiUidRegex.test(clean);
}

export const playerSchema = z.object({
  fullName: z.string().trim().min(2, 'Player full name must be at least 2 characters').max(80),
  rollNo: z.string().trim().min(2, 'Player college roll number is required').max(30),
  inGameName: z.string().trim().min(2, 'In-game name must be at least 2 characters').max(40),
  gameUid: z.string().trim().min(8, 'Game UID is too short').max(15),
  phone: z.string().trim().optional().default(''),
});

export const registrationSchema = z.object({
  game: z.enum(['freefire', 'bgmi']),
  teamName: z.string().trim().min(2, 'Team name must be at least 2 characters').max(50),
  captainName: z.string().trim().min(2, 'Captain name must be at least 2 characters').max(80),
  captainEmail: z.string().trim().email('Enter a valid team leader email address').max(120),
  captainPhone: z.string().trim().refine((val) => phoneRegex.test(normalizePhone(val)), {
    message: 'Enter a valid 10-digit Indian mobile number starting with 6–9',
  }),
  college: z.string().trim().min(2, 'College name is required').max(120),
  department: z.string().trim().min(1, 'Department is required').max(80),
  semester: z.string().trim().min(1, 'Semester is required').max(30),
  players: z.array(playerSchema).length(4, 'Exactly 4 players are required per squad'),
  agreements: z.object({
    rules: z.literal(true, { message: 'You must agree to the tournament rules' }),
    eligibility: z.literal(true, { message: 'You must confirm all four players are eligible' }),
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
  registrationId: z.string().trim().regex(/^(FF|BG)\d{3,}$/i, 'Invalid Registration ID format (e.g., FF001 or BG001)'),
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
