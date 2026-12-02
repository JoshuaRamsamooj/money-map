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
}

export interface Bucket {
  id: string;
  name: string;
  icon: string;
  color: string;
  targetAmount: number | null;
  targetDate: string | null;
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
  kind: 'deposit' | 'withdraw' | 'move' | 'rebalance' | 'adjust';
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
