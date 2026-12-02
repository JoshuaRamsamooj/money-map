import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, migrate, openDb, reapplyCategoryRules, run } from '../src/db.js';

test('upgrading an old database re-categorizes rule-assigned rows but never user edits', () => {
  const db = openDb(':memory:');
  run(db, `INSERT INTO households (id, name) VALUES ('h', 'H')`);
  run(db, `INSERT INTO accounts (id, household_id, name, type) VALUES ('a', 'h', 'Chequing', 'chequing')`);
  const add = (id: string, description: string, amount: number, category: string) =>
    run(db, `INSERT INTO transactions (id, household_id, account_id, date, description, amount, category, fingerprint) VALUES (?, 'h', 'a', '2026-11-01', ?, ?, ?, ?)`, id, description, amount, category, id);
  add('card', 'MAPLE VISA PAYMENT', -150000, 'Other'); // what the old rules produced
  add('edited', 'STARBUCKS', -500, 'Gifts'); // a user changed Dining -> Gifts
  add('plain', 'STARBUCKS', -500, 'Dining');

  // Simulate a database from before category tracking existed.
  db.exec('ALTER TABLE transactions DROP COLUMN category_auto');
  migrate(db);
  const flags = Object.fromEntries(all<{ id: string; category_auto: number }>(db, 'SELECT id, category_auto FROM transactions').map((r) => [r.id, r.category_auto]));
  assert.deepEqual(flags, { card: 1, edited: 0, plain: 1 });

  assert.equal(reapplyCategoryRules(db), 1);
  const cats = Object.fromEntries(all<{ id: string; category: string }>(db, 'SELECT id, category FROM transactions').map((r) => [r.id, r.category]));
  assert.deepEqual(cats, { card: 'Transfer', edited: 'Gifts', plain: 'Dining' });
  assert.equal(reapplyCategoryRules(db), 0, 'idempotent');
});
