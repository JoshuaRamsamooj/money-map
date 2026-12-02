import type { NormalizedTransaction } from './types.js';

export type DateFormat = 'YMD' | 'MDY' | 'DMY';

export interface CsvMapping {
  hasHeader: boolean;
  date: number;
  description: number;
  /** Single signed amount column. Use this OR debit/credit. */
  amount?: number | null;
  debit?: number | null;
  credit?: number | null;
  balance?: number | null;
  dateFormat: DateFormat;
  /** Flip signs, e.g. credit card exports where purchases are positive. */
  invert: boolean;
}

export interface CsvParseResult {
  items: NormalizedTransaction[];
  errors: { row: number; message: string }[];
}

/** RFC 4180-ish parser: quoted fields, escaped quotes, CRLF/LF, BOM, auto-detected delimiter. */
export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t', '|']
    .map((d) => ({ d, n: firstLine.split(d).length }))
    .sort((a, b) => b.n - a.n)[0].d;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field.trim() === '') {
      quoted = true;
      field = '';
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim() !== '')) rows.push(row.map((f) => f.trim()));
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row.map((f) => f.trim()));
  return rows;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function parseDate(raw: string, fmt: DateFormat): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) return fmt === 'DMY' ? validYmd(+m[3], +m[2], +m[1]) : validYmd(+m[3], +m[1], +m[2]);
  // "Jan 5, 2025", "5 Jan 2025", "05-Jan-2025"
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return validYmd(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s-,]+(\d{2,4})/);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) return validYmd(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  return null;
}

/** "$1,234.56", "(12.00)", "-5", "12.00-", "1.234,56" (EU), "12.00 CR" -> cents. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/\bDR$/i.test(s)) {
    negative = true;
    s = s.replace(/\s*DR$/i, '');
  }
  s = s.replace(/\s*CR$/i, '');
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) s = s.slice(1);
  s = s.replace(/[$€£¥\s]|[A-Z]{3}/g, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  // EU style "1.234,56"
  if (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return negative ? -cents : cents;
}

const HEADER_HINTS = {
  date: /date|posted|time/i,
  description: /desc|memo|payee|detail|narrative|name|merchant|particular|reference|transaction$/i,
  amount: /^amount$|^amt|amount|value/i,
  debit: /debit|withdraw|money out|paid out|outflow/i,
  credit: /credit|deposit|money in|paid in|inflow/i,
  balance: /balance/i,
};

function detectDateFormat(values: string[]): DateFormat {
  let firstOver12 = false;
  let secondOver12 = false;
  for (const v of values) {
    const m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (m) {
      if (+m[1] > 12) firstOver12 = true;
      if (+m[2] > 12) secondOver12 = true;
    }
  }
  if (firstOver12 && !secondOver12) return 'DMY';
  if (values.some((v) => /^\d{4}/.test(v))) return 'YMD';
  return 'MDY';
}

/** Guess which column is which, so most bank exports import with zero configuration. */
export function detectMapping(rows: string[][]): CsvMapping {
  const first = rows[0] ?? [];
  const width = Math.max(...rows.slice(0, 20).map((r) => r.length), 0);
  const looksLikeData = first.some((c) => parseDate(c, 'MDY')) && first.some((c, i) => i > 0 && parseAmount(c) !== null);
  const hasHeader = !looksLikeData;
  const data = rows.slice(hasHeader ? 1 : 0, 60);

  const mapping: CsvMapping = { hasHeader, date: 0, description: 1, amount: null, debit: null, credit: null, balance: null, dateFormat: 'MDY', invert: false };
  const used = new Set<number>();
  const pick = (re: RegExp, exclude?: RegExp) => {
    const idx = first.findIndex((h, i) => !used.has(i) && re.test(h) && !(exclude && exclude.test(h)));
    if (idx >= 0) used.add(idx);
    return idx >= 0 ? idx : null;
  };

  if (hasHeader) {
    const date = pick(HEADER_HINTS.date);
    const balance = pick(HEADER_HINTS.balance);
    const debit = pick(HEADER_HINTS.debit);
    const credit = pick(HEADER_HINTS.credit, /card/i);
    const amount = debit === null || credit === null ? pick(HEADER_HINTS.amount) : null;
    const description = pick(HEADER_HINTS.description);
    mapping.date = date ?? 0;
    mapping.balance = balance;
    if (amount !== null) mapping.amount = amount;
    else if (debit !== null && credit !== null) {
      mapping.debit = debit;
      mapping.credit = credit;
    } else mapping.amount = debit ?? credit;
    mapping.description = description ?? longestTextColumn(data, width, used) ?? 1;
  } else {
    // No header: infer columns from their contents.
    const isDate = (i: number) => data.filter((r) => r[i] && parseDate(r[i], 'MDY')).length >= data.length * 0.8;
    const fill = (i: number) => data.filter((r) => r[i] && parseAmount(r[i]) !== null).length / Math.max(data.length, 1);
    const isNumeric = (i: number) => data.every((r) => !r[i] || parseAmount(r[i]) !== null) && fill(i) > 0;
    const dateCol = [...Array(width).keys()].find(isDate) ?? 0;
    used.add(dateCol);
    const numeric = [...Array(width).keys()].filter((i) => !used.has(i) && isNumeric(i));
    mapping.date = dateCol;
    if (numeric.length >= 3) {
      [mapping.debit, mapping.credit, mapping.balance] = numeric.slice(-3);
    } else if (numeric.length === 2) {
      const [a, b] = numeric;
      if (fill(a) > 0.95 && fill(b) > 0.95) [mapping.amount, mapping.balance] = [a, b];
      else [mapping.debit, mapping.credit] = [a, b];
    } else if (numeric.length === 1) mapping.amount = numeric[0];
    numeric.forEach((i) => used.add(i));
    mapping.description = longestTextColumn(data, width, used) ?? 1;
  }
  mapping.dateFormat = detectDateFormat(data.map((r) => r[mapping.date] ?? ''));
  return mapping;
}

function longestTextColumn(data: string[][], width: number, used: Set<number>): number | null {
  let best: number | null = null;
  let bestLen = -1;
  for (let i = 0; i < width; i++) {
    if (used.has(i)) continue;
    const avg = data.reduce((s, r) => s + (r[i]?.length ?? 0), 0) / Math.max(data.length, 1);
    const textual = data.some((r) => r[i] && parseAmount(r[i]) === null);
    if (textual && avg > bestLen) {
      best = i;
      bestLen = avg;
    }
  }
  return best;
}

export function applyMapping(rows: string[][], mapping: CsvMapping): CsvParseResult {
  const items: NormalizedTransaction[] = [];
  const errors: CsvParseResult['errors'] = [];
  const start = mapping.hasHeader ? 1 : 0;
  const col = (r: string[], i: number | null | undefined) => (i === null || i === undefined ? '' : (r[i] ?? ''));

  for (let i = start; i < rows.length; i++) {
    const r = rows[i];
    const rowNo = i + 1;
    const date = parseDate(col(r, mapping.date), mapping.dateFormat);
    if (!date) {
      errors.push({ row: rowNo, message: `Unrecognized date "${col(r, mapping.date)}"` });
      continue;
    }
    let amount: number | null;
    if (mapping.amount !== null && mapping.amount !== undefined) {
      amount = parseAmount(col(r, mapping.amount));
    } else {
      const d = parseAmount(col(r, mapping.debit));
      const c = parseAmount(col(r, mapping.credit));
      amount = d === null && c === null ? null : (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
    }
    if (amount === null) {
      errors.push({ row: rowNo, message: 'Missing or invalid amount' });
      continue;
    }
    if (mapping.invert) amount = -amount;
    const description = col(r, mapping.description).replace(/\s+/g, ' ').trim() || '(no description)';
    const balance = mapping.balance !== null && mapping.balance !== undefined ? parseAmount(col(r, mapping.balance)) : null;
    items.push({ date, description, amount, ...(balance !== null ? { balance } : {}) });
  }
  return { items, errors };
}

/**
 * Pick the running balance from the most recent row, if the file has a balance column.
 * Bank exports are sorted either way, so we use the file's own order to break same-day ties.
 */
export function latestBalance(items: NormalizedTransaction[]): number | null {
  const withBal = items.map((it, idx) => ({ ...it, idx })).filter((it) => it.balance !== undefined);
  if (!withBal.length) return null;
  const ascending = withBal[0].date <= withBal[withBal.length - 1].date;
  const maxDate = withBal.reduce((m, it) => (it.date > m ? it.date : m), withBal[0].date);
  const sameDay = withBal.filter((it) => it.date === maxDate);
  const pick = ascending ? sameDay[sameDay.length - 1] : sameDay[0];
  return pick.balance ?? null;
}
