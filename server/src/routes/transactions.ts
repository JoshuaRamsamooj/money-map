import { Router } from 'express';
import { all, get, newId, run, tx, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { badRequest, notFound, optionalString, requireCents, requireDate, requireString } from '../errors.js';
import { getAccount } from '../services.js';
import { CATEGORIES, categorize, normalizeCategory } from '../ingestion/categorize.js';
import { looksLikeRefund, refundCandidates } from '../budgets.js';
import { defaultFmt as fmt } from '../allocation.js';

/** Transactions with their account name and refund links. Alias `t`; add WHERE / ORDER yourself. */
export const TXN_SELECT = `SELECT t.*, a.name AS account_name,
       o.description AS refund_of_description, o.date AS refund_of_date, o.amount AS refund_of_amount, o.category AS refund_of_category,
       COALESCE((SELECT SUM(r.amount) FROM transactions r WHERE r.refund_of = t.id), 0) AS refunded
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN transactions o ON o.id = t.refund_of`;

export const serializeTxn = (t: any) => ({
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
  /** On a refund: the purchase it reverses. */
  refundOf: t.refund_of
    ? { id: t.refund_of, description: t.refund_of_description, date: t.refund_of_date, amount: t.refund_of_amount, category: t.refund_of_category }
    : null,
  /** On a purchase: how much of it has been refunded so far (positive cents). */
  refunded: t.refunded ?? 0,
});
const serialize = serializeTxn;

const loadTxn = (db: DB, id: string) => serialize(get(db, `${TXN_SELECT} WHERE t.id = ?`, id));

/**
 * Link a refund (money in) to the purchase (money out) it reverses. A purchase can be refunded in
 * several parts, but never by more than it cost. The refund takes the purchase's category so it
 * reads the same everywhere; budgets always credit it to the purchase's category and period.
 */
function linkRefund(db: DB, householdId: string, refundId: string, originalId: string) {
  tx(db, () => {
    const refund = get(db, 'SELECT * FROM transactions WHERE id = ? AND household_id = ?', refundId, householdId);
    if (!refund) throw notFound('Transaction');
    const original = get(db, 'SELECT * FROM transactions WHERE id = ? AND household_id = ?', originalId, householdId);
    if (!original) throw notFound('Original purchase');
    if (refund.amount <= 0) throw badRequest('Only money coming in can be a refund');
    if (original.amount >= 0) throw badRequest('A refund must be matched to money going out');
    if (original.category === 'Transfer') throw badRequest("Transfers between your accounts can't be refunded");
    const { refunded } = get<{ refunded: number }>(
      db,
      'SELECT COALESCE(SUM(amount), 0) AS refunded FROM transactions WHERE refund_of = ? AND id <> ?',
      original.id,
      refund.id,
    )!;
    const left = -original.amount - refunded;
    if (refund.amount > left) {
      throw badRequest(
        left > 0
          ? `Only ${fmt(left)} of that purchase hasn't been refunded yet`
          : 'That purchase has already been fully refunded',
      );
    }
    run(db, 'UPDATE transactions SET refund_of = ?, category = ?, category_auto = 0 WHERE id = ?', original.id, original.category, refund.id);
  });
}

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
      `${TXN_SELECT}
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
    res.status(201).json({ transaction: loadTxn(db, id) });
  });

  /**
   * Money that came back but isn't matched to a purchase yet: credits in spending categories, plus
   * anything described as a refund. Each comes with its most likely original purchase.
   */
  r.get('/unmatched-refunds', (req, res) => {
    const u = currentUser(req);
    const rows = all<any>(
      db,
      `${TXN_SELECT}
        WHERE t.household_id = ? AND t.amount > 0 AND t.refund_of IS NULL AND t.category <> 'Transfer'
          -- Income chosen by a user means "not a refund"; rule-assigned Income may just be an unknown merchant.
          AND (t.category <> 'Income' OR t.category_auto = 1) AND (t.category <> 'Income' OR t.description LIKE '%refund%' OR t.description LIKE '%return%'
               OR t.description LIKE '%revers%' OR t.description LIKE '%chargeback%' OR t.description LIKE '%credit%')
        ORDER BY t.date DESC, t.rowid DESC
        LIMIT 200`,
      u.householdId,
    ).filter((t) => t.category !== 'Income' || looksLikeRefund(t.description));
    res.json({
      refunds: rows.map((t) => ({ transaction: serialize(t), suggestion: refundCandidates(db, u.householdId, t, { limit: 1 })[0] ?? null })),
    });
  });

  r.get('/:id/refund-candidates', (req, res) => {
    const u = currentUser(req);
    const t = get<any>(db, 'SELECT * FROM transactions WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!t) throw notFound('Transaction');
    if (t.amount <= 0) throw badRequest('Only money coming in can be a refund');
    res.json({ candidates: refundCandidates(db, u.householdId, t) });
  });

  // Body: { originalId }. Re-linking to a different purchase is allowed.
  r.put('/:id/refund-of', (req, res) => {
    const u = currentUser(req);
    linkRefund(db, u.householdId, req.params.id, String(req.body?.originalId ?? ''));
    res.json({ transaction: loadTxn(db, req.params.id) });
  });

  r.delete('/:id/refund-of', (req, res) => {
    const u = currentUser(req);
    const result = run(db, 'UPDATE transactions SET refund_of = NULL WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!result.changes) throw notFound('Transaction');
    res.json({ transaction: loadTxn(db, req.params.id) });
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
    const amount = b.amount !== undefined ? requireCents(b.amount, 'amount') : t.amount;
    if (amount !== t.amount) {
      // Keep refund links consistent: a refund stays money in and never exceeds what's left of its purchase.
      if (t.refund_of) {
        const o = get<{ amount: number; refunded: number }>(
          db,
          'SELECT amount, COALESCE((SELECT SUM(amount) FROM transactions WHERE refund_of = o.id AND id <> ?), 0) AS refunded FROM transactions o WHERE id = ?',
          t.id,
          t.refund_of,
        )!;
        if (amount <= 0) throw badRequest('A refund must be money coming in. Unlink it from its purchase first.');
        if (amount > -o.amount - o.refunded) throw badRequest(`That's more than the ${fmt(-o.amount - o.refunded)} left to refund on the purchase`);
      }
      const { refunded } = get<{ refunded: number }>(db, 'SELECT COALESCE(SUM(amount), 0) AS refunded FROM transactions WHERE refund_of = ?', t.id)!;
      if (refunded > 0 && -amount < refunded) throw badRequest(`${fmt(refunded)} of this purchase has been refunded, so it can't be less than that`);
    }
    run(
      db,
      'UPDATE transactions SET category = ?, category_auto = ?, notes = ?, description = ?, date = ?, amount = ? WHERE id = ?',
      category,
      auto,
      b.notes !== undefined ? optionalString(b.notes, 'Notes', 500) : t.notes,
      b.description !== undefined ? requireString(b.description, 'Description', { max: 300 }) : t.description,
      b.date !== undefined ? requireDate(b.date, 'date') : t.date,
      amount,
      t.id,
    );
    res.json({ transaction: loadTxn(db, t.id) });
  });

  r.delete('/:id', (req, res) => {
    const u = currentUser(req);
    const result = run(db, 'DELETE FROM transactions WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!result.changes) throw notFound('Transaction');
    res.status(204).end();
  });

  return r;
}
