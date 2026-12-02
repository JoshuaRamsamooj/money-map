import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { HttpError } from './errors.js';
import { get, type DB } from './db.js';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function loadSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  // Dev convenience: persist a random secret next to the database so tokens survive restarts.
  const file = path.join(process.cwd(), 'data', '.jwt-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const secret = randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

let secret: string | null = null;
const getSecret = () => (secret ??= loadSecret());

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, getSecret(), { expiresIn: '30d' });
}

export interface AuthedUser {
  id: string;
  email: string;
  name: string;
  householdId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthedUser;
    }
  }
}

export function authMiddleware(db: DB) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(new HttpError(401, 'Not signed in'));
    let sub: string;
    try {
      sub = (jwt.verify(token, getSecret()) as jwt.JwtPayload).sub as string;
    } catch {
      return next(new HttpError(401, 'Session expired, please sign in again'));
    }
    const row = get(db, 'SELECT id, email, name, household_id FROM users WHERE id = ?', sub);
    if (!row) return next(new HttpError(401, 'Account no longer exists'));
    req.user = { id: row.id, email: row.email, name: row.name, householdId: row.household_id };
    next();
  };
}

export const currentUser = (req: Request): AuthedUser => {
  if (!req.user) throw new HttpError(401, 'Not signed in');
  return req.user;
};
