import { all, get, type DB } from './db.js';
import { computeState, type AccountLite, type AllocationState } from './allocation.js';
import { notFound } from './errors.js';

export interface AccountRow {
  id: string;
  household_id: string;
  name: string;
  type: string;
  institution: string | null;
  owner_user_id: string | null;
  opening_balance: number;
  color: string | null;
  created_at: string;
  balance: number;
  txn_count: number;
  last_txn_date: string | null;
}

export function listAccounts(db: DB, householdId: string): AccountRow[] {
  return all<AccountRow>(
    db,
    `SELECT a.*,
            a.opening_balance + COALESCE(SUM(t.amount), 0) AS balance,
            COUNT(t.id) AS txn_count,
            MAX(t.date) AS last_txn_date
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id
      WHERE a.household_id = ?
      GROUP BY a.id
      ORDER BY a.created_at`,
    householdId,
  );
}

export function getAccount(db: DB, householdId: string, accountId: string): AccountRow {
  const row = get<AccountRow>(
    db,
    `SELECT a.*,
            a.opening_balance + COALESCE((SELECT SUM(amount) FROM transactions WHERE account_id = a.id), 0) AS balance,
            (SELECT COUNT(*) FROM transactions WHERE account_id = a.id) AS txn_count,
            (SELECT MAX(date) FROM transactions WHERE account_id = a.id) AS last_txn_date
       FROM accounts a WHERE a.id = ? AND a.household_id = ?`,
    accountId,
    householdId,
  );
  if (!row) throw notFound('Account');
  return row;
}

export interface BucketRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  target_amount: number | null;
  target_date: string | null;
  /** % of each month's leftover this bucket receives. */
  leftover_share: number;
  sort: number;
  created_at: string;
}

export function loadAllocation(db: DB, householdId: string) {
  const accounts = listAccounts(db, householdId);
  const buckets = all<BucketRow>(db, 'SELECT * FROM buckets WHERE household_id = ? ORDER BY sort, created_at', householdId);
  const entries = all<{ bucketId: string; accountId: string; amount: number }>(
    db,
    `SELECT bucket_id AS bucketId, account_id AS accountId, SUM(amount) AS amount
       FROM bucket_entries WHERE household_id = ? GROUP BY bucket_id, account_id`,
    householdId,
  );
  const lite: AccountLite[] = accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, balance: a.balance }));
  const state: AllocationState = computeState(lite, entries, buckets.map((b) => b.id));
  return { accounts, buckets, state };
}

export function serializeAccount(a: AccountRow, state: AllocationState) {
  const alloc = state.accounts.get(a.id)!;
  return {
    id: a.id,
    name: a.name,
    type: a.type,
    institution: a.institution,
    ownerUserId: a.owner_user_id,
    color: a.color,
    balance: a.balance,
    transactionCount: a.txn_count,
    lastTransactionDate: a.last_txn_date,
    fundable: alloc.fundable,
    allocated: alloc.allocated,
    unassigned: alloc.unassigned,
    shortfall: alloc.shortfall,
    createdAt: a.created_at,
  };
}

export function serializeBucket(b: BucketRow, state: AllocationState) {
  const slices = state.slices.get(b.id) ?? new Map<string, number>();
  const allocations = [...slices]
    .filter(([, amt]) => amt !== 0)
    .map(([accountId, amount]) => ({ accountId, amount }))
    .sort((x, y) => y.amount - x.amount);
  const balance = allocations.reduce((s, a) => s + a.amount, 0);
  // Part of this bucket that sits on accounts that are short, i.e. claims not backed by real money.
  let unbacked = 0;
  for (const { accountId, amount } of allocations) {
    const acc = state.accounts.get(accountId);
    if (acc && acc.shortfall > 0 && acc.allocated > 0) unbacked += Math.round((acc.shortfall * amount) / acc.allocated);
  }
  return {
    id: b.id,
    name: b.name,
    icon: b.icon,
    color: b.color,
    targetAmount: b.target_amount,
    targetDate: b.target_date,
    leftoverShare: b.leftover_share,
    balance,
    unbacked,
    allocations,
    createdAt: b.created_at,
  };
}
