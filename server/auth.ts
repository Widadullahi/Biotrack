import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';
import type { User, UserRole } from '../src/types.ts';

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes (FR-102)

export interface AuthenticatedRequest extends Request {
  user?: User;
  tokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, last_activity_at) VALUES (?, ?, ?)`
  ).run(tokenHash, userId, Date.now());
  return rawToken;
}

export function verifyBearerToken(rawToken: string): { user: User; tokenHash: string } | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.last_activity_at,
              u.id, u.hospital_id, u.name, u.email, u.phone, u.role, u.requested_role,
              u.approval_status, u.department_id, u.job_title, u.staff_code, u.specialization, u.bio,
              u.active, u.created_at, l.name as department_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN locations l ON l.id = u.department_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | (Omit<User, 'active'> & { active: number; token_hash: string; last_activity_at: number })
    | undefined;

  if (!row) return null;

  const now = Date.now();
  if (now - row.last_activity_at > INACTIVITY_TIMEOUT_MS || row.active !== 1 || row.approval_status !== 'approved') {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    return null;
  }

  db.prepare(`UPDATE sessions SET last_activity_at = ? WHERE token_hash = ?`).run(now, tokenHash);

  return {
    tokenHash,
    user: {
      id: row.id,
      hospital_id: row.hospital_id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      role: row.role,
      requested_role: row.requested_role,
      approval_status: row.approval_status,
      department_id: row.department_id,
      department_name: row.department_name,
      job_title: row.job_title,
      staff_code: row.staff_code,
      specialization: row.specialization,
      bio: row.bio,
      active: Boolean(row.active),
      created_at: row.created_at,
    },
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const verified = verifyBearerToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.user = verified.user;
  req.tokenHash = verified.tokenHash;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden: insufficient permissions for this action' });
      return;
    }
    next();
  };
}

// Simple in-memory rate limiter for login & password reset endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimitAuth(maxAttempts = 20, windowMs = 15 * 60 * 1000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxAttempts) {
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes before trying again.' });
      return;
    }
    next();
  };
}
