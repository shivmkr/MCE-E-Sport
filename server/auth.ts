import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db';

// Runtime-generated secret fallback if SESSION_SECRET / JWT_SECRET is not provided
const RUNTIME_SIGNING_SECRET =
  process.env.SESSION_SECRET ||
  process.env.JWT_SECRET ||
  crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Track revoked tokens in memory for explicit logout
const revokedTokens = new Set<string>();

export interface AdminTokenPayload {
  id: number;
  name: string;
  email: string;
  role: string;
  jti: string;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  admin?: AdminTokenPayload;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function verifyEnvPasscode(input: string): boolean {
  const configured = (process.env.ADMIN_PASSCODE || '').trim();
  if (!configured) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signAdminToken(payload: Omit<AdminTokenPayload, 'jti' | 'exp'>): string {
  const fullPayload: AdminTokenPayload = {
    ...payload,
    jti: crypto.randomUUID(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', RUNTIME_SIGNING_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');
  return `${headerB64}.${payloadB64}.${signature}`;
}

export function verifyAdminToken(token: string): AdminTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', RUNTIME_SIGNING_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AdminTokenPayload;
    if (!decoded || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) return null;
    if (revokedTokens.has(decoded.jti)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function revokeAdminToken(token: string) {
  const decoded = verifyAdminToken(token);
  if (decoded?.jti) {
    revokedTokens.add(decoded.jti);
  }
}

export async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please log in to the admin console.' });
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAdminToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    // Verify admin account still active in DB (if backed by DB record id > 0)
    if (payload.id > 0) {
      const row = await db.get<{ id: number; is_active: number; role: string; name: string; email: string }>(
        'SELECT id, is_active, role, name, email FROM admins WHERE id = ?',
        payload.id
      );
      if (!row || Number(row.is_active) !== 1) {
        return res.status(403).json({ error: 'Administrator account is disabled or not found.' });
      }
    }

    req.admin = payload;
    next();
  } catch (err) {
    next(err);
  }
}
