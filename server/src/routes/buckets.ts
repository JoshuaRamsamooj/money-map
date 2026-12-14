import { Router } from 'express';
import { all, get, newId, run, tx, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { badRequest, notFound, optionalCents, optionalDate, optionalString, requireString } from '../errors.js';
import { AllocationError, planShortfallFix, planTransfer, validateRebalance, type Endpoint, type Leg } from '../allocation.js';
import { loadAllocation, serializeAccount, serializeBucket } from '../services.js';

function bookEntries(
  db: DB,
  householdId: string,
  userId: string,
  transferId: string,
  kind: string,
  note: string | null,
  entries: { bucketId: string; accountId: string; amount: number }[],
) {
  const stmt = db.prepare(
    `INSERT INTO bucket_entries (id, household_id, bucket_id, account_id, amount, transfer_id, kind, note, user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const e of entries) if (e.amount !== 0) stmt.run(newId(), householdId, e.bucketId, e.accountId, e.amount, transferId, kind, note, userId);
}

/** Run a validated allocation change atomically. Engine errors become 400 responses. */
function guarded<T>(db: DB, fn: () => T): T {
  try {
    return tx(db, fn);
  } catch (e) {
    if (e instanceof AllocationError) throw badRequest(e.message);
    throw e;
  }
}

function parseEndpoint(v: unknown): Endpoint {
  if (v === null || v === undefined || v === '' || v === 'unassigned') return null;
  if (typeof v !== 'string') throw badRequest('Invalid bucket');
  return v;
}

function parseLegs(v: unknown): Leg[] | undefined {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v)) throw badRequest('legs must be an array');
  return v.map((l: any) => ({ accountId: String(l?.accountId ?? ''), amount: Number(l?.amount) }));
}

export function bucketRoutes(db: DB) {
  const r = Router();

  const snapshot = (householdId: string) => {
    const { accounts, buckets, state } = loadAllocation(db, householdId);
    const accs = accounts.map((a) => serializeAccount(a, state));
    return {
      buckets: buckets.map((b) => serializeBucket(b, state)),
      accounts: accs,
      unassigned: {
        total: state.totalUnassigned,
        byAccount: accs.filter((a) => a.fundable && a.unassigned > 0).map((a) => ({ accountId: a.id, amount: a.unassigned })),
      },
      totals: {
        allocated: state.totalAllocated,
        unassigned: state.totalUnassigned,
        shortfall: state.totalShortfall,
        fundable: accs.filter((a) => a.fundable).reduce((s, a) => s + Math.max(a.balance, 0), 0),
      },
    };
  };

  r.get('/', (req, res) => {
    res.json(snapshot(currentUser(req).householdId));
  });

  r.get('/:id', (req, res) => {
    const u = currentUser(req);
    const { buckets, state } = loadAllocation(db, u.householdId);
    const b = buckets.find((x) => x.id === req.params.id);
    if (!b) throw notFound('Bucket');
    const rows = all(
      db,
      `SELECT e.transfer_id, e.kind, e.note, e.created_at, e.account_id, a.name AS account_name, e.amount, us.name AS user_name,
              (SELECT bk.name FROM bucket_entries o JOIN buckets bk ON bk.id = o.bucket_id
                WHERE o.transfer_id = e.transfer_id AND o.bucket_id <> e.bucket_id LIMIT 1) AS counterparty
         FROM bucket_entries e
         JOIN accounts a ON a.id = e.account_id
         LEFT JOIN users us ON us.id = e.user_id
        WHERE e.bucket_id = ?
        ORDER BY e.created_at DESC, e.rowid DESC
        LIMIT 500`,
      b.id,
    );
    const history: any[] = [];
    const byTransfer = new Map<string, any>();
    for (const row of rows) {
      let h = byTransfer.get(row.transfer_id);
      if (!h) {
        h = { id: row.transfer_id, kind: row.kind, note: row.note, createdAt: row.created_at, userName: row.user_name, counterparty: row.counterparty, total: 0, legs: [] };
        byTransfer.set(row.transfer_id, h);
        history.push(h);
      }
      h.total += row.amount;
      h.legs.push({ accountId: row.account_id, accountName: row.account_name, amount: row.amount });
    }
    res.json({ bucket: serializeBucket(b, state), history });
  });

  r.post('/', (req, res) => {
    const u = currentUser(req);
    const b = req.body ?? {};
    const id = newId();
    const { n } = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM buckets WHERE household_id = ?', u.householdId)!;
    guarded(db, () => {
      run(
        db,
        `INSERT INTO buckets (id, household_id, name, icon, color, target_amount, target_date, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        u.householdId,
        requireString(b.name, 'Name', { max: 60 }),
        optionalString(b.icon, 'Icon', 16) ?? '💰',
        optionalString(b.color, 'Color', 20) ?? '#6366F1',
        optionalCents(b.targetAmount, 'targetAmount'),
        optionalDate(b.targetDate, 'targetDate'),
        n,
      );
      // Optional starting deposit from unassigned money.
      if (b.initialAmount || b.initialLegs) {
        const { state } = loadAllocation(db, u.householdId);
        const legs = planTransfer(state, { from: null, to: id, amount: optionalCents(b.initialAmount, 'initialAmount') ?? undefined, legs: parseLegs(b.initialLegs) });
        bookEntries(db, u.householdId, u.id, newId(), 'deposit', 'Starting balance', legs.map((l) => ({ bucketId: id, ...l })));
      }
    });
    res.status(201).json(snapshot(u.householdId));
  });

  r.patch('/:id', (req, res) => {
    const u = currentUser(req);
    const cur = get(db, 'SELECT * FROM buckets WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!cur) throw notFound('Bucket');
    const b = req.body ?? {};
    run(
      db,
      'UPDATE buckets SET name = ?, icon = ?, color = ?, target_amount = ?, target_date = ? WHERE id = ?',
      b.name !== undefined ? requireString(b.name, 'Name', { max: 60 }) : cur.name,
      b.icon !== undefined ? (optionalString(b.icon, 'Icon', 16) ?? '💰') : cur.icon,
      b.color !== undefined ? (optionalString(b.color, 'Color', 20) ?? cur.color) : cur.color,
      b.targetAmount !== undefined ? optionalCents(b.targetAmount, 'targetAmount') : cur.target_amount,
      b.targetDate !== undefined ? optionalDate(b.targetDate, 'targetDate') : cur.target_date,
      cur.id,
    );
    res.json(snapshot(u.householdId));
  });

  // Deleting a bucket releases its money back to Unassigned. The real accounts are untouched.
  r.delete('/:id', (req, res) => {
    const u = currentUser(req);
    const result = run(db, 'DELETE FROM buckets WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!result.changes) throw notFound('Bucket');
    res.json(snapshot(u.householdId));
  });

  /**
   * Move money between Unassigned and buckets.
   * Body: { from: bucketId | null, to: bucketId | null, amount?: cents, legs?: [{accountId, amount}], note? }
   */
  r.post('/transfer', (req, res) => {
    const u = currentUser(req);
    const from = parseEndpoint(req.body?.from);
    const to = parseEndpoint(req.body?.to);
    const note = optionalString(req.body?.note, 'Note', 200);
    for (const id of [from, to]) {
      if (id && !get(db, 'SELECT 1 FROM buckets WHERE id = ? AND household_id = ?', id, u.householdId)) throw notFound('Bucket');
    }
    guarded(db, () => {
      const { state } = loadAllocation(db, u.householdId);
      const legs = planTransfer(state, { from, to, amount: req.body?.amount ?? undefined, legs: parseLegs(req.body?.legs) });
      const entries = legs.flatMap((l) => [
        ...(from ? [{ bucketId: from, accountId: l.accountId, amount: -l.amount }] : []),
        ...(to ? [{ bucketId: to, accountId: l.accountId, amount: l.amount }] : []),
      ]);
      bookEntries(db, u.householdId, u.id, newId(), from === null ? 'deposit' : to === null ? 'withdraw' : 'move', note, entries);
    });
    res.json(snapshot(u.householdId));
  });

  /**
   * How each month's leftover is split. Body: { shares: [{ bucketId, percent }] } with whole
   * percents adding up to 100 at most; buckets not listed get 0. The rest stays Unassigned.
   */
  r.put('/leftover-shares', (req, res) => {
    const u = currentUser(req);
    const list = req.body?.shares;
    if (!Array.isArray(list)) throw badRequest('shares must be an array');
    const ids = new Set(all<{ id: string }>(db, 'SELECT id FROM buckets WHERE household_id = ?', u.householdId).map((b) => b.id));
    const shares = new Map<string, number>();
    for (const s of list) {
      const id = String(s?.bucketId ?? '');
      const pct = s?.percent;
      if (!ids.has(id)) throw notFound('Bucket');
      if (typeof pct !== 'number' || !Number.isInteger(pct) || pct < 0 || pct > 100) throw badRequest('Each share must be a whole percent from 0 to 100');
      shares.set(id, pct);
    }
    const total = [...shares.values()].reduce((t, v) => t + v, 0);
    if (total > 100) throw badRequest(`Shares add up to ${total}%; they can't be more than 100%`);
    tx(db, () => {
      run(db, 'UPDATE buckets SET leftover_share = 0 WHERE household_id = ?', u.householdId);
      const upd = db.prepare('UPDATE buckets SET leftover_share = ? WHERE id = ?');
      for (const [id, pct] of shares) upd.run(pct, id);
    });
    res.json(snapshot(u.householdId));
  });

  // Change which account backs a bucket without changing its balance.
  r.post('/:id/rebalance', (req, res) => {
    const u = currentUser(req);
    const bucketId = req.params.id;
    if (!get(db, 'SELECT 1 FROM buckets WHERE id = ? AND household_id = ?', bucketId, u.householdId)) throw notFound('Bucket');
    const fromAccountId = String(req.body?.fromAccountId ?? '');
    const toAccountId = String(req.body?.toAccountId ?? '');
    const amount = Number(req.body?.amount);
    guarded(db, () => {
      const { state } = loadAllocation(db, u.householdId);
      validateRebalance(state, { bucketId, fromAccountId, toAccountId, amount });
      bookEntries(db, u.householdId, u.id, newId(), 'rebalance', null, [
        { bucketId, accountId: fromAccountId, amount: -amount },
        { bucketId, accountId: toAccountId, amount },
      ]);
    });
    res.json(snapshot(u.householdId));
  });

  // Fix an account whose buckets claim more than it holds.
  r.post('/resolve', (req, res) => {
    const u = currentUser(req);
    const accountId = String(req.body?.accountId ?? '');
    const strategy = req.body?.strategy === 'cover' ? 'cover' : 'reduce';
    guarded(db, () => {
      const { state } = loadAllocation(db, u.householdId);
      const fix = planShortfallFix(state, accountId, strategy, req.body?.coverAccountId);
      bookEntries(db, u.householdId, u.id, newId(), strategy === 'cover' ? 'rebalance' : 'adjust', 'Resolved shortfall', fix.entries);
    });
    res.json(snapshot(u.householdId));
  });

  return r;
}
