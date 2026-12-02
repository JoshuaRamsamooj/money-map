import { Router } from 'express';
import { all, get, newId, run, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { badRequest, notFound, optionalString, requireCents, requireDate, requireString } from '../errors.js';
import { getAccount } from '../services.js';
import { CATEGORIES, categorize, normalizeCategory } from '../ingestion/categorize.js';

const serialize = (t: any) => ({
  id: t.id,
  accountId: t.account_id,
  accountName: t.account_name,
  date: t.date,
  description: t.description,
  amount: t.amount,
  category: t.category,
  notes: t.notes,
  source: t.source,
  createdAt: t.created_at,
});

export function transactionRoutes(db: DB) {
  const r = Router();

  r.get('/categories', (_req, res) => {
    res.json({ categories: CATEGORIES });
  });

  r.get('/', (req, res) => {
    const u = currentUser(req);
    const where = ['t.household_id = ?'];
    const params: any[] = [u.householdId];
    const q = req.query;
    if (typeof q.accountId === 'string' && q.accountId) {
      where.push('t.account_id = ?');
      params.push(q.accountId);
    }
    if (typeof q.category === 'string' && q.category) {
      where.push('t.category = ?');
      params.push(q.category);
    }
    if (typeof q.month === 'string' && /^\d{4}-\d{2}$/.test(q.month)) {
      where.push('substr(t.date, 1, 7) = ?');
      params.push(q.month);
    }
    // Matches how Cashflow totals categories: spending = money out only, income = money in only.
    if (q.direction === 'out') where.push('t.amount < 0');
    else if (q.direction === 'in') where.push('t.amount > 0');
    if (typeof q.from === 'string' && q.from) {
      where.push('t.date >= ?');
      params.push(q.from);
    }
    if (typeof q.to === 'string' && q.to) {
      where.push('t.date <= ?');
      params.push(q.to);
    }
    if (typeof q.q === 'string' && q.q.trim()) {
      where.push('(t.description LIKE ? OR t.notes LIKE ?)');
      params.push(`%${q.q.trim()}%`, `%${q.q.trim()}%`);
    }
    const limit = Math.min(Math.max(parseInt(String(q.limit ?? '50'), 10) || 50, 1), 500);
    const offset = Math.max(parseInt(String(q.offset ?? '0'), 10) || 0, 0);
    const rows = all(
      db,
      `SELECT t.*, a.name AS account_name FROM transactions t JOIN accounts a ON a.id = t.account_id
        WHERE ${where.join(' AND ')}
        ORDER BY t.date DESC, t.created_at DESC, t.rowid DESC
        LIMIT ? OFFSET ?`,
      ...params,
      limit + 1,
      offset,
    );
    res.json({ transactions: rows.slice(0, limit).map(serialize), hasMore: rows.length > limit });
  });

  r.post('/', (req, res) => {
    const u = currentUser(req);
    const acc = getAccount(db, u.householdId, String(req.body?.accountId ?? ''));
    const id = newId();
    const description = requireString(req.body?.description, 'Description', { max: 300 });
    const amount = requireCents(req.body?.amount, 'amount');
    if (amount === 0) throw badRequest('Amount cannot be zero');
    const chosen = normalizeCategory(req.body?.category);
    const category = chosen ?? categorize(description, amount);
    run(
      db,
      `INSERT INTO transactions (id, household_id, account_id, date, description, amount, category, category_auto, notes, source, fingerprint, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
      id, u.householdId, acc.id, requireDate(req.body?.date, 'date'), description, amount, category, chosen ? 0 : 1,
      optionalString(req.body?.notes, 'Notes', 500), `manual:${id}`, u.id,
    );
    res.status(201).json({ transaction: serialize(get(db, 'SELECT t.*, a.name AS account_name FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.id = ?', id)) });
  });

  r.patch('/:id', (req, res) => {
    const u = currentUser(req);
    const t = get(db, 'SELECT * FROM transactions WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!t) throw notFound('Transaction');
    const b = req.body ?? {};
    let category = t.category;
    let auto = t.category_auto;
    if (b.category !== undefined) {
      category = normalizeCategory(b.category);
      if (!category) throw badRequest('Unknown category');
      auto = 0; // the user chose it, so rule updates must never override it
    }
    run(
      db,
      'UPDATE transactions SET category = ?, category_auto = ?, notes = ?, description = ?, date = ?, amount = ? WHERE id = ?',
      category,
      auto,
      b.notes !== undefined ? optionalString(b.notes, 'Notes', 500) : t.notes,
      b.description !== undefined ? requireString(b.description, 'Description', { max: 300 }) : t.description,
      b.date !== undefined ? requireDate(b.date, 'date') : t.date,
      b.amount !== undefined ? requireCents(b.amount, 'amount') : t.amount,
      t.id,
    );
    res.json({ transaction: serialize(get(db, 'SELECT t.*, a.name AS account_name FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.id = ?', t.id)) });
  });

  r.delete('/:id', (req, res) => {
    const u = currentUser(req);
    const result = run(db, 'DELETE FROM transactions WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!result.changes) throw notFound('Transaction');
    res.status(204).end();
  });

  return r;
}
