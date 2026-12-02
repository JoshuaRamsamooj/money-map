import { Router } from 'express';
import { all, get, newId, run, tx, type DB } from '../db.js';
import { currentUser, hashPassword, signToken, verifyPassword } from '../auth.js';
import { HttpError, badRequest, requireString } from '../errors.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function publicAuthRoutes(db: DB) {
  const r = Router();

  r.post('/register', (req, res) => {
    const email = requireString(req.body?.email, 'Email').toLowerCase();
    const name = requireString(req.body?.name, 'Name', { max: 80 });
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!EMAIL_RE.test(email)) throw badRequest('Enter a valid email address');
    if (password.length < 8) throw badRequest('Password must be at least 8 characters');
    if (get(db, 'SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'An account with that email already exists');

    const userId = newId();
    const householdId = newId();
    tx(db, () => {
      run(db, 'INSERT INTO households (id, name) VALUES (?, ?)', householdId, `${name.split(' ')[0]}'s household`);
      run(db, 'INSERT INTO users (id, email, name, password_hash, household_id) VALUES (?, ?, ?, ?, ?)', userId, email, name, hashPassword(password), householdId);
    });
    res.status(201).json({ token: signToken(userId), user: { id: userId, email, name } });
  });

  r.post('/login', (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const user = get(db, 'SELECT id, email, name, password_hash FROM users WHERE email = ?', email);
    if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, 'Incorrect email or password');
    res.json({ token: signToken(user.id), user: { id: user.id, email: user.email, name: user.name } });
  });

  return r;
}

export function meRoutes(db: DB) {
  const r = Router();

  r.get('/', (req, res) => {
    const u = currentUser(req);
    res.json(profile(db, u.id));
  });

  r.patch('/', (req, res) => {
    const u = currentUser(req);
    if (req.body?.name !== undefined) run(db, 'UPDATE users SET name = ? WHERE id = ?', requireString(req.body.name, 'Name', { max: 80 }), u.id);
    if (req.body?.password !== undefined) {
      const current = String(req.body.currentPassword ?? '');
      const row = get(db, 'SELECT password_hash FROM users WHERE id = ?', u.id)!;
      if (!verifyPassword(current, row.password_hash)) throw badRequest('Current password is incorrect');
      if (String(req.body.password).length < 8) throw badRequest('Password must be at least 8 characters');
      run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(String(req.body.password)), u.id);
    }
    res.json(profile(db, u.id));
  });

  return r;
}

export function profile(db: DB, userId: string) {
  const user = get(db, 'SELECT id, email, name, household_id FROM users WHERE id = ?', userId)!;
  const household = get(db, 'SELECT id, name FROM households WHERE id = ?', user.household_id)!;
  const members = all(db, 'SELECT id, name, email FROM users WHERE household_id = ? ORDER BY created_at', user.household_id);
  const outgoingInvites = all(
    db,
    `SELECT i.id, i.email, i.created_at AS createdAt, u.name AS inviterName
       FROM invites i JOIN users u ON u.id = i.inviter_id
      WHERE i.household_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC`,
    user.household_id,
  );
  const incomingInvites = all(
    db,
    `SELECT i.id, i.created_at AS createdAt, u.name AS inviterName, u.email AS inviterEmail, h.name AS householdName
       FROM invites i JOIN users u ON u.id = i.inviter_id JOIN households h ON h.id = i.household_id
      WHERE i.email = ? AND i.status = 'pending' AND i.household_id <> ? ORDER BY i.created_at DESC`,
    user.email,
    user.household_id,
  );
  return {
    user: { id: user.id, email: user.email, name: user.name },
    household: { id: household.id, name: household.name, members },
    outgoingInvites,
    incomingInvites,
  };
}
