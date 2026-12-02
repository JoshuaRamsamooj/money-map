import { Router } from 'express';
import { all, get, run, tx, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { badRequest, notFound, optionalCents, optionalString } from '../errors.js';
import { LIABILITY_TYPES } from '../allocation.js';
import { getAccount } from '../services.js';
import { applyMapping, detectMapping, latestBalance, parseCsv, type CsvMapping } from '../ingestion/csv.js';
import { ingestTransactions, validateNormalized } from '../ingestion/pipeline.js';

function readCsv(body: any): string[][] {
  if (typeof body?.csv !== 'string' || !body.csv.trim()) throw badRequest('CSV content is required');
  const rows = parseCsv(body.csv);
  if (!rows.length) throw badRequest('That file has no rows');
  return rows;
}

function readMapping(raw: any, width: number): CsvMapping {
  const idx = (v: any, field: string, required = false) => {
    if (v === null || v === undefined || v === '') {
      if (required) throw badRequest(`Choose a column for ${field}`);
      return null;
    }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n >= width) throw badRequest(`Invalid column for ${field}`);
    return n;
  };
  const m: CsvMapping = {
    hasHeader: !!raw.hasHeader,
    date: idx(raw.date, 'date', true)!,
    description: idx(raw.description, 'description', true)!,
    amount: idx(raw.amount, 'amount'),
    debit: idx(raw.debit, 'debit'),
    credit: idx(raw.credit, 'credit'),
    balance: idx(raw.balance, 'balance'),
    dateFormat: ['YMD', 'MDY', 'DMY'].includes(raw.dateFormat) ? raw.dateFormat : 'MDY',
    invert: !!raw.invert,
  };
  if (m.amount === null && m.debit === null && m.credit === null) throw badRequest('Choose an amount column (or debit/credit columns)');
  return m;
}

export function importRoutes(db: DB) {
  const r = Router();

  // Parse and preview without saving. The client can resend with an adjusted mapping.
  r.post('/preview', (req, res) => {
    const u = currentUser(req);
    const rows = readCsv(req.body);
    const width = Math.max(...rows.slice(0, 50).map((x) => x.length));
    let mapping: CsvMapping;
    if (req.body.mapping) mapping = readMapping(req.body.mapping, width);
    else {
      mapping = detectMapping(rows);
      // Credit card exports often list purchases as positive numbers. Flip them so spending is negative.
      if (req.body.accountId) {
        const acc = getAccount(db, u.householdId, String(req.body.accountId));
        if (LIABILITY_TYPES.has(acc.type) && mapping.amount !== null) {
          const probe = applyMapping(rows, mapping).items;
          if (probe.filter((t) => t.amount > 0).length > probe.length * 0.6) mapping.invert = true;
        }
      }
    }
    const { items, errors } = applyMapping(rows, mapping);
    const columns = mapping.hasHeader ? rows[0].map((h, i) => h || `Column ${i + 1}`) : [...Array(width).keys()].map((i) => `Column ${i + 1}`);
    while (columns.length < width) columns.push(`Column ${columns.length + 1}`);
    const dates = items.map((t) => t.date).sort();
    res.json({
      columns,
      sampleRows: rows.slice(mapping.hasHeader ? 1 : 0, mapping.hasHeader ? 6 : 5),
      mapping,
      count: items.length,
      errorCount: errors.length,
      errors: errors.slice(0, 10),
      moneyIn: items.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
      moneyOut: items.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
      dateRange: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
      suggestedEndingBalance: latestBalance(items),
      transactions: items.slice(0, 12),
    });
  });

  r.post('/', (req, res) => {
    const u = currentUser(req);
    const acc = getAccount(db, u.householdId, String(req.body?.accountId ?? ''));
    const rows = readCsv(req.body);
    const width = Math.max(...rows.slice(0, 50).map((x) => x.length));
    const mapping = req.body.mapping ? readMapping(req.body.mapping, width) : detectMapping(rows);
    const { items, errors } = applyMapping(rows, mapping);
    if (!items.length) throw badRequest('No valid transactions found in that file');
    const result = ingestTransactions(db, {
      householdId: u.householdId,
      accountId: acc.id,
      userId: u.id,
      source: 'csv',
      filename: optionalString(req.body.filename, 'filename', 200),
      items,
      errorCount: errors.length,
      endingBalance: optionalCents(req.body.endingBalance, 'endingBalance'),
    });
    res.status(201).json(result);
  });

  r.get('/', (req, res) => {
    const u = currentUser(req);
    const imports = all(
      db,
      `SELECT i.id, i.account_id AS accountId, a.name AS accountName, i.source, i.filename, i.total_rows AS totalRows,
              i.imported, i.duplicates, i.errors, i.created_at AS createdAt, us.name AS userName
         FROM imports i JOIN accounts a ON a.id = i.account_id LEFT JOIN users us ON us.id = i.user_id
        WHERE i.household_id = ? ORDER BY i.created_at DESC, i.rowid DESC LIMIT 50`,
      u.householdId,
    );
    res.json({ imports });
  });

  // Undo an import: removes exactly the transactions it created.
  r.delete('/:id', (req, res) => {
    const u = currentUser(req);
    const imp = get(db, 'SELECT id FROM imports WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!imp) throw notFound('Import');
    tx(db, () => {
      run(db, 'DELETE FROM transactions WHERE import_id = ?', imp.id);
      run(db, 'DELETE FROM imports WHERE id = ?', imp.id);
    });
    res.status(204).end();
  });

  return r;
}

/**
 * Source-agnostic ingestion endpoint for automated feeds (bank aggregators, email parsers,
 * scripts). Body: { source?: string, transactions: NormalizedTransaction[], endingBalance?: cents }
 */
export function ingestRoutes(db: DB) {
  const r = Router();
  r.post('/:accountId', (req, res) => {
    const u = currentUser(req);
    const acc = getAccount(db, u.householdId, req.params.accountId);
    const items = validateNormalized(req.body?.transactions);
    const result = ingestTransactions(db, {
      householdId: u.householdId,
      accountId: acc.id,
      userId: u.id,
      source: optionalString(req.body?.source, 'source', 40) ?? 'api',
      items,
      endingBalance: optionalCents(req.body?.endingBalance, 'endingBalance'),
    });
    res.status(201).json(result);
  });
  return r;
}
