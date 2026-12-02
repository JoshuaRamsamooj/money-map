import { Router } from 'express';
import { get, newId, run, tx, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { HttpError, badRequest, notFound, requireString } from '../errors.js';
import { profile } from './auth.js';

/** Tables whose rows belong to a household and move with it when households merge. */
const HOUSEHOLD_TABLES = ['accounts', 'transactions', 'imports', 'buckets', 'bucket_entries'];

export function householdRoutes(db: DB) {
  const r = Router();

  r.patch('/', (req, res) => {
    const u = currentUser(req);
    run(db, 'UPDATE households SET name = ? WHERE id = ?', requireString(req.body?.name, 'Name', { max: 80 }), u.householdId);
    res.json(profile(db, u.id));
  });

  // Invite a partner by email. They can accept after signing in (or signing up) with that email.
  r.post('/invites', (req, res) => {
    const u = currentUser(req);
    const email = requireString(req.body?.email, 'Email').toLowerCase();
    if (email === u.email.toLowerCase()) throw badRequest("You can't invite yourself");
    const member = get(db, 'SELECT 1 FROM users WHERE email = ? AND household_id = ?', email, u.householdId);
    if (member) throw badRequest('That person is already in your household');
    const existing = get(db, `SELECT id FROM invites WHERE household_id = ? AND email = ? AND status = 'pending'`, u.householdId, email);
    if (!existing) run(db, 'INSERT INTO invites (id, household_id, inviter_id, email) VALUES (?, ?, ?, ?)', newId(), u.householdId, u.id, email);
    res.status(201).json(profile(db, u.id));
  });

  r.delete('/invites/:id', (req, res) => {
    const u = currentUser(req);
    const result = run(db, `UPDATE invites SET status = 'cancelled' WHERE id = ? AND household_id = ? AND status = 'pending'`, req.params.id, u.householdId);
    if (!result.changes) throw notFound('Invite');
    res.json(profile(db, u.id));
  });

  // Leave the shared household. Shared data stays with the remaining members; you start fresh.
  r.post('/leave', (req, res) => {
    const u = currentUser(req);
    const { n } = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users WHERE household_id = ?', u.householdId)!;
    if (n <= 1) throw badRequest("You're the only member of this household");
    const householdId = newId();
    tx(db, () => {
      run(db, 'INSERT INTO households (id, name) VALUES (?, ?)', householdId, `${u.name.split(' ')[0]}'s household`);
      run(db, 'UPDATE users SET household_id = ? WHERE id = ?', householdId, u.id);
      run(db, 'UPDATE accounts SET owner_user_id = NULL WHERE household_id = ? AND owner_user_id = ?', u.householdId, u.id);
    });
    res.json(profile(db, u.id));
  });

  return r;
}

export function inviteRoutes(db: DB) {
  const r = Router();

  r.post('/:id/accept', (req, res) => {
    const u = currentUser(req);
    const invite = get(db, `SELECT * FROM invites WHERE id = ? AND email = ? AND status = 'pending'`, req.params.id, u.email);
    if (!invite) throw notFound('Invite');
    if (invite.household_id === u.householdId) throw badRequest('You are already in this household');

    const oldHousehold = u.householdId;
    const { n } = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM users WHERE household_id = ?', oldHousehold)!;
    tx(db, () => {
      if (n === 1) {
        // Bring your accounts, transactions and buckets with you into the shared household.
        for (const t of HOUSEHOLD_TABLES) run(db, `UPDATE ${t} SET household_id = ? WHERE household_id = ?`, invite.household_id, oldHousehold);
        run(db, `UPDATE invites SET status = 'cancelled' WHERE household_id = ? AND status = 'pending'`, oldHousehold);
      }
      run(db, 'UPDATE users SET household_id = ? WHERE id = ?', invite.household_id, u.id);
      if (n === 1) run(db, 'DELETE FROM households WHERE id = ?', oldHousehold);
      run(db, `UPDATE invites SET status = 'accepted' WHERE id = ?`, invite.id);
    });
    res.json(profile(db, u.id));
  });

  r.post('/:id/decline', (req, res) => {
    const u = currentUser(req);
    const result = run(db, `UPDATE invites SET status = 'declined' WHERE id = ? AND email = ? AND status = 'pending'`, req.params.id, u.email);
    if (!result.changes) throw new HttpError(404, 'Invite not found');
    res.json(profile(db, u.id));
  });

  return r;
}
