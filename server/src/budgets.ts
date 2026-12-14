/**
 * Budgets: a spending limit per recurring period, scoped to some categories (or all spending).
 *
 * Refunds are reconciled against the purchase they reverse. A refund linked to its original
 * payment (transactions.refund_of) is credited to the original's period and category, so buying
 * shoes in November and returning them in December makes November's spending net to zero and
 * leaves December untouched. Money coming back that isn't linked to a purchase yet (an unmatched
 * refund in a spending category) is credited to the period it lands in.
 */
import { all, get, newId, type DB } from './db.js';

export const PERIODS = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'] as const;
export type Period = (typeof PERIODS)[number];

/** Expense budgets cap spending; income budgets set how much you expect to earn. */
export const KINDS = ['expense', 'income'] as const;
export type BudgetKind = (typeof KINDS)[number];

/** The category income budgets track. Transfers between your own accounts are never income. */
export const INCOME_CATEGORY = 'Income';

/** Categories that are never budget spending: money in, or money moving between your own accounts. */
export const NON_SPENDING = ['Income', 'Transfer'];

export interface PeriodRange {
  start: string; // YYYY-MM-DD, inclusive
  end: string; // YYYY-MM-DD, inclusive
}

/* ---------- Calendar math on YYYY-MM-DD strings (UTC, no time zones) ---------- */

const DAY = 86_400_000;
const toDays = (iso: string) => Math.floor(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);
const fromDays = (days: number) => new Date(days * DAY).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => fromDays(toDays(iso) + n);
export const daysBetween = (a: string, b: string) => toDays(b) - toDays(a);
const mod = (a: number, n: number) => ((a % n) + n) % n;
const daysInMonth = (monthIndex: number) => new Date(Date.UTC(Math.floor(monthIndex / 12), mod(monthIndex, 12) + 1, 0)).getUTCDate();
/** monthIndex = year * 12 + zero-based month. Days past the end of a short month clamp to its last day. */
const monthStart = (monthIndex: number, day: number) =>
  `${Math.floor(monthIndex / 12)}-${String(mod(monthIndex, 12) + 1).padStart(2, '0')}-${String(Math.min(day, daysInMonth(monthIndex))).padStart(2, '0')}`;
const monthIndexOf = (iso: string) => +iso.slice(0, 4) * 12 + (+iso.slice(5, 7) - 1);

const DAY_PERIODS: Partial<Record<Period, number>> = { weekly: 7, biweekly: 14 };
const MONTH_PERIODS: Partial<Record<Period, number>> = { monthly: 1, quarterly: 3, yearly: 12 };

/**
 * The period containing `date`. Periods line up with `anchor`: weekly budgets start on the
 * anchor's weekday, biweekly every 14 days from it, monthly on its day of the month (the 31st
 * means the last day of shorter months), quarterly and yearly every 3 / 12 months from it.
 * Periods extend both ways from the anchor, so past periods can be reviewed too.
 */
export function periodContaining(period: Period, anchor: string, date: string): PeriodRange {
  const len = DAY_PERIODS[period];
  if (len) {
    const start = addDays(date, -mod(daysBetween(anchor, date), len));
    return { start, end: addDays(start, len - 1) };
  }
  const step = MONTH_PERIODS[period];
  if (!step) throw new Error(`Unknown period ${period}`);
  const day = +anchor.slice(8, 10);
  const mi = monthIndexOf(date);
  let startMi = mi - mod(mi - monthIndexOf(anchor), step);
  if (monthStart(startMi, day) > date) startMi -= step;
  return { start: monthStart(startMi, day), end: addDays(monthStart(startMi + step, day), -1) };
}

/** The period `n` periods after (or before, if negative) the one containing `date`. */
export function periodAt(period: Period, anchor: string, date: string, n: number): PeriodRange {
  let p = periodContaining(period, anchor, date);
  for (let i = 0; i < Math.abs(n); i++) p = periodContaining(period, anchor, n > 0 ? addDays(p.end, 1) : addDays(p.start, -1));
  return p;
}

/** A sensible anchor for a new budget: the start of the current week (Monday), month, quarter or year. */
export function defaultAnchor(period: Period, today: string): string {
  if (period === 'weekly' || period === 'biweekly') return addDays(today, -mod(new Date(`${today}T00:00:00Z`).getUTCDay() - 1, 7));
  if (period === 'monthly') return `${today.slice(0, 7)}-01`;
  if (period === 'quarterly') return monthStart(monthIndexOf(today) - mod(monthIndexOf(today), 3), 1);
  return `${today.slice(0, 4)}-01-01`;
}

/* ---------- Totals ---------- */

export interface BudgetScope {
  householdId: string;
  /** Defaults to expense. Income budgets track the Income category and ignore `categories`. */
  kind?: BudgetKind;
  /** Expense budgets: empty = every spending category. */
  categories: string[];
}

export interface PeriodTotals {
  /** Money out in the period. */
  spent: number;
  /** Refunds linked to purchases in the period, whenever the refund itself arrived. */
  refunded: number;
  /** Unmatched money back (refunds not linked to a purchase yet) that arrived in the period. */
  credits: number;
  /** Income budgets: money in (net of reversals) categorized as Income. Always 0 for expense budgets. */
  received: number;
  /** Expense: spent - refunded - credits. Income: received. */
  net: number;
  count: number;
}

function scopeSql(scope: BudgetScope, alias: string): { sql: string; params: string[] } {
  if (scope.categories.length) return { sql: `${alias}.category IN (${scope.categories.map(() => '?').join(',')})`, params: scope.categories };
  return { sql: `${alias}.category NOT IN (${NON_SPENDING.map(() => '?').join(',')})`, params: NON_SPENDING };
}

export function periodTotals(db: DB, scope: BudgetScope, range: PeriodRange): PeriodTotals {
  if (scope.kind === 'income') {
    const [inc] = all<{ received: number; count: number }>(
      db,
      `SELECT COALESCE(SUM(t.amount), 0) AS received, COUNT(*) AS count FROM transactions t
        WHERE t.household_id = ? AND t.category = ? AND t.date BETWEEN ? AND ?`,
      scope.householdId, INCOME_CATEGORY, range.start, range.end,
    );
    return { spent: 0, refunded: 0, credits: 0, received: inc!.received, net: inc!.received, count: inc!.count };
  }
  const s = scopeSql(scope, 't');
  const o = scopeSql(scope, 'o');
  const [row] = all<{ spent: number; count: number }>(
    db,
    `SELECT COALESCE(SUM(-t.amount), 0) AS spent, COUNT(*) AS count FROM transactions t
      WHERE t.household_id = ? AND t.amount < 0 AND t.date BETWEEN ? AND ? AND ${s.sql}`,
    scope.householdId, range.start, range.end, ...s.params,
  );
  const [linked] = all<{ amount: number }>(
    db,
    `SELECT COALESCE(SUM(r.amount), 0) AS amount FROM transactions r JOIN transactions o ON o.id = r.refund_of
      WHERE r.household_id = ? AND o.date BETWEEN ? AND ? AND ${o.sql}`,
    scope.householdId, range.start, range.end, ...o.params,
  );
  const [unlinked] = all<{ amount: number }>(
    db,
    `SELECT COALESCE(SUM(t.amount), 0) AS amount FROM transactions t
      WHERE t.household_id = ? AND t.amount > 0 AND t.refund_of IS NULL AND t.date BETWEEN ? AND ? AND ${s.sql}`,
    scope.householdId, range.start, range.end, ...s.params,
  );
  return {
    spent: row!.spent,
    refunded: linked!.amount,
    credits: unlinked!.amount,
    received: 0,
    net: row!.spent - linked!.amount - unlinked!.amount,
    count: row!.count,
  };
}

/** Transactions that make up a budget period: purchases, refunds linked to them, and unmatched credits. */
export function periodTransactionIds(db: DB, scope: BudgetScope, range: PeriodRange): string[] {
  if (scope.kind === 'income') {
    return all<{ id: string }>(
      db,
      'SELECT t.id FROM transactions t WHERE t.household_id = ? AND t.category = ? AND t.date BETWEEN ? AND ?',
      scope.householdId, INCOME_CATEGORY, range.start, range.end,
    ).map((r) => r.id);
  }
  const s = scopeSql(scope, 't');
  const o = scopeSql(scope, 'o');
  return all<{ id: string }>(
    db,
    `SELECT t.id FROM transactions t
      WHERE t.household_id = ? AND t.date BETWEEN ? AND ? AND ${s.sql} AND (t.amount < 0 OR t.refund_of IS NULL)
     UNION
     SELECT r.id FROM transactions r JOIN transactions o ON o.id = r.refund_of
      WHERE r.household_id = ? AND o.date BETWEEN ? AND ? AND ${o.sql}`,
    scope.householdId, range.start, range.end, ...s.params,
    scope.householdId, range.start, range.end, ...o.params,
  ).map((r) => r.id);
}

/* ---------- Plan: does expected income cover the spending budgets? ---------- */

const PER_MONTH: Record<Period, number> = { weekly: 52 / 12, biweekly: 26 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };

/** A per-period amount expressed per month, in whole cents ($100/week is about $433.33/month). */
export const monthlyEquivalent = (amount: number, period: Period) => Math.round(amount * PER_MONTH[period]);

export interface PlanBudget {
  id: string;
  name: string;
  kind: BudgetKind;
  amount: number;
  period: Period;
  categories: string[];
}

export interface BudgetPlan {
  /** Everything per month. */
  income: number;
  expenses: number;
  /** income - expenses; negative means the spending budgets aren't covered. */
  surplus: number;
  covered: boolean;
  hasIncome: boolean;
  /** All-spending budgets (e.g. "Everything") already include category budgets, so the two aren't added together. */
  umbrella: { names: string[]; monthly: number; categoryMonthly: number } | null;
  /** Category budgets that share categories, so some spending may be planned twice. */
  overlaps: { names: [string, string]; categories: string[] }[];
}

/**
 * Compare expected income with planned spending, per month. Expense budgets can overlap: an
 * all-spending budget contains every category budget, so planned spending is the larger of the
 * two rather than their sum. Category budgets sharing a category are summed but reported.
 */
export function budgetPlan(budgets: PlanBudget[]): BudgetPlan {
  const monthly = (b: PlanBudget) => monthlyEquivalent(b.amount, b.period);
  const income = budgets.filter((b) => b.kind === 'income').reduce((s, b) => s + monthly(b), 0);
  const expense = budgets.filter((b) => b.kind !== 'income');
  const all = expense.filter((b) => b.categories.length === 0);
  const scoped = expense.filter((b) => b.categories.length > 0);
  const allMonthly = all.reduce((s, b) => s + monthly(b), 0);
  const scopedMonthly = scoped.reduce((s, b) => s + monthly(b), 0);
  const expenses = all.length ? Math.max(allMonthly, scopedMonthly) : scopedMonthly;

  const overlaps: BudgetPlan['overlaps'] = [];
  for (let i = 0; i < scoped.length; i++) {
    for (let j = i + 1; j < scoped.length; j++) {
      const shared = scoped[i]!.categories.filter((c) => scoped[j]!.categories.includes(c));
      if (shared.length) overlaps.push({ names: [scoped[i]!.name, scoped[j]!.name], categories: shared });
    }
  }
  return {
    income,
    expenses,
    surplus: income - expenses,
    covered: income >= expenses,
    hasIncome: income > 0,
    umbrella: all.length && scoped.length ? { names: all.map((b) => b.name), monthly: allMonthly, categoryMonthly: scopedMonthly } : null,
    overlaps,
  };
}

/* ---------- Budget history ---------- */

/** The parts of a budget that can change over time. */
export interface BudgetTerms {
  kind: BudgetKind;
  amount: number;
  period: Period;
  anchor_date: string;
  categories: string; // JSON
}

export const SINCE_THE_START = '0001-01-01';

/** A budget's terms on `date`: the version in effect then, or the current row if it was never edited. */
export function termsAt<T extends BudgetTerms & { id: string }>(db: DB, budget: T, date: string): T {
  const v =
    get<BudgetTerms>(db, 'SELECT kind, amount, period, anchor_date, categories FROM budget_versions WHERE budget_id = ? AND effective_from <= ? ORDER BY effective_from DESC LIMIT 1', budget.id, date) ??
    get<BudgetTerms>(db, 'SELECT kind, amount, period, anchor_date, categories FROM budget_versions WHERE budget_id = ? ORDER BY effective_from LIMIT 1', budget.id);
  return v ? { ...budget, ...v } : budget;
}

/**
 * Record a change to a budget's terms, effective `from` (a date). The first change also records
 * the terms it had until then, so earlier periods keep showing them.
 */
export function recordTerms(db: DB, budgetId: string, before: BudgetTerms, after: BudgetTerms, from: string) {
  const same = (a: BudgetTerms, b: BudgetTerms) =>
    a.kind === b.kind && a.amount === b.amount && a.period === b.period && a.anchor_date === b.anchor_date && a.categories === b.categories;
  if (same(before, after)) return;
  const insert = db.prepare(
    `INSERT OR REPLACE INTO budget_versions (id, budget_id, effective_from, kind, amount, period, anchor_date, categories) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  if (!get(db, 'SELECT 1 FROM budget_versions WHERE budget_id = ?', budgetId)) {
    insert.run(newId(), budgetId, SINCE_THE_START, before.kind, before.amount, before.period, before.anchor_date, before.categories);
  }
  insert.run(newId(), budgetId, from, after.kind, after.amount, after.period, after.anchor_date, after.categories);
}

/** The household's budgets as plan input, with the terms in effect on `asOf` (default: current). */
export function loadPlanBudgets(db: DB, householdId: string, asOf?: string): (PlanBudget & { icon: string; color: string })[] {
  return all<BudgetTerms & { id: string; name: string; icon: string; color: string }>(
    db,
    'SELECT id, name, icon, color, kind, amount, period, anchor_date, categories FROM budgets WHERE household_id = ? ORDER BY sort, created_at',
    householdId,
  )
    .map((b) => (asOf ? termsAt(db, b, asOf) : b))
    .map((b) => ({ id: b.id, name: b.name, icon: b.icon, color: b.color, kind: b.kind, amount: b.amount, period: b.period, categories: JSON.parse(b.categories) as string[] }));
}

/**
 * Net spending per category in a date range, reconciled like budgets: purchases, minus refunds
 * linked to them (by the purchase's category and date), minus unmatched money back.
 */
export function spendingByCategory(db: DB, householdId: string, range: PeriodRange): Map<string, number> {
  const out = new Map<string, number>();
  const add = (rows: { category: string; amount: number }[], sign: number) => {
    for (const r of rows) out.set(r.category, (out.get(r.category) ?? 0) + sign * r.amount);
  };
  const excluded = NON_SPENDING.map(() => '?').join(',');
  add(all(db, `SELECT category, SUM(-amount) AS amount FROM transactions WHERE household_id = ? AND amount < 0 AND date BETWEEN ? AND ? AND category NOT IN (${excluded}) GROUP BY category`,
    householdId, range.start, range.end, ...NON_SPENDING), 1);
  add(all(db, `SELECT o.category, SUM(r.amount) AS amount FROM transactions r JOIN transactions o ON o.id = r.refund_of
                WHERE r.household_id = ? AND o.date BETWEEN ? AND ? AND o.category NOT IN (${excluded}) GROUP BY o.category`,
    householdId, range.start, range.end, ...NON_SPENDING), -1);
  add(all(db, `SELECT category, SUM(amount) AS amount FROM transactions WHERE household_id = ? AND amount > 0 AND refund_of IS NULL AND date BETWEEN ? AND ? AND category NOT IN (${excluded}) GROUP BY category`,
    householdId, range.start, range.end, ...NON_SPENDING), -1);
  return out;
}

/* ---------- Refund matching ---------- */

/** Descriptions that announce money coming back. "Tax refund" is income, not a returned purchase. */
const REFUND_WORDS = /\b(refund|refunded|return|returned|reversal|reversed|chargeback|credit voucher|purchase credit)\b/i;
const NOT_A_REFUND = /\btax refund\b|\bcra\b|\birs\b/i;

export const looksLikeRefund = (description: string) => REFUND_WORDS.test(description) && !NOT_A_REFUND.test(description);

const STOP = new Set(['refund', 'refunded', 'return', 'returned', 'reversal', 'reversed', 'credit', 'purchase', 'payment', 'the', 'and', 'for', 'www', 'com', 'inc', 'ltd', 'store', 'online', 'pos', 'debit', 'visa', 'card']);
/** Merchant words in a bank description: "AMZN Mktp CA*2K4 REFUND" -> ["amzn", "mktp"]. */
export function merchantTokens(description: string): string[] {
  return [...new Set(description.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

export interface RefundCandidate {
  id: string;
  accountId: string;
  date: string;
  description: string;
  amount: number;
  category: string;
  /** How much of the purchase hasn't been refunded yet (positive cents). */
  refundable: number;
  score: number;
  reasons: string[];
}

/**
 * Purchases a refund could be returning, best first. Candidates are money-out transactions on
 * or before the refund date (within `lookbackDays`), with enough left unrefunded to absorb it.
 */
export function refundCandidates(
  db: DB,
  householdId: string,
  refund: { id: string; account_id: string; date: string; description: string; amount: number },
  { lookbackDays = 180, limit = 8 } = {},
): RefundCandidate[] {
  const rows = all<{ id: string; account_id: string; date: string; description: string; amount: number; category: string; refunded: number }>(
    db,
    `SELECT t.id, t.account_id, t.date, t.description, t.amount, t.category,
            COALESCE((SELECT SUM(r.amount) FROM transactions r WHERE r.refund_of = t.id AND r.id <> ?), 0) AS refunded
       FROM transactions t
      WHERE t.household_id = ? AND t.amount < 0 AND t.category <> 'Transfer' AND t.date BETWEEN ? AND ?`,
    refund.id, householdId, addDays(refund.date, -lookbackDays), refund.date,
  );
  const tokens = merchantTokens(refund.description);
  return rows
    .map((t) => {
      const refundable = -t.amount - t.refunded;
      const reasons: string[] = [];
      let score = 0;
      const shared = merchantTokens(t.description).filter((w) => tokens.some((x) => x === w || (x.length >= 4 && w.startsWith(x)) || (w.length >= 4 && x.startsWith(w))));
      if (shared.length) {
        score += 50;
        reasons.push('Same merchant');
      }
      if (refundable === refund.amount) {
        score += 35;
        reasons.push('Exact amount');
      }
      if (t.account_id === refund.account_id) {
        score += 10;
        reasons.push('Same account');
      }
      score += Math.max(0, 10 - daysBetween(t.date, refund.date) / 9); // recent purchases first
      return { id: t.id, accountId: t.account_id, date: t.date, description: t.description, amount: t.amount, category: t.category, refundable, score: Math.round(score), reasons };
    })
    .filter((c) => c.refundable >= refund.amount && (c.reasons.includes('Same merchant') || c.reasons.includes('Exact amount')))
    .sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1))
    .slice(0, limit);
}
