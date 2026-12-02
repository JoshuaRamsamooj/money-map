import { Router } from 'express';
import { get, newId, run, tx, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { badRequest, notFound, optionalString, requireCents, requireString } from '../errors.js';
import { FUNDABLE_TYPES, LIABILITY_TYPES } from '../allocation.js';
import { getAccount, loadAllocation, serializeAccount } from '../services.js';
import { setAccountBalance } from '../ingestion/pipeline.js';

export const ACCOUNT_TYPES = ['chequing', 'savings', 'credit_card', 'investment', 'cash', 'loan'];

function requireType(v: unknown): string {
  if (typeof v !== 'string' || !ACCOUNT_TYPES.includes(v)) throw badRequest(`type must be one of ${ACCOUNT_TYPES.join(', ')}`);
  return v;
}

function requireOwner(db: DB, householdId: string, v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !get(db, 'SELECT 1 FROM users WHERE id = ? AND household_id = ?', v, householdId)) {
    throw badRequest('Owner must be a member of your household');
  }
  return v;
}

export function accountRoutes(db: DB) {
  const r = Router();

  r.get('/', (req, res) => {
    const u = currentUser(req);
    const { accounts, state } = loadAllocation(db, u.householdId);
    const list = accounts.map((a) => serializeAccount(a, state));
    const assets = list.filter((a) => !LIABILITY_TYPES.has(a.type)).reduce((s, a) => s + a.balance, 0);
    const liabilities = list.filter((a) => LIABILITY_TYPES.has(a.type)).reduce((s, a) => s + a.balance, 0);
    res.json({ accounts: list, totals: { assets, liabilities, netWorth: assets + liabilities } });
  });

  r.get('/:id', (req, res) => {
    const u = currentUser(req);
    const { accounts, buckets, state } = loadAllocation(db, u.householdId);
    const a = accounts.find((x) => x.id === req.params.id);
    if (!a) throw notFound('Account');
    const claims = buckets
      .map((b) => ({ bucketId: b.id, name: b.name, icon: b.icon, color: b.color, amount: state.slices.get(b.id)?.get(a.id) ?? 0 }))
      .filter((c) => c.amount !== 0)
      .sort((x, y) => y.amount - x.amount);
    res.json({ account: serializeAccount(a, state), claims });
  });

  r.post('/', (req, res) => {
    const u = currentUser(req);
    const id = newId();
    const name = requireString(req.body?.name, 'Name', { max: 80 });
    const type = requireType(req.body?.type);
    const balance = req.body?.balance === undefined ? 0 : requireCents(req.body.balance, 'balance');
    run(
      db,
      `INSERT INTO accounts (id, household_id, name, type, institution, owner_user_id, opening_balance, color)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      u.householdId,
      name,
      type,
      optionalString(req.body?.institution, 'Institution', 80),
      requireOwner(db, u.householdId, req.body?.ownerUserId),
      balance,
      optionalString(req.body?.color, 'Color', 20),
    );
    const { state } = loadAllocation(db, u.householdId);
    res.status(201).json({ account: serializeAccount(getAccount(db, u.householdId, id), state) });
  });

  r.patch('/:id', (req, res) => {
    const u = currentUser(req);
    const current = getAccount(db, u.householdId, req.params.id);
    const b = req.body ?? {};
    const type = b.type !== undefined ? requireType(b.type) : current.type;
    if (!FUNDABLE_TYPES.has(type) && FUNDABLE_TYPES.has(current.type)) {
      const { allocated } = loadAllocation(db, u.householdId).state.accounts.get(current.id)!;
      if (allocated > 0) throw badRequest('Buckets still hold money in this account. Move it out first.');
    }
    run(
      db,
      'UPDATE accounts SET name = ?, type = ?, institution = ?, owner_user_id = ?, color = ? WHERE id = ?',
      b.name !== undefined ? requireString(b.name, 'Name', { max: 80 }) : current.name,
      type,
      b.institution !== undefined ? optionalString(b.institution, 'Institution', 80) : current.institution,
      b.ownerUserId !== undefined ? requireOwner(db, u.householdId, b.ownerUserId) : current.owner_user_id,
      b.color !== undefined ? optionalString(b.color, 'Color', 20) : current.color,
      current.id,
    );
    const { state } = loadAllocation(db, u.householdId);
    res.json({ account: serializeAccount(getAccount(db, u.householdId, current.id), state) });
  });

  // Reconcile with the bank: "my balance is actually X".
  r.post('/:id/balance', (req, res) => {
    const u = currentUser(req);
    const acc = getAccount(db, u.householdId, req.params.id);
    tx(db, () => setAccountBalance(db, acc.id, requireCents(req.body?.balance, 'balance')));
    const { state } = loadAllocation(db, u.householdId);
    res.json({ account: serializeAccount(getAccount(db, u.householdId, acc.id), state) });
  });

  r.delete('/:id', (req, res) => {
    const u = currentUser(req);
    const acc = getAccount(db, u.householdId, req.params.id);
    run(db, 'DELETE FROM accounts WHERE id = ?', acc.id); // cascades to transactions, imports and bucket claims
    res.status(204).end();
  });

  return r;
}
