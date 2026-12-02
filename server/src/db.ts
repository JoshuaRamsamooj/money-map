import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { categorize, categorizeLegacy } from './ingestion/categorize.js';

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  household_id TEXT NOT NULL REFERENCES households(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | declined | cancelled
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Real bank accounts. balance = opening_balance + SUM(transactions.amount)
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,          -- chequing | savings | credit_card | investment | cash | loan
  institution TEXT,
  owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL, -- NULL = joint
  opening_balance INTEGER NOT NULL DEFAULT 0, -- cents
  color TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS imports (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL,        -- csv | api | ...
  filename TEXT,
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported INTEGER NOT NULL DEFAULT 0,
  duplicates INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- amount in cents: positive = money in, negative = money out
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date TEXT NOT NULL,          -- YYYY-MM-DD
  description TEXT NOT NULL,
  amount INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  category_auto INTEGER NOT NULL DEFAULT 1, -- 1 = set by our rules; 0 = chosen by a user or the data source
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  external_id TEXT,
  fingerprint TEXT NOT NULL,
  import_id TEXT REFERENCES imports(id) ON DELETE SET NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (account_id, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_txn_household_date ON transactions(household_id, date);
CREATE INDEX IF NOT EXISTS idx_txn_account ON transactions(account_id);

-- Pseudo savings accounts ("buckets")
CREATE TABLE IF NOT EXISTS buckets (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '💰',
  color TEXT NOT NULL DEFAULT '#6366F1',
  target_amount INTEGER,       -- cents, optional
  target_date TEXT,            -- YYYY-MM-DD, optional
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Ledger of claims a bucket holds against real accounts.
-- A bucket's slice of an account = SUM(amount) for (bucket_id, account_id).
CREATE TABLE IF NOT EXISTS bucket_entries (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  bucket_id TEXT NOT NULL REFERENCES buckets(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  transfer_id TEXT NOT NULL,
  kind TEXT NOT NULL,          -- deposit | withdraw | move | rebalance | adjust
  note TEXT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_entries_bucket ON bucket_entries(bucket_id);
CREATE INDEX IF NOT EXISTS idx_entries_household ON bucket_entries(household_id);
`;

export function openDb(file = process.env.DB_FILE ?? path.join(process.cwd(), 'data', 'moneymap.db')): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrate(db);
  reapplyCategoryRules(db);
  return db;
}

/** Schema changes for databases created by older versions. Safe to run repeatedly. */
export function migrate(db: DB) {
  const cols = db.prepare('PRAGMA table_info(transactions)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'category_auto')) {
    db.exec('ALTER TABLE transactions ADD COLUMN category_auto INTEGER NOT NULL DEFAULT 1');
    // We didn't track manual edits before. A row was rule-assigned if its category is exactly what
    // the rules of that time produce; anything else was edited by a user (or came from the source).
    tx(db, () => {
      const lock = db.prepare('UPDATE transactions SET category_auto = 0 WHERE id = ?');
      for (const t of all<{ id: string; description: string; amount: number; category: string }>(db, 'SELECT id, description, amount, category FROM transactions')) {
        if (t.category !== categorizeLegacy(t.description, t.amount)) lock.run(t.id);
      }
    });
  }
}

/**
 * Re-run the categorization rules over rule-assigned transactions, so rule improvements reach
 * existing history. Categories set by a user or a data source (category_auto = 0) are never touched.
 */
export function reapplyCategoryRules(db: DB): number {
  const rows = all<{ id: string; description: string; amount: number; category: string }>(
    db,
    'SELECT id, description, amount, category FROM transactions WHERE category_auto = 1',
  );
  const changes = rows.map((t) => ({ id: t.id, category: categorize(t.description, t.amount), old: t.category })).filter((c) => c.category !== c.old);
  if (changes.length) {
    tx(db, () => {
      const upd = db.prepare('UPDATE transactions SET category = ? WHERE id = ?');
      for (const c of changes) upd.run(c.category, c.id);
    });
  }
  return changes.length;
}

export const newId = () => randomUUID();

/** Run fn inside a transaction; rolls back on throw. Not re-entrant. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

type Row = Record<string, any>;
export const all = <T = Row>(db: DB, sql: string, ...params: any[]) => db.prepare(sql).all(...params) as T[];
export const get = <T = Row>(db: DB, sql: string, ...params: any[]) => db.prepare(sql).get(...params) as T | undefined;
export const run = (db: DB, sql: string, ...params: any[]) => db.prepare(sql).run(...params);
