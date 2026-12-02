import type { BucketsResponse } from './types';

/**
 * Client-side mirror of the server's split logic (server/src/allocation.ts), used only to
 * preview what will happen. The server re-validates everything.
 */
export function proportionalSplit(amount: number, weights: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  const total = [...weights.values()].reduce((s, v) => s + v, 0);
  if (amount <= 0 || total <= 0) return out;
  if (amount >= total) {
    weights.forEach((w, k) => w > 0 && out.set(k, w));
    return out;
  }
  const parts = [...weights].map(([k, w]) => {
    const exact = (amount * w) / total;
    return { k, v: Math.floor(exact), rem: exact - Math.floor(exact), cap: w };
  });
  let left = amount - parts.reduce((s, p) => s + p.v, 0);
  parts.sort((a, b) => b.rem - a.rem);
  for (const p of parts) {
    if (left <= 0) break;
    if (p.v < p.cap) {
      p.v++;
      left--;
    }
  }
  parts.forEach((p) => p.v > 0 && out.set(p.k, p.v));
  return out;
}

/** What each account can contribute when moving money out of `from` (null = Unassigned). */
export function sourceCapacity(data: BucketsResponse, from: string | null): Map<string, number> {
  const cap = new Map<string, number>();
  if (from === null) {
    data.accounts.forEach((a) => a.fundable && a.unassigned > 0 && cap.set(a.id, a.unassigned));
  } else {
    data.buckets.find((b) => b.id === from)?.allocations.forEach((a) => a.amount > 0 && cap.set(a.accountId, a.amount));
  }
  return cap;
}

export const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);
