import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type {
  AccountDetail,
  AccountsResponse,
  BucketHistoryItem,
  Bucket,
  BucketsResponse,
  Budget,
  BudgetDetail,
  BudgetPlan,
  LeftoverPlan,
  MonthPreview,
  MonthsResponse,
  Cashflow,
  ImportRecord,
  Profile,
  RefundCandidate,
  Transaction,
  UnmatchedRefund,
} from './types';
import { todayIso } from './format';

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Profile>('/me') });
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => api<AccountsResponse>('/accounts') });
export const useAccount = (id: string) => useQuery({ queryKey: ['accounts', id], queryFn: () => api<AccountDetail>(`/accounts/${id}`) });
export const useBuckets = () => useQuery({ queryKey: ['buckets'], queryFn: () => api<BucketsResponse>('/buckets') });
export const useBucket = (id: string) =>
  useQuery({ queryKey: ['buckets', id], queryFn: () => api<{ bucket: Bucket; history: BucketHistoryItem[] }>(`/buckets/${id}`) });
export const useImports = () => useQuery({ queryKey: ['imports'], queryFn: () => api<{ imports: ImportRecord[] }>('/imports') });
export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: () => api<{ categories: string[] }>('/transactions/categories'), staleTime: Infinity });

// Budgets are evaluated against the device's local date, not the server's.
export const useBudgets = () =>
  useQuery({ queryKey: ['budgets'], queryFn: () => api<{ today: string; budgets: Budget[]; plan: BudgetPlan; leftoverPlan: LeftoverPlan }>(`/budgets?date=${todayIso()}`) });
/** One budget for one period. Pass `at` (YYYY-MM-DD) instead of an offset to open the period containing that date. */
export const useBudget = (id: string, offset: number | null, at?: string) =>
  useQuery({
    queryKey: ['budgets', id, offset ?? `at:${at}`],
    queryFn: () => api<BudgetDetail>(`/budgets/${id}?${offset === null && at ? `at=${at}` : `offset=${offset ?? 0}`}&date=${todayIso()}`),
    placeholderData: keepPreviousData,
  });
export const useMonths = () => useQuery({ queryKey: ['months'], queryFn: () => api<MonthsResponse>(`/budgets/months?date=${todayIso()}`) });
export const useMonthPreview = (month: string | null) =>
  useQuery({
    queryKey: ['months', month],
    queryFn: () => api<MonthPreview>(`/budgets/months/${month}?date=${todayIso()}`),
    enabled: !!month,
  });
export const useUnmatchedRefunds = () =>
  useQuery({ queryKey: ['unmatched-refunds'], queryFn: () => api<{ refunds: UnmatchedRefund[] }>('/transactions/unmatched-refunds') });
export const useRefundCandidates = (transactionId: string | undefined) =>
  useQuery({
    queryKey: ['refund-candidates', transactionId],
    queryFn: () => api<{ candidates: RefundCandidate[] }>(`/transactions/${transactionId}/refund-candidates`),
    enabled: !!transactionId,
  });

export interface TxnFilter {
  accountId?: string;
  category?: string;
  q?: string;
  /** YYYY-MM */
  month?: string;
  direction?: 'in' | 'out';
  limit?: number;
}

export function useTransactions(f: TxnFilter = {}) {
  const params = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v !== undefined && v !== '' && params.set(k, String(v)));
  const qs = params.toString();
  return useQuery({
    queryKey: ['transactions', qs],
    queryFn: () => api<{ transactions: Transaction[]; hasMore: boolean }>(`/transactions${qs ? `?${qs}` : ''}`),
    placeholderData: keepPreviousData,
  });
}

export const useCashflow = (months: number, month?: string) =>
  useQuery({
    queryKey: ['cashflow', months, month ?? ''],
    queryFn: () => api<Cashflow>(`/insights/cashflow?months=${months}${month ? `&month=${month}` : ''}`),
    placeholderData: keepPreviousData,
  });

/**
 * Generic mutation. Money changes ripple everywhere (balances, buckets, cashflow), so after any
 * write we refresh all cached queries. That is cheap at this scale and avoids stale numbers.
 */
export function useApiMutation<TVars = void, TResult = any>(fn: (vars: TVars) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries(),
  });
}
