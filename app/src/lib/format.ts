import type { AccountType, BudgetPeriod } from './types';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const currencyWhole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** Format integer cents as money. */
export function money(cents: number, opts: { sign?: boolean; whole?: boolean; compact?: boolean } = {}): string {
  const abs = Math.abs(cents) / 100;
  let s: string;
  if (opts.compact && abs >= 10_000) {
    s = abs >= 1_000_000 ? `$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M` : `$${(abs / 1000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  } else s = (opts.whole ? currencyWhole : currency).format(abs);
  if (cents < 0) return `-${s}`;
  if (opts.sign && cents > 0) return `+${s}`;
  return s;
}

/** Parse what the user typed ("1,234.5", "$20") into cents. Returns null if invalid. */
export function parseMoney(input: string): number | null {
  const s = input.replace(/[$,\s]/g, '');
  if (!s) return null;
  if (!/^-?\d*\.?\d{0,2}$/.test(s) || s === '.' || s === '-') return null;
  return Math.round(parseFloat(s) * 100);
}

export const centsToInput = (cents: number) => (cents / 100).toFixed(2);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const nowY = new Date().getFullYear();
  return `${MONTHS[m - 1]} ${d}${y !== nowY ? `, ${y}` : ''}`;
}

export function dayHeading(iso: string): string {
  const today = todayIso();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (iso === today) return 'Today';
  if (iso === toIso(y)) return 'Yesterday';
  const [yy, m, d] = iso.split('-').map(Number);
  const weekday = new Date(yy, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
  return `${weekday}, ${shortDate(iso)}`;
}

export const monthLabel = (ym: string, long = false) => {
  const [y, m] = ym.split('-').map(Number);
  return long ? `${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' })} ${y}` : MONTHS[m - 1];
};

export function relativeTime(sqlDate: string): string {
  // SQLite datetime('now') is UTC without a timezone marker.
  const t = new Date(sqlDate.includes('T') ? sqlDate : `${sqlDate.replace(' ', 'T')}Z`).getTime();
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return shortDate(new Date(t).toISOString());
}

export const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayIso = () => toIso(new Date());

export function monthsUntil(iso: string): number {
  const [y, m] = iso.split('-').map(Number);
  const now = new Date();
  return (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth());
}

export const ACCOUNT_TYPES: { type: AccountType; label: string; icon: string; liability?: boolean }[] = [
  { type: 'chequing', label: 'Chequing', icon: 'wallet-outline' },
  { type: 'savings', label: 'Savings', icon: 'leaf-outline' },
  { type: 'credit_card', label: 'Credit card', icon: 'card-outline', liability: true },
  { type: 'investment', label: 'Investment', icon: 'trending-up-outline' },
  { type: 'cash', label: 'Cash', icon: 'cash-outline' },
  { type: 'loan', label: 'Loan', icon: 'document-text-outline', liability: true },
];

export const accountTypeMeta = (t: string) => ACCOUNT_TYPES.find((a) => a.type === t) ?? ACCOUNT_TYPES[0];
export const isLiability = (t: string) => !!accountTypeMeta(t).liability;

export const CATEGORY_META: Record<string, { icon: string; color: string }> = {
  Income: { icon: 'arrow-down-circle-outline', color: '#059669' },
  Housing: { icon: 'home-outline', color: '#4F46E5' },
  Utilities: { icon: 'flash-outline', color: '#0EA5E9' },
  Groceries: { icon: 'basket-outline', color: '#10B981' },
  Dining: { icon: 'restaurant-outline', color: '#F59E0B' },
  Transport: { icon: 'car-outline', color: '#6366F1' },
  Shopping: { icon: 'bag-handle-outline', color: '#EC4899' },
  Entertainment: { icon: 'film-outline', color: '#8B5CF6' },
  Subscriptions: { icon: 'repeat-outline', color: '#14B8A6' },
  Health: { icon: 'medkit-outline', color: '#F43F5E' },
  Travel: { icon: 'airplane-outline', color: '#06B6D4' },
  Education: { icon: 'school-outline', color: '#A855F7' },
  Gifts: { icon: 'gift-outline', color: '#D946EF' },
  Fees: { icon: 'alert-circle-outline', color: '#EF4444' },
  Transfer: { icon: 'swap-horizontal-outline', color: '#64748B' },
  Other: { icon: 'ellipsis-horizontal-circle-outline', color: '#94A3B8' },
};
export const categoryMeta = (c: string) => CATEGORY_META[c] ?? CATEGORY_META.Other;

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/** Stable fallback color for an account without one. */
export function accountColor(a: { id: string; color: string | null; type: string }): string {
  if (a.color) return a.color;
  const palette = ['#0EA5E9', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#14B8A6'];
  let h = 0;
  for (const ch of a.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

export const BUDGET_PERIODS: { value: BudgetPeriod; label: string; short: string; noun: string }[] = [
  { value: 'weekly', label: 'Weekly', short: 'Week', noun: 'week' },
  { value: 'biweekly', label: 'Every 2 weeks', short: '2 wks', noun: '2 weeks' },
  { value: 'monthly', label: 'Monthly', short: 'Month', noun: 'month' },
  { value: 'quarterly', label: 'Quarterly', short: 'Quarter', noun: 'quarter' },
  { value: 'yearly', label: 'Yearly', short: 'Year', noun: 'year' },
];
export const periodMeta = (p: BudgetPeriod) => BUDGET_PERIODS.find((x) => x.value === p) ?? BUDGET_PERIODS[2];

/** "Nov 1 – 30", "Nov 24 – Dec 7", "Dec 15, 2026 – Jan 14, 2027". */
export function dateRange(start: string, end: string): string {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const nowY = new Date().getFullYear();
  if (sy !== ey) return `${MONTHS[sm - 1]} ${sd}, ${sy} – ${MONTHS[em - 1]} ${ed}, ${ey}`;
  const year = sy !== nowY ? `, ${sy}` : '';
  if (sm === em) return `${MONTHS[sm - 1]} ${sd} – ${ed}${year}`;
  return `${MONTHS[sm - 1]} ${sd} – ${MONTHS[em - 1]} ${ed}${year}`;
}

/** Where a new budget's periods start by default: this week's Monday, or the start of this month / quarter / year. */
export function defaultAnchor(period: BudgetPeriod, today = new Date()): string {
  const y = today.getFullYear();
  const m = today.getMonth();
  if (period === 'weekly' || period === 'biweekly') {
    const d = new Date(y, m, today.getDate() - ((today.getDay() + 6) % 7));
    return toIso(d);
  }
  if (period === 'monthly') return toIso(new Date(y, m, 1));
  if (period === 'quarterly') return toIso(new Date(y, m - (m % 3), 1));
  return toIso(new Date(y, 0, 1));
}

export const currentMonth = () => todayIso().slice(0, 7);
/** "2026-11" shifted by n months. */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return toIso(new Date(y, m, 0));
}
