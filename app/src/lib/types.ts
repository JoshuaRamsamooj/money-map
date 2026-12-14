export type AccountType = 'chequing' | 'savings' | 'credit_card' | 'investment' | 'cash' | 'loan';

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface Member {
  id: string;
  name: string;
  email: string;
}

export interface Profile {
  user: User;
  household: { id: string; name: string; members: Member[] };
  outgoingInvites: { id: string; email: string; createdAt: string; inviterName: string }[];
  incomingInvites: { id: string; createdAt: string; inviterName: string; inviterEmail: string; householdName: string }[];
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  institution: string | null;
  ownerUserId: string | null;
  color: string | null;
  balance: number;
  transactionCount: number;
  lastTransactionDate: string | null;
  fundable: boolean;
  allocated: number;
  unassigned: number;
  shortfall: number;
  createdAt: string;
}

export interface AccountsResponse {
  accounts: Account[];
  totals: { assets: number; liabilities: number; netWorth: number };
}

export interface AccountDetail {
  account: Account;
  claims: { bucketId: string; name: string; icon: string; color: string; amount: number }[];
}

export interface Transaction {
  id: string;
  accountId: string;
  accountName: string;
  date: string;
  description: string;
  amount: number;
  category: string;
  notes: string | null;
  source: string;
  createdAt: string;
  /** On a refund: the purchase it reverses. */
  refundOf: { id: string; description: string; date: string; amount: number; category: string } | null;
  /** On a purchase: how much has been refunded so far (positive cents). */
  refunded: number;
}

export interface Bucket {
  id: string;
  name: string;
  icon: string;
  color: string;
  targetAmount: number | null;
  targetDate: string | null;
  /** % of each month's leftover this bucket gets when a month is closed. */
  leftoverShare: number;
  balance: number;
  unbacked: number;
  allocations: { accountId: string; amount: number }[];
  createdAt: string;
}

export interface BucketsResponse {
  buckets: Bucket[];
  accounts: Account[];
  unassigned: { total: number; byAccount: { accountId: string; amount: number }[] };
  totals: { allocated: number; unassigned: number; shortfall: number; fundable: number };
}

export interface BucketHistoryItem {
  id: string;
  kind: 'deposit' | 'withdraw' | 'move' | 'rebalance' | 'adjust' | 'close';
  note: string | null;
  createdAt: string;
  userName: string | null;
  counterparty: string | null;
  total: number;
  legs: { accountId: string; accountName: string; amount: number }[];
}

export interface Cashflow {
  months: { month: string; income: number; expenses: number; net: number; count: number }[];
  selectedMonth: string;
  categories: { category: string; amount: number; count: number }[];
  incomeSources: { category: string; amount: number; count: number }[];
  averages: { income: number; expenses: number; net: number };
  savingsRate: number | null;
}

export interface CsvMapping {
  hasHeader: boolean;
  date: number;
  description: number;
  amount?: number | null;
  debit?: number | null;
  credit?: number | null;
  balance?: number | null;
  dateFormat: 'YMD' | 'MDY' | 'DMY';
  invert: boolean;
}

export interface ImportPreview {
  columns: string[];
  sampleRows: string[][];
  mapping: CsvMapping;
  count: number;
  errorCount: number;
  errors: { row: number; message: string }[];
  moneyIn: number;
  moneyOut: number;
  dateRange: { from: string; to: string } | null;
  suggestedEndingBalance: number | null;
  transactions: { date: string; description: string; amount: number; balance?: number }[];
}

export interface ImportResult {
  importId: string;
  total: number;
  imported: number;
  duplicates: number;
  errors: number;
  balance: number;
}

export interface ImportRecord {
  id: string;
  accountId: string;
  accountName: string;
  source: string;
  filename: string | null;
  totalRows: number;
  imported: number;
  duplicates: number;
  errors: number;
  createdAt: string;
  userName: string | null;
}

export type BudgetPeriod = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
/** expense = a spending limit; income = how much you expect to earn. */
export type BudgetKind = 'expense' | 'income';

export interface BudgetPeriodStatus {
  start: string;
  end: string;
  /** Money out in the period. */
  spent: number;
  /** Refunds matched to purchases in this period, whenever they arrived. */
  refunded: number;
  /** Money back in the period that isn't matched to a purchase yet. */
  credits: number;
  /** Income budgets: money in categorized as Income. 0 for expense budgets. */
  received: number;
  /** Expense: spent - refunded - credits. Income: received. */
  net: number;
  count: number;
  /** Expense: left to spend. Income: still to come (negative = more than expected). */
  remaining: number;
  progress: number;
  daysTotal: number;
  daysElapsed: number;
  daysLeft: number;
  dailyAllowance: number;
  projected: number | null;
  /** Expense: ok | warning | over. Income: ok (received in full) | pending | short. */
  status: 'ok' | 'warning' | 'over' | 'pending' | 'short';
}

export interface Budget {
  id: string;
  name: string;
  kind: BudgetKind;
  icon: string;
  color: string;
  amount: number;
  period: BudgetPeriod;
  anchorDate: string;
  /** Empty = all spending. */
  categories: string[];
  createdAt: string;
  current: BudgetPeriodStatus;
}

export interface BudgetDetail {
  budget: Budget;
  offset: number;
  /** The budget's terms in the viewed period, which may differ from today's. */
  terms: { amount: number; categories: string[]; kind: BudgetKind };
  period: BudgetPeriodStatus;
  categories: { category: string; spent: number; refunded: number; net: number; count: number }[];
  transactions: Transaction[];
  hasMoreTransactions: boolean;
  history: { start: string; end: string; amount: number; spent: number; refunded: number; credits: number; received: number; net: number }[];
}

/** Expected income vs spending budgets, per month. */
export interface BudgetPlan {
  income: number;
  expenses: number;
  surplus: number;
  covered: boolean;
  hasIncome: boolean;
  umbrella: { names: string[]; monthly: number; categoryMonthly: number } | null;
  overlaps: { names: [string, string]; categories: string[] }[];
}

export interface LeftoverShare {
  bucketId: string;
  name: string;
  icon: string;
  color: string;
  percent: number;
  amount: number;
}

/** How the planned monthly leftover would be split into buckets. */
export interface LeftoverPlan {
  shares: LeftoverShare[];
  bucketCount: number;
  keptUnassigned: number;
  unassignedPercent: number;
}

export interface MonthClose {
  id: string;
  month: string;
  income: number;
  spending: number;
  plannedIncome: number;
  plannedSpending: number | null;
  leftover: number;
  overspend: number;
  /** Net change booked per bucket. */
  moves: { bucketId: string; name: string; amount: number }[];
  createdAt: string;
  userName: string | null;
}

/** A month's actual result and how closing it would move money into (or out of) buckets. */
export interface MonthPreview {
  month: string;
  label: string;
  start: string;
  end: string;
  ended: boolean;
  closed: MonthClose | null;
  income: { expected: number; received: number };
  /** Unbudgeted = spending in categories no budget covers; it's part of `actual`. */
  spending: { planned: number | null; actual: number; unbudgeted: { category: string; amount: number }[]; unbudgetedTotal: number };
  /** Each budget against the month, with the terms it had then. `monthly` converts other periods to a month. */
  budgets: {
    id: string;
    name: string;
    icon: string;
    color: string;
    kind: BudgetKind;
    period: BudgetPeriod;
    amount: number;
    categories: string[];
    monthly: number;
    actual: number;
    /** Spending budgets: refunds and credits that brought `actual` down. */
    refunded: number;
    status: BudgetPeriodStatus['status'];
  }[];
  leftover: number;
  overspend: number;
  /** Split by the leftover shares. */
  toSplit: number;
  /** Has to be charged to buckets or Unassigned. */
  toCover: number;
  keptUnassigned: number;
  split: LeftoverShare[];
  buckets: { id: string; name: string; icon: string; color: string; balance: number }[];
  unassigned: number;
}

export interface MonthsResponse {
  /** First month with any transactions (YYYY-MM). */
  earliest: string | null;
  closes: MonthClose[];
  pending: { month: string; label: string; leftover: number; overspend: number } | null;
}

export interface RefundCandidate {
  id: string;
  accountId: string;
  date: string;
  description: string;
  amount: number;
  category: string;
  refundable: number;
  score: number;
  reasons: string[];
}

export interface UnmatchedRefund {
  transaction: Transaction;
  suggestion: RefundCandidate | null;
}
