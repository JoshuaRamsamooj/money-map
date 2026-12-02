import { createHash } from 'node:crypto';
import { get, newId, run, tx, type DB } from '../db.js';
import { badRequest } from '../errors.js';
import { getAccount } from '../services.js';
import { categorize, normalizeCategory } from './categorize.js';
import type { IngestRequest, IngestResult, NormalizedTransaction } from './types.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateNormalized(items: unknown): NormalizedTransaction[] {
  if (!Array.isArray(items)) throw badRequest('transactions must be an array');
  if (items.length > 20000) throw badRequest('Too many transactions in one batch (max 20,000)');
  return items.map((raw, i) => {
    const t = raw as Partial<NormalizedTransaction>;
    if (typeof t?.date !== 'string' || !DATE_RE.test(t.date)) throw badRequest(`transactions[${i}].date must be YYYY-MM-DD`);
    if (typeof t.amount !== 'number' || !Number.isInteger(t.amount)) throw badRequest(`transactions[${i}].amount must be integer cents`);
    if (typeof t.description !== 'string') throw badRequest(`transactions[${i}].description is required`);
    return {
      date: t.date,
      amount: t.amount,
      description: t.description.slice(0, 300),
      externalId: typeof t.externalId === 'string' && t.externalId ? t.externalId.slice(0, 200) : undefined,
      category: typeof t.category === 'string' ? t.category : undefined,
      balance: typeof t.balance === 'number' && Number.isInteger(t.balance) ? t.balance : undefined,
    };
  });
}

/**
 * Dedup key. A provider id wins when there is one. Otherwise we hash the row's content and add
 * how many times that content has appeared so far in this batch, so two identical coffees on
 * the same day both import, while re-uploading an overlapping file imports nothing twice.
 */
function fingerprints(items: NormalizedTransaction[]): string[] {
  const seen = new Map<string, number>();
  return items.map((t) => {
    if (t.externalId) return `ext:${t.externalId}`;
    const base = createHash('sha1')
      .update(`${t.date}|${t.amount}|${t.description.toLowerCase().replace(/\s+/g, ' ').trim()}`)
      .digest('hex');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}#${n}`;
  });
}

/** The single entry point for getting transactions into the system, whatever the source. */
export function ingestTransactions(db: DB, req: IngestRequest): IngestResult {
  getAccount(db, req.householdId, req.accountId); // ownership check
  const fps = fingerprints(req.items);
  const importId = newId();

  return tx(db, () => {
    run(
      db,
      `INSERT INTO imports (id, household_id, account_id, user_id, source, filename, total_rows, errors)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      importId,
      req.householdId,
      req.accountId,
      req.userId,
      req.source,
      req.filename ?? null,
      req.items.length + (req.errorCount ?? 0),
      req.errorCount ?? 0,
    );
    const insert = db.prepare(
      `INSERT OR IGNORE INTO transactions
         (id, household_id, account_id, date, description, amount, category, category_auto, source, external_id, fingerprint, import_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let imported = 0;
    req.items.forEach((t, i) => {
      // A category supplied by the source is kept as-is; otherwise our rules pick one (and may refine it later).
      const sourceCategory = normalizeCategory(t.category);
      const category = sourceCategory ?? categorize(t.description, t.amount);
      const res = insert.run(
        newId(), req.householdId, req.accountId, t.date, t.description, t.amount, category, sourceCategory ? 0 : 1,
        req.source, t.externalId ?? null, fps[i], importId, req.userId,
      );
      imported += Number(res.changes);
    });
    const duplicates = req.items.length - imported;
    run(db, 'UPDATE imports SET imported = ?, duplicates = ? WHERE id = ?', imported, duplicates, importId);

    if (req.endingBalance !== undefined && req.endingBalance !== null) setAccountBalance(db, req.accountId, req.endingBalance);
    const { balance } = get<{ balance: number }>(
      db,
      `SELECT opening_balance + COALESCE((SELECT SUM(amount) FROM transactions WHERE account_id = ?), 0) AS balance
         FROM accounts WHERE id = ?`,
      req.accountId,
      req.accountId,
    )!;
    return { importId, total: req.items.length, imported, duplicates, errors: req.errorCount ?? 0, balance };
  });
}

/** Make the account's current balance equal `balance` by adjusting its opening balance. */
export function setAccountBalance(db: DB, accountId: string, balance: number) {
  const { sum } = get<{ sum: number }>(db, 'SELECT COALESCE(SUM(amount), 0) AS sum FROM transactions WHERE account_id = ?', accountId)!;
  run(db, 'UPDATE accounts SET opening_balance = ? WHERE id = ?', balance - sum, accountId);
}
