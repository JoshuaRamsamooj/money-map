/**
 * Closing a month: its actual leftover goes into buckets.
 *
 * Every bucket can take a share (%) of the monthly leftover; whatever isn't shared stays Unassigned.
 * When a month ends:
 *
 *   leftover   = income received - spending (net of refunds, reconciled as in budgets)
 *   overspend  = spending beyond what the spending budgets planned for the month (0 if none)
 *   base       = leftover + overspend   (what would have been left had spending stayed on budget)
 *
 * `base` is split by the shares, and the overspend, plus any part of `base` below zero, is
 * charged to buckets (or Unassigned) the user picks. So going over budget doesn't quietly shrink
 * every goal; you decide which one pays for it. Split minus charges always equals the leftover.
 *
 * Bookings go through the bucket engine as ordinary transfers (withdrawals first, then deposits),
 * so its invariants hold: nothing is promised twice and only money that is really there is assigned.
 */
import { all, get, newId, run, tx, type DB } from './db.js';
import { badRequest } from './errors.js';
import { AllocationError, bucketBalance, defaultFmt as fmt, planTransfer } from './allocation.js';
import { loadAllocation } from './services.js';
import { budgetPlan, daysBetween, loadPlanBudgets, monthlyEquivalent, periodTotals, spendingByCategory, type PeriodRange } from './budgets.js';

export interface Share {
  bucketId: string;
  percent: number;
}

/**
 * Split `total` by percentage shares in whole cents (largest remainder), so the parts add up to
 * exactly round(total x sum of shares). The rest of `total` stays unassigned.
 */
export function splitByShares(total: number, shares: Share[]): Map<string, number> {
  const out = new Map<string, number>();
  const active = shares.filter((s) => s.percent > 0);
  const sum = active.reduce((t, s) => t + s.percent, 0);
  if (total <= 0 || sum <= 0) return out;
  const target = Math.round((total * Math.min(sum, 100)) / 100);
  const parts = active.map((s) => {
    const exact = (target * s.percent) / sum;
    return { id: s.bucketId, amount: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = target - parts.reduce((t, p) => t + p.amount, 0);
  for (const p of [...parts].sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break;
    p.amount++;
    left--;
  }
  for (const p of parts) if (p.amount > 0) out.set(p.id, p.amount);
  return out;
}

export interface CloseMath {
  leftover: number;
  overspend: number;
  /** Split by shares. */
  toSplit: number;
  /** Must be charged to buckets or Unassigned. */
  toCover: number;
  split: Map<string, number>;
  keptUnassigned: number;
}

export function closeMath(a: { income: number; spending: number; plannedSpending: number | null; shares: Share[] }): CloseMath {
  const leftover = a.income - a.spending;
  const overspend = a.plannedSpending === null ? 0 : Math.max(0, a.spending - a.plannedSpending);
  const base = leftover + overspend;
  const toSplit = Math.max(0, base);
  const toCover = overspend + Math.max(0, -base);
  const split = splitByShares(toSplit, a.shares);
  const keptUnassigned = toSplit - [...split.values()].reduce((t, v) => t + v, 0);
  return { leftover, overspend, toSplit, toCover, split, keptUnassigned };
}

/* ---------- Months ---------- */

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export function monthRange(month: string): PeriodRange {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { start: `${month}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}
export const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const previousMonth = (today: string) => {
  const [y, m] = today.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

interface CloseRow {
  id: string;
  month: string;
  income: number;
  spending: number;
  planned_income: number;
  planned_spending: number | null;
  leftover: number;
  overspend: number;
  moves: string;
  transfer_ids: string;
  created_at: string;
  user_name: string | null;
}

export const serializeClose = (c: CloseRow) => ({
  id: c.id,
  month: c.month,
  income: c.income,
  spending: c.spending,
  plannedIncome: c.planned_income,
  plannedSpending: c.planned_spending,
  leftover: c.leftover,
  overspend: c.overspend,
  moves: JSON.parse(c.moves) as { bucketId: string; name: string; amount: number }[],
  createdAt: c.created_at,
  userName: c.user_name,
});

export function getClose(db: DB, householdId: string, month: string) {
  return get<CloseRow>(
    db,
    'SELECT c.*, u.name AS user_name FROM month_closes c LEFT JOIN users u ON u.id = c.created_by WHERE c.household_id = ? AND c.month = ?',
    householdId,
    month,
  );
}

export function listCloses(db: DB, householdId: string) {
  return all<CloseRow>(
    db,
    'SELECT c.*, u.name AS user_name FROM month_closes c LEFT JOIN users u ON u.id = c.created_by WHERE c.household_id = ? ORDER BY c.month DESC LIMIT 24',
    householdId,
  ).map(serializeClose);
}

type RowStatus = 'ok' | 'warning' | 'over' | 'pending' | 'short';

/**
 * Everything needed to review or close a month, from current data and the budgets as they were
 * that month. Budgets on other periods are compared through their monthly equivalent, the same
 * conversion the plan uses. Spending outside every budget is listed as "unbudgeted" and still
 * counts toward the month's spending.
 */
export function previewMonth(db: DB, householdId: string, month: string, today: string) {
  const range = monthRange(month);
  const ended = range.end < today;
  const asOf = ended ? range.end : today;
  const planBudgets = loadPlanBudgets(db, householdId, asOf);
  const plan = budgetPlan(planBudgets);
  const spendingBudgets = planBudgets.filter((b) => b.kind !== 'income');
  const hasSpendingBudgets = spendingBudgets.length > 0;
  const income = periodTotals(db, { householdId, kind: 'income', categories: [] }, range).received;
  const byCategory = spendingByCategory(db, householdId, range);
  const spending = [...byCategory.values()].reduce((t, v) => t + v, 0);
  const plannedSpending = hasSpendingBudgets ? plan.expenses : null;

  // Spending in categories no budget covers. None when an all-spending budget exists.
  const covered = new Set(spendingBudgets.flatMap((b) => b.categories));
  const coversAll = spendingBudgets.some((b) => b.categories.length === 0);
  const unbudgeted = coversAll
    ? []
    : [...byCategory].filter(([c, v]) => !covered.has(c) && v !== 0).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);

  // Each budget against the month.
  const daysTotal = daysBetween(range.start, range.end) + 1;
  const elapsed = ended ? 1 : Math.min(Math.max(daysBetween(range.start, today) + 1, 0), daysTotal) / daysTotal;
  const rows = planBudgets.map((b) => {
    const monthly = monthlyEquivalent(b.amount, b.period);
    const totals = periodTotals(db, { householdId, kind: b.kind, categories: b.categories }, range);
    const actual = totals.net;
    let status: RowStatus;
    if (b.kind === 'income') status = actual >= monthly ? 'ok' : ended ? 'short' : 'pending';
    else {
      const projected = elapsed >= 0.25 ? actual / elapsed : null;
      status = actual > monthly ? 'over' : actual >= monthly * 0.9 || (!ended && projected !== null && projected > monthly) ? 'warning' : 'ok';
    }
    return { id: b.id, name: b.name, icon: b.icon, color: b.color, kind: b.kind, period: b.period, amount: b.amount, categories: b.categories, monthly, actual, refunded: b.kind === 'income' ? 0 : totals.refunded + totals.credits, status };
  });

  const { buckets, state } = loadAllocation(db, householdId);
  const shares = buckets.map((b) => ({ bucketId: b.id, percent: b.leftover_share }));
  const math = closeMath({ income, spending, plannedSpending, shares });
  const close = getClose(db, householdId, month);

  return {
    month,
    label: monthName(month),
    ...range,
    ended,
    closed: close ? serializeClose(close) : null,
    income: { expected: plan.income, received: income },
    spending: {
      planned: plannedSpending,
      actual: spending,
      unbudgeted,
      unbudgetedTotal: unbudgeted.reduce((t, u) => t + u.amount, 0),
    },
    budgets: rows,
    leftover: math.leftover,
    overspend: math.overspend,
    toSplit: math.toSplit,
    toCover: math.toCover,
    keptUnassigned: math.keptUnassigned,
    split: buckets
      .filter((b) => b.leftover_share > 0)
      .map((b) => ({ bucketId: b.id, name: b.name, icon: b.icon, color: b.color, percent: b.leftover_share, amount: math.split.get(b.id) ?? 0 })),
    buckets: buckets.map((b) => ({ id: b.id, name: b.name, icon: b.icon, color: b.color, balance: bucketBalance(state, b.id) })),
    unassigned: state.totalUnassigned,
  };
}

/**
 * Close a month: book the split, minus the overspend charged to the buckets the user chose.
 * `cover` lists where the overspend came from (bucketId null = Unassigned) and must add up to
 * exactly `toCover`. `split` optionally replaces the leftover plan's split for this month: any
 * buckets, adding up to at most `toSplit`; the rest stays Unassigned.
 */
export function closeMonth(
  db: DB,
  a: {
    householdId: string;
    userId: string;
    month: string;
    today: string;
    cover: { bucketId: string | null; amount: number }[];
    split?: { bucketId: string; amount: number }[];
  },
) {
  try {
    return tx(db, () => {
      const p = previewMonth(db, a.householdId, a.month, a.today);
      if (!p.ended) throw badRequest(`${p.label} isn't over yet`);
      if (p.closed) throw badRequest(`${p.label} is already closed`);
      const bucketIds = new Set(p.buckets.map((b) => b.id));
      const name = (id: string) => p.buckets.find((b) => b.id === id)!.name;
      const charges = new Map<string, number>();
      let charged = 0;
      for (const c of a.cover) {
        if (!Number.isInteger(c.amount) || c.amount < 0) throw badRequest('Amounts must be whole cents, zero or more');
        if (c.bucketId !== null && !bucketIds.has(c.bucketId)) throw badRequest('Bucket not found');
        charged += c.amount;
        if (c.bucketId !== null && c.amount > 0) charges.set(c.bucketId, (charges.get(c.bucketId) ?? 0) + c.amount);
      }
      if (charged !== p.toCover) {
        throw badRequest(p.toCover > 0 ? `Choose where all ${fmt(p.toCover)} of the overspending came from (${fmt(charged)} chosen)` : 'Nothing to cover this month');
      }

      // Net change per bucket: its share of the split, minus what it pays toward the overspend.
      const net = new Map<string, number>();
      if (a.split) {
        let total = 0;
        for (const s of a.split) {
          if (!Number.isInteger(s.amount) || s.amount < 0) throw badRequest('Amounts must be whole cents, zero or more');
          if (!bucketIds.has(s.bucketId)) throw badRequest('Bucket not found');
          total += s.amount;
          if (s.amount > 0) net.set(s.bucketId, (net.get(s.bucketId) ?? 0) + s.amount);
        }
        if (total > p.toSplit) throw badRequest(`The split adds up to ${fmt(total)}, more than the ${fmt(p.toSplit)} there is to split`);
      } else {
        for (const s of p.split) net.set(s.bucketId, s.amount);
      }
      for (const [id, amt] of charges) net.set(id, (net.get(id) ?? 0) - amt);

      const transferIds: string[] = [];
      const book = (bucketId: string, amount: number) => {
        const { state } = loadAllocation(db, a.householdId);
        const from = amount < 0 ? bucketId : null;
        const to = amount < 0 ? null : bucketId;
        const legs = planTransfer(state, { from, to, amount: Math.abs(amount) });
        const transferId = newId();
        const note = amount < 0 ? `Covered ${p.label} overspending` : `${p.label} leftover`;
        const insert = db.prepare(
          `INSERT INTO bucket_entries (id, household_id, bucket_id, account_id, amount, transfer_id, kind, note, user_id) VALUES (?, ?, ?, ?, ?, ?, 'close', ?, ?)`,
        );
        for (const l of legs) insert.run(newId(), a.householdId, bucketId, l.accountId, amount < 0 ? -l.amount : l.amount, transferId, note, a.userId);
        transferIds.push(transferId);
      };
      const moves = [...net].filter(([, v]) => v !== 0);
      // Withdrawals first: they free up money the deposits may need.
      for (const [id, amt] of moves.filter(([, v]) => v < 0)) book(id, amt);
      for (const [id, amt] of moves.filter(([, v]) => v > 0)) book(id, amt);

      const id = newId();
      run(
        db,
        `INSERT INTO month_closes (id, household_id, month, income, spending, planned_income, planned_spending, leftover, overspend, moves, transfer_ids, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, a.householdId, a.month, p.income.received, p.spending.actual, p.income.expected, p.spending.planned, p.leftover, p.overspend,
        JSON.stringify(moves.map(([bucketId, amount]) => ({ bucketId, name: name(bucketId), amount }))), JSON.stringify(transferIds), a.userId,
      );
      return serializeClose(getClose(db, a.householdId, a.month)!);
    });
  } catch (e) {
    if (e instanceof AllocationError) throw badRequest(e.message);
    throw e;
  }
}

/** Undo a close by removing what it booked, as long as that money hasn't since been moved on. */
export function reopenMonth(db: DB, householdId: string, month: string) {
  tx(db, () => {
    const c = getClose(db, householdId, month);
    if (!c) throw badRequest(`${monthName(month)} isn't closed`);
    const ids = JSON.parse(c.transfer_ids) as string[];
    if (ids.length) run(db, `DELETE FROM bucket_entries WHERE household_id = ? AND transfer_id IN (${ids.map(() => '?').join(',')})`, householdId, ...ids);
    const { state } = loadAllocation(db, householdId);
    for (const slices of state.slices.values()) {
      for (const v of slices.values()) {
        if (v < 0) throw badRequest(`Money from closing ${monthName(month)} has since been moved out of its buckets, so it can't be undone`);
      }
    }
    run(db, 'DELETE FROM month_closes WHERE id = ?', c.id);
  });
}
