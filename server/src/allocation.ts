/**
 * Allocation engine for pseudo savings accounts ("buckets").
 *
 * Model
 * -----
 * A bucket does not hold money itself. It holds *claims* against real accounts, recorded as a
 * ledger of entries (bucketId, accountId, ±cents). A bucket's slice of an account is the sum of
 * its entries for that account, and its balance is the sum of its slices.
 *
 * Invariants (enforced whenever money is moved):
 *   1. Only asset accounts (chequing, savings, cash, investment) can fund buckets.
 *   2. A bucket's slice of any account is never negative.
 *   3. The total claimed on an account never exceeds what the account holds:
 *        sum(slices of account) <= max(balance, 0)
 *      so the same dollar can never be promised to two buckets.
 *
 * Whatever money is left over on an account is "unassigned":
 *        unassigned(account) = max(balance, 0) - sum(slices of account)
 *
 * Invariant 3 can still break from the outside, e.g. a purchase on chequing lowers the balance
 * under what buckets claim. That is reported as a *shortfall* on the account, and
 * `planShortfallFix` gives two ways to resolve it: reduce the claims, or cover the gap with
 * unassigned money from another account.
 */

export const FUNDABLE_TYPES = new Set(['chequing', 'savings', 'cash', 'investment']);
export const LIABILITY_TYPES = new Set(['credit_card', 'loan']);

export interface AccountLite {
  id: string;
  name: string;
  type: string;
  balance: number; // cents
}

export interface EntryLite {
  bucketId: string;
  accountId: string;
  amount: number; // cents
}

export interface AccountAllocation {
  accountId: string;
  balance: number;
  fundable: boolean;
  allocated: number;
  unassigned: number;
  shortfall: number; // > 0 when buckets claim more than the account holds
}

export interface AllocationState {
  accounts: Map<string, AccountAllocation>;
  /** bucketId -> accountId -> cents */
  slices: Map<string, Map<string, number>>;
  totalAllocated: number;
  totalUnassigned: number;
  totalShortfall: number;
}

export class AllocationError extends Error {}

/** A bucket id, or null for the household's unassigned pool. */
export type Endpoint = string | null;

export interface Leg {
  accountId: string;
  amount: number; // cents, > 0
}

export function computeState(accounts: AccountLite[], entries: EntryLite[], bucketIds: string[] = []): AllocationState {
  const slices = new Map<string, Map<string, number>>();
  for (const id of bucketIds) slices.set(id, new Map());
  for (const e of entries) {
    let m = slices.get(e.bucketId);
    if (!m) slices.set(e.bucketId, (m = new Map()));
    m.set(e.accountId, (m.get(e.accountId) ?? 0) + e.amount);
  }

  const allocatedBy = new Map<string, number>();
  for (const m of slices.values()) {
    for (const [acc, amt] of m) allocatedBy.set(acc, (allocatedBy.get(acc) ?? 0) + amt);
  }

  const accState = new Map<string, AccountAllocation>();
  let totalAllocated = 0;
  let totalUnassigned = 0;
  let totalShortfall = 0;
  for (const a of accounts) {
    const fundable = FUNDABLE_TYPES.has(a.type);
    const allocated = allocatedBy.get(a.id) ?? 0;
    const capacity = fundable ? Math.max(a.balance, 0) : 0;
    const unassigned = Math.max(capacity - allocated, 0);
    const shortfall = Math.max(allocated - capacity, 0);
    accState.set(a.id, { accountId: a.id, balance: a.balance, fundable, allocated, unassigned, shortfall });
    totalAllocated += allocated;
    totalUnassigned += unassigned;
    totalShortfall += shortfall;
  }
  return { accounts: accState, slices, totalAllocated, totalUnassigned, totalShortfall };
}

export const bucketBalance = (state: AllocationState, bucketId: string) =>
  [...(state.slices.get(bucketId)?.values() ?? [])].reduce((s, v) => s + v, 0);

/** How much each account can contribute when `from` is the source. */
function sourceCapacity(state: AllocationState, from: Endpoint): Map<string, number> {
  const cap = new Map<string, number>();
  if (from === null) {
    for (const a of state.accounts.values()) if (a.fundable && a.unassigned > 0) cap.set(a.accountId, a.unassigned);
  } else {
    const slices = state.slices.get(from);
    if (!slices) throw new AllocationError('Bucket not found');
    // Taking money out of a bucket only ever lowers or moves claims, so the whole slice is usable.
    for (const [acc, amt] of slices) if (amt > 0) cap.set(acc, amt);
  }
  return cap;
}

/**
 * Split `amount` across accounts in proportion to `weights` using the largest-remainder method,
 * so legs are whole cents and add up exactly. Never gives an account more than its weight.
 */
export function proportionalSplit(amount: number, weights: Map<string, number>): Leg[] {
  const total = [...weights.values()].reduce((s, v) => s + v, 0);
  if (amount <= 0 || total <= 0) return [];
  if (amount >= total) return [...weights].filter(([, w]) => w > 0).map(([accountId, w]) => ({ accountId, amount: w }));
  const parts = [...weights].map(([accountId, w]) => {
    const exact = (amount * w) / total;
    return { accountId, amount: Math.floor(exact), rem: exact - Math.floor(exact), cap: w };
  });
  let left = amount - parts.reduce((s, p) => s + p.amount, 0);
  parts.sort((a, b) => b.rem - a.rem);
  for (const p of parts) {
    if (left <= 0) break;
    if (p.amount < p.cap) {
      p.amount++;
      left--;
    }
  }
  return parts.filter((p) => p.amount > 0).map(({ accountId, amount }) => ({ accountId, amount }));
}

export interface TransferRequest {
  from: Endpoint;
  to: Endpoint;
  /** Explicit per-account legs. If omitted, `amount` is split automatically. */
  legs?: Leg[];
  amount?: number;
}

/** Validate a transfer and return the legs to book. Throws AllocationError if it would break an invariant. */
export function planTransfer(state: AllocationState, req: TransferRequest, fmt = defaultFmt): Leg[] {
  const { from, to } = req;
  if (from === to) throw new AllocationError('Choose two different places to move money between');
  if (to !== null && !state.slices.has(to)) throw new AllocationError('Destination bucket not found');

  const cap = sourceCapacity(state, from);
  const available = [...cap.values()].reduce((s, v) => s + v, 0);
  const sourceName = from === null ? 'Unassigned' : 'this bucket';

  let legs: Leg[];
  if (req.legs && req.legs.length) {
    const merged = new Map<string, number>();
    for (const l of req.legs) {
      if (!Number.isInteger(l.amount) || l.amount < 0) throw new AllocationError('Amounts must be positive');
      if (l.amount === 0) continue;
      merged.set(l.accountId, (merged.get(l.accountId) ?? 0) + l.amount);
    }
    legs = [...merged].map(([accountId, amount]) => ({ accountId, amount }));
    for (const l of legs) {
      const acc = state.accounts.get(l.accountId);
      if (!acc) throw new AllocationError('Account not found');
      if (!acc.fundable) throw new AllocationError('Only chequing, savings, cash and investment accounts can fund buckets');
      const max = cap.get(l.accountId) ?? 0;
      if (l.amount > max) {
        throw new AllocationError(`Only ${fmt(max)} available from ${sourceName} in that account`);
      }
    }
  } else {
    const amount = req.amount ?? 0;
    if (!Number.isInteger(amount) || amount <= 0) throw new AllocationError('Enter an amount greater than zero');
    if (amount > available) throw new AllocationError(`Only ${fmt(available)} available in ${sourceName}`);
    legs = proportionalSplit(amount, cap);
  }
  if (!legs.length) throw new AllocationError('Enter an amount greater than zero');
  return legs;
}

export interface Rebalance {
  bucketId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
}

/** Move part of a bucket's claim from one account to another (e.g. chequing -> high-interest savings). */
export function validateRebalance(state: AllocationState, r: Rebalance, fmt = defaultFmt) {
  if (r.fromAccountId === r.toAccountId) throw new AllocationError('Pick two different accounts');
  if (!Number.isInteger(r.amount) || r.amount <= 0) throw new AllocationError('Enter an amount greater than zero');
  const slice = state.slices.get(r.bucketId)?.get(r.fromAccountId) ?? 0;
  if (r.amount > slice) throw new AllocationError(`This bucket only holds ${fmt(slice)} in that account`);
  const to = state.accounts.get(r.toAccountId);
  if (!to) throw new AllocationError('Account not found');
  if (!to.fundable) throw new AllocationError('That account cannot fund buckets');
  if (r.amount > to.unassigned) throw new AllocationError(`Only ${fmt(to.unassigned)} is unassigned in that account`);
}

export interface ShortfallFix {
  /** Entries to book: negative = reduce a claim, positive = add a claim. */
  entries: EntryLite[];
}

/**
 * Resolve a shortfall on `accountId`.
 *  - 'reduce': shrink every bucket's claim on the account in proportion to its size.
 *  - 'cover':  keep bucket balances, but move the uncovered part of each claim onto
 *              `coverAccountId`, using that account's unassigned money.
 */
export function planShortfallFix(
  state: AllocationState,
  accountId: string,
  strategy: 'reduce' | 'cover',
  coverAccountId?: string,
  fmt = defaultFmt,
): ShortfallFix {
  const acc = state.accounts.get(accountId);
  if (!acc) throw new AllocationError('Account not found');
  if (acc.shortfall <= 0) throw new AllocationError('This account is fully backed. Nothing to fix');

  const claims = new Map<string, number>();
  for (const [bucketId, m] of state.slices) {
    const v = m.get(accountId) ?? 0;
    if (v > 0) claims.set(bucketId, v);
  }
  const cuts = proportionalSplit(acc.shortfall, claims); // accountId field holds the bucketId here
  const entries: EntryLite[] = cuts.map((c) => ({ bucketId: c.accountId, accountId, amount: -c.amount }));

  if (strategy === 'cover') {
    if (!coverAccountId) throw new AllocationError('Choose an account to cover the shortfall from');
    const cover = state.accounts.get(coverAccountId);
    if (!cover || coverAccountId === accountId) throw new AllocationError('Choose a different account');
    if (!cover.fundable) throw new AllocationError('That account cannot fund buckets');
    if (cover.unassigned < acc.shortfall) {
      throw new AllocationError(`${fmt(cover.unassigned)} unassigned there, but ${fmt(acc.shortfall)} is needed`);
    }
    for (const c of cuts) entries.push({ bucketId: c.accountId, accountId: coverAccountId, amount: c.amount });
  }
  return { entries };
}

export function defaultFmt(cents: number) {
  const sign = cents < 0 ? '-' : '';
  return `${sign}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
