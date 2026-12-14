import { Router } from 'express';
import { all, get, newId, run, tx, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { badRequest, notFound, optionalDate, optionalString, requireCents, requireString } from '../errors.js';
import { normalizeCategory } from '../ingestion/categorize.js';
import {
  INCOME_CATEGORY,
  KINDS,
  NON_SPENDING,
  PERIODS,
  budgetPlan,
  daysBetween,
  defaultAnchor,
  periodAt,
  periodContaining,
  periodTotals,
  periodTransactionIds,
  recordTerms,
  termsAt,
  type BudgetKind,
  type BudgetScope,
  type Period,
  type PeriodRange,
} from '../budgets.js';
import { TXN_SELECT, serializeTxn } from './transactions.js';
import { closeMonth, getClose, isMonth, listCloses, monthName, monthRange, previewMonth, previousMonth, reopenMonth, splitByShares } from '../monthClose.js';

interface BudgetRow {
  id: string;
  household_id: string;
  name: string;
  kind: BudgetKind;
  icon: string;
  color: string;
  amount: number;
  period: Period;
  anchor_date: string;
  categories: string;
  sort: number;
  created_at: string;
}

const HISTORY = 6;

const todayUtc = () => new Date().toISOString().slice(0, 10);

function parsePeriod(v: unknown): Period {
  if (typeof v !== 'string' || !PERIODS.includes(v as Period)) throw badRequest(`period must be one of: ${PERIODS.join(', ')}`);
  return v as Period;
}

function parseKind(v: unknown): BudgetKind {
  if (typeof v !== 'string' || !KINDS.includes(v as BudgetKind)) throw badRequest(`kind must be one of: ${KINDS.join(', ')}`);
  return v as BudgetKind;
}

function parseCategories(v: unknown, kind: BudgetKind): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw badRequest('categories must be an array');
  if (kind === 'income') {
    // Income budgets always track the Income category; nothing else to choose.
    if (v.some((c) => normalizeCategory(c) !== INCOME_CATEGORY)) throw badRequest(`Income budgets track the ${INCOME_CATEGORY} category`);
    return [];
  }
  const out = new Set<string>();
  for (const c of v) {
    const name = normalizeCategory(c);
    if (!name) throw badRequest(`Unknown category: ${String(c)}`);
    if (NON_SPENDING.includes(name)) throw badRequest(`${name} isn't spending, so it can't be budgeted`);
    out.add(name);
  }
  return [...out];
}

const scopeOf = (b: BudgetRow): BudgetScope => ({ householdId: b.household_id, kind: b.kind, categories: JSON.parse(b.categories) });

function parseAmount(v: unknown): number {
  const amount = requireCents(v, 'amount');
  if (amount <= 0) throw badRequest('Budget amount must be greater than zero');
  return amount;
}

/**
 * Totals for one period, where `today` falls in it, and whether it's on track.
 * Expense: ok | warning (90% used, or on pace to go over) | over.
 * Income: ok (received in full) | pending (period still running) | short (ended below what was expected).
 */
function periodStatus(db: DB, b: BudgetRow, range: PeriodRange, today: string) {
  const totals = periodTotals(db, scopeOf(b), range);
  const daysTotal = daysBetween(range.start, range.end) + 1;
  const daysElapsed = Math.min(Math.max(daysBetween(range.start, today) + 1, 0), daysTotal); // including today
  const daysLeft = Math.min(Math.max(daysBetween(today, range.end) + 1, 0), daysTotal); // including today
  const remaining = b.amount - totals.net;
  const elapsed = daysElapsed / daysTotal;
  // Straight-line projection, once enough of the period has passed for it to mean something.
  const projected = elapsed >= 1 ? totals.net : elapsed >= 0.25 ? Math.round(totals.net / elapsed) : null;
  if (b.kind === 'income') {
    // Pay arrives in lumps, so a straight-line pace says little; only the outcome matters.
    const status: 'ok' | 'pending' | 'short' = totals.received >= b.amount ? 'ok' : daysLeft > 0 ? 'pending' : 'short';
    return { ...range, ...totals, remaining, progress: totals.received / b.amount, daysTotal, daysElapsed, daysLeft, dailyAllowance: 0, projected: null, status };
  }
  const status: 'ok' | 'warning' | 'over' =
    totals.net > b.amount ? 'over' : totals.net >= b.amount * 0.9 || (projected !== null && projected > b.amount) ? 'warning' : 'ok';
  return {
    ...range,
    ...totals,
    remaining,
    progress: totals.net / b.amount,
    daysTotal,
    daysElapsed,
    daysLeft,
    /** What can be spent per remaining day (today included) without going over. */
    dailyAllowance: daysLeft > 0 && remaining > 0 ? Math.floor(remaining / daysLeft) : 0,
    projected,
    status,
  };
}

function serializeBudget(db: DB, b: BudgetRow, today: string) {
  return {
    id: b.id,
    name: b.name,
    kind: b.kind,
    icon: b.icon,
    color: b.color,
    amount: b.amount,
    period: b.period,
    anchorDate: b.anchor_date,
    categories: JSON.parse(b.categories) as string[],
    createdAt: b.created_at,
    current: periodStatus(db, b, periodAt(b.period, b.anchor_date, today, 0), today),
  };
}

export function budgetRoutes(db: DB) {
  const r = Router();

  const load = (householdId: string, id: string) => {
    const b = get<BudgetRow>(db, 'SELECT * FROM budgets WHERE id = ? AND household_id = ?', id, householdId);
    if (!b) throw notFound('Budget');
    return b;
  };
  const todayOf = (q: unknown) => optionalDate(q, 'date') ?? todayUtc();

  /**
   * All budgets with their current period, plus the monthly plan: does expected income cover the
   * spending budgets, and how would the leftover be split into buckets?
   * ?date=YYYY-MM-DD sets "today" (the client's local date).
   */
  r.get('/', (req, res) => {
    const u = currentUser(req);
    const today = todayOf(req.query.date);
    const rows = all<BudgetRow>(db, 'SELECT * FROM budgets WHERE household_id = ? ORDER BY sort, created_at', u.householdId);
    const plan = budgetPlan(rows.map((b) => ({ id: b.id, name: b.name, kind: b.kind, amount: b.amount, period: b.period, categories: JSON.parse(b.categories) })));
    const buckets = all<{ id: string; name: string; icon: string; color: string; leftover_share: number }>(
      db,
      'SELECT id, name, icon, color, leftover_share FROM buckets WHERE household_id = ? ORDER BY sort, created_at',
      u.householdId,
    );
    const planned = Math.max(plan.surplus, 0);
    const split = splitByShares(planned, buckets.map((b) => ({ bucketId: b.id, percent: b.leftover_share })));
    const shares = buckets
      .filter((b) => b.leftover_share > 0)
      .map((b) => ({ bucketId: b.id, name: b.name, icon: b.icon, color: b.color, percent: b.leftover_share, amount: split.get(b.id) ?? 0 }));
    res.json({
      today,
      budgets: rows.map((b) => serializeBudget(db, b, today)),
      plan,
      leftoverPlan: {
        shares,
        bucketCount: buckets.length,
        keptUnassigned: planned - shares.reduce((t, x) => t + x.amount, 0),
        unassignedPercent: 100 - shares.reduce((t, x) => t + x.percent, 0),
      },
    });
  });

  /* ---------- Closing months: split the actual leftover into buckets ---------- */

  const parseMonth = (v: unknown) => {
    const m = String(v ?? '');
    if (!isMonth(m)) throw badRequest('month must look like 2026-11');
    return m;
  };

  /** Past closes, and the month waiting to be closed (last month, if it has activity and isn't closed). */
  r.get('/months', (req, res) => {
    const u = currentUser(req);
    const today = todayOf(req.query.date);
    const last = previousMonth(today);
    const { start, end } = monthRange(last);
    const active = get(db, 'SELECT 1 FROM transactions WHERE household_id = ? AND date BETWEEN ? AND ? LIMIT 1', u.householdId, start, end);
    const pending = active && !getClose(db, u.householdId, last) ? previewMonth(db, u.householdId, last, today) : null;
    const first = get<{ date: string | null }>(db, 'SELECT MIN(date) AS date FROM transactions WHERE household_id = ?', u.householdId)?.date;
    res.json({
      /** The first month with any transactions, so the month picker knows where history starts. */
      earliest: first ? first.slice(0, 7) : null,
      closes: listCloses(db, u.householdId),
      pending: pending && { month: pending.month, label: pending.label, leftover: pending.leftover, overspend: pending.overspend },
    });
  });

  r.get('/months/:month', (req, res) => {
    const u = currentUser(req);
    res.json(previewMonth(db, u.householdId, parseMonth(req.params.month), todayOf(req.query.date)));
  });

  /**
   * Body: { cover: [{ bucketId | null, amount }], split?: [{ bucketId, amount }], today } where cover
   * adds up to the month's toCover. Without `split`, the leftover plan's split is used.
   */
  r.post('/months/:month/close', (req, res) => {
    const u = currentUser(req);
    const cover = req.body?.cover ?? [];
    if (!Array.isArray(cover)) throw badRequest('cover must be an array');
    const split = req.body?.split;
    if (split !== undefined && split !== null && !Array.isArray(split)) throw badRequest('split must be an array');
    const close = closeMonth(db, {
      householdId: u.householdId,
      userId: u.id,
      month: parseMonth(req.params.month),
      today: todayOf(req.body?.today),
      cover: cover.map((c: any) => ({ bucketId: c?.bucketId ? String(c.bucketId) : null, amount: Number(c?.amount) })),
      split: Array.isArray(split) ? split.map((s: any) => ({ bucketId: String(s?.bucketId ?? ''), amount: Number(s?.amount) })) : undefined,
    });
    res.status(201).json({ close });
  });

  r.delete('/months/:month/close', (req, res) => {
    const u = currentUser(req);
    const month = parseMonth(req.params.month);
    reopenMonth(db, u.householdId, month);
    res.json({ reopened: month, label: monthName(month) });
  });

  /**
   * One budget for one period: totals, per-category breakdown, the transactions behind it, and
   * recent periods for comparison. ?offset=-1 is the previous period, 0 the current one.
   */
  r.get('/:id', (req, res) => {
    const u = currentUser(req);
    const current = load(u.householdId, req.params.id);
    const today = todayOf(req.query.date);
    // ?at=YYYY-MM-DD opens the period containing that date (e.g. from the month review).
    const at = optionalDate(req.query.at, 'at');
    let offset = Math.min(Math.max(parseInt(String(req.query.offset ?? '0'), 10) || 0, -520), 0);
    if (at && at <= today) {
      const target = periodContaining(current.period, current.anchor_date, at).start;
      for (offset = 0; offset > -520 && periodAt(current.period, current.anchor_date, today, offset).start > target; offset--);
    }
    const range = periodAt(current.period, current.anchor_date, today, offset);
    // The budget as it was in that period: its amount, categories and kind could have changed since.
    const termsOn = (p: PeriodRange) => termsAt(db, current, p.end < today ? p.end : today);
    const b = { ...termsOn(range), period: current.period, anchor_date: current.anchor_date };
    const scope = scopeOf(b);

    const ids = periodTransactionIds(db, scope, range);
    const txns = ids.length
      ? all<any>(db, `${TXN_SELECT} WHERE t.id IN (${ids.map(() => '?').join(',')}) ORDER BY t.date DESC, t.created_at DESC, t.rowid DESC`, ...ids)
      : [];

    // Net spending per category. Linked refunds count against the purchase's category.
    const byCategory = new Map<string, { category: string; spent: number; refunded: number; net: number; count: number }>();
    const bump = (category: string, spent: number, refunded: number) => {
      const c = byCategory.get(category) ?? { category, spent: 0, refunded: 0, net: 0, count: 0 };
      c.spent += spent;
      c.refunded += refunded;
      c.net += spent - refunded;
      if (spent) c.count++;
      byCategory.set(category, c);
    };
    for (const t of b.kind === 'income' ? [] : txns) {
      if (t.amount < 0) bump(t.category, -t.amount, 0);
      else bump(t.refund_of ? t.refund_of_category : t.category, 0, t.amount);
    }

    const history: { start: string; end: string; amount: number; spent: number; refunded: number; credits: number; received: number; net: number }[] = [];
    for (let i = HISTORY - 1; i >= 0; i--) {
      const p = periodAt(b.period, b.anchor_date, range.start, -i);
      const then = { ...termsOn(p), period: current.period, anchor_date: current.anchor_date };
      const { spent, refunded, credits, received, net } = periodTotals(db, scopeOf(then), p);
      history.push({ start: p.start, end: p.end, amount: then.amount, spent, refunded, credits, received, net });
    }

    res.json({
      budget: serializeBudget(db, current, today),
      offset,
      /** The budget's terms in the viewed period (they may differ from today's). */
      terms: { amount: b.amount, categories: JSON.parse(b.categories) as string[], kind: b.kind },
      period: periodStatus(db, b, range, today),
      categories: [...byCategory.values()].sort((a, c) => c.net - a.net),
      transactions: txns.slice(0, 500).map(serializeTxn),
      hasMoreTransactions: txns.length > 500,
      history,
    });
  });

  r.post('/', (req, res) => {
    const u = currentUser(req);
    const body = req.body ?? {};
    const period = parsePeriod(body.period ?? 'monthly');
    const kind = parseKind(body.kind ?? 'expense');
    const today = todayOf(body.today);
    const id = newId();
    const { n } = get<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM budgets WHERE household_id = ?', u.householdId)!;
    run(
      db,
      `INSERT INTO budgets (id, household_id, name, kind, icon, color, amount, period, anchor_date, categories, sort, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      u.householdId,
      requireString(body.name, 'Name', { max: 60 }),
      kind,
      optionalString(body.icon, 'Icon', 16) ?? (kind === 'income' ? '💵' : '🧾'),
      optionalString(body.color, 'Color', 20) ?? '#4F46E5',
      parseAmount(body.amount),
      period,
      optionalDate(body.anchorDate, 'anchorDate') ?? defaultAnchor(period, today),
      JSON.stringify(parseCategories(body.categories, kind)),
      n,
      u.id,
    );
    res.status(201).json({ budget: serializeBudget(db, load(u.householdId, id), today) });
  });

  r.patch('/:id', (req, res) => {
    const u = currentUser(req);
    const cur = load(u.householdId, req.params.id);
    const body = req.body ?? {};
    const today = todayOf(body.today);
    const period = body.period !== undefined ? parsePeriod(body.period) : cur.period;
    const kind = body.kind !== undefined ? parseKind(body.kind) : cur.kind;
    // Switching to income drops the spending categories; income budgets always track Income.
    const categories =
      body.categories !== undefined ? JSON.stringify(parseCategories(body.categories, kind)) : kind === 'income' ? '[]' : cur.categories;
    // Changing the period without a new anchor re-aligns it (e.g. monthly -> weekly starts on Mondays).
    const anchor =
      body.anchorDate !== undefined && body.anchorDate !== null && body.anchorDate !== ''
        ? optionalDate(body.anchorDate, 'anchorDate')!
        : period !== cur.period || body.anchorDate === null
          ? defaultAnchor(period, today)
          : cur.anchor_date;
    const amount = body.amount !== undefined ? parseAmount(body.amount) : cur.amount;
    tx(db, () => {
      // Past periods keep the terms they had; the change applies from today.
      recordTerms(db, cur.id, cur, { kind, amount, period, anchor_date: anchor, categories }, today);
      run(
        db,
        'UPDATE budgets SET name = ?, kind = ?, icon = ?, color = ?, amount = ?, period = ?, anchor_date = ?, categories = ? WHERE id = ?',
        body.name !== undefined ? requireString(body.name, 'Name', { max: 60 }) : cur.name,
        kind,
        body.icon !== undefined ? (optionalString(body.icon, 'Icon', 16) ?? cur.icon) : cur.icon,
        body.color !== undefined ? (optionalString(body.color, 'Color', 20) ?? cur.color) : cur.color,
        amount,
        period,
        anchor,
        categories,
        cur.id,
      );
    });
    res.json({ budget: serializeBudget(db, load(u.householdId, cur.id), today) });
  });

  r.delete('/:id', (req, res) => {
    const u = currentUser(req);
    const result = run(db, 'DELETE FROM budgets WHERE id = ? AND household_id = ?', req.params.id, u.householdId);
    if (!result.changes) throw notFound('Budget');
    res.status(204).end();
  });

  return r;
}
