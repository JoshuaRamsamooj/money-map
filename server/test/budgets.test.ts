import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDb, type DB } from '../src/db.js';
import { createApp } from '../src/app.js';
import { budgetPlan, defaultAnchor, looksLikeRefund, merchantTokens, monthlyEquivalent, periodAt, periodContaining, type PlanBudget } from '../src/budgets.js';

/* ---------- Period math ---------- */

test('monthly periods start on the anchor day, clamped to short months', () => {
  assert.deepEqual(periodContaining('monthly', '2026-01-01', '2026-11-15'), { start: '2026-11-01', end: '2026-11-30' });
  assert.deepEqual(periodContaining('monthly', '2026-01-15', '2026-11-14'), { start: '2026-10-15', end: '2026-11-14' });
  // Anchored on the 31st: the period starts on the last day of shorter months.
  assert.deepEqual(periodContaining('monthly', '2026-01-31', '2026-02-15'), { start: '2026-01-31', end: '2026-02-27' });
  assert.deepEqual(periodContaining('monthly', '2026-01-31', '2026-02-28'), { start: '2026-02-28', end: '2026-03-30' });
  assert.deepEqual(periodContaining('monthly', '2026-01-31', '2026-04-30'), { start: '2026-04-30', end: '2026-05-30' });
  assert.deepEqual(periodContaining('monthly', '2026-01-31', '2028-02-29'), { start: '2028-02-29', end: '2028-03-30' }, 'leap year');
  // Year boundary and dates before the anchor.
  assert.deepEqual(periodContaining('monthly', '2026-06-10', '2026-01-05'), { start: '2025-12-10', end: '2026-01-09' });
});

test('weekly and biweekly periods line up with the anchor, in both directions', () => {
  assert.deepEqual(periodContaining('weekly', '2026-11-30', '2026-12-09'), { start: '2026-12-07', end: '2026-12-13' });
  assert.deepEqual(periodContaining('weekly', '2026-11-30', '2026-11-25'), { start: '2026-11-23', end: '2026-11-29' });
  assert.deepEqual(periodContaining('weekly', '2026-11-30', '2026-11-30'), { start: '2026-11-30', end: '2026-12-06' });
  // Paid every other Friday.
  assert.deepEqual(periodContaining('biweekly', '2026-11-27', '2026-12-10'), { start: '2026-11-27', end: '2026-12-10' });
  assert.deepEqual(periodContaining('biweekly', '2026-11-27', '2026-12-11'), { start: '2026-12-11', end: '2026-12-24' });
  assert.deepEqual(periodContaining('biweekly', '2026-11-27', '2026-11-26'), { start: '2026-11-13', end: '2026-11-26' });
});

test('quarterly and yearly periods, including a tax year that starts in April', () => {
  assert.deepEqual(periodContaining('quarterly', '2026-02-15', '2026-12-09'), { start: '2026-11-15', end: '2027-02-14' });
  assert.deepEqual(periodContaining('quarterly', '2026-01-01', '2026-03-31'), { start: '2026-01-01', end: '2026-03-31' });
  assert.deepEqual(periodContaining('yearly', '2026-04-06', '2026-03-01'), { start: '2025-04-06', end: '2026-04-05' });
  assert.deepEqual(periodContaining('yearly', '2024-01-01', '2026-12-31'), { start: '2026-01-01', end: '2026-12-31' });
});

test('stepping between periods and default anchors', () => {
  assert.deepEqual(periodAt('monthly', '2026-01-01', '2026-03-15', -1), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(periodAt('monthly', '2026-01-01', '2026-03-15', 2), { start: '2026-05-01', end: '2026-05-31' });
  assert.deepEqual(periodAt('weekly', '2026-11-30', '2026-12-09', -2), { start: '2026-11-23', end: '2026-11-29' });
  assert.equal(defaultAnchor('weekly', '2026-12-09'), '2026-12-07'); // Wednesday -> Monday
  assert.equal(defaultAnchor('weekly', '2026-12-13'), '2026-12-07'); // Sunday -> the Monday before
  assert.equal(defaultAnchor('monthly', '2026-12-09'), '2026-12-01');
  assert.equal(defaultAnchor('quarterly', '2026-12-09'), '2026-10-01');
  assert.equal(defaultAnchor('yearly', '2026-12-09'), '2026-01-01');
});

test('refund detection and merchant matching', () => {
  assert.ok(looksLikeRefund('BEST BUY REFUND'));
  assert.ok(looksLikeRefund('AMZN Mktp RETURN'));
  assert.ok(!looksLikeRefund('CRA TAX REFUND'));
  assert.ok(!looksLikeRefund('ACME PAYROLL'));
  assert.deepEqual(merchantTokens('AMAZON.CA REFUND'), ['amazon']);
  assert.deepEqual(merchantTokens('STARBUCKS #4411'), ['starbucks']);
});

/* ---------- Plan ---------- */

test('budgets convert to monthly amounts', () => {
  assert.equal(monthlyEquivalent(10_000, 'weekly'), 43_333);
  assert.equal(monthlyEquivalent(10_000, 'biweekly'), 21_667);
  assert.equal(monthlyEquivalent(10_000, 'monthly'), 10_000);
  assert.equal(monthlyEquivalent(30_000, 'quarterly'), 10_000);
  assert.equal(monthlyEquivalent(120_000, 'yearly'), 10_000);
});

test('the plan compares expected income with spending budgets without double counting', () => {
  const b = (name: string, kind: 'income' | 'expense', amount: number, period: PlanBudget['period'], categories: string[] = []): PlanBudget => ({ id: name, name, kind, amount, period, categories });
  const pay = b('Pay', 'income', 250_000, 'biweekly'); // ~5,416.67 / month
  const food = b('Food', 'expense', 80_000, 'monthly', ['Groceries', 'Dining']);
  const dining = b('Eating out', 'expense', 10_000, 'weekly', ['Dining']); // ~433.33 / month
  const everything = b('Everything', 'expense', 4_200_000, 'yearly'); // 3,500 / month

  let plan = budgetPlan([pay, food, dining]);
  assert.deepEqual([plan.income, plan.expenses, plan.surplus, plan.covered], [541_667, 123_333, 418_334, true]);
  assert.deepEqual(plan.overlaps, [{ names: ['Food', 'Eating out'], categories: ['Dining'] }]);
  assert.equal(plan.umbrella, null);

  // An all-spending budget already contains the category budgets: the larger total counts, not the sum.
  plan = budgetPlan([pay, food, dining, everything]);
  assert.equal(plan.expenses, 350_000);
  assert.deepEqual(plan.umbrella, { names: ['Everything'], monthly: 350_000, categoryMonthly: 123_333 });

  plan = budgetPlan([b('Side gig', 'income', 100_000, 'monthly'), everything]);
  assert.deepEqual([plan.surplus, plan.covered, plan.hasIncome], [-250_000, false, true]);
  assert.equal(budgetPlan([food]).hasIncome, false);
});

/* ---------- Migration ---------- */

test('an older database gains the refund link and budget kind columns', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mm-')), 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE transactions (
    id TEXT PRIMARY KEY, household_id TEXT NOT NULL, account_id TEXT NOT NULL, date TEXT NOT NULL, description TEXT NOT NULL,
    amount INTEGER NOT NULL, category TEXT NOT NULL DEFAULT 'Other', category_auto INTEGER NOT NULL DEFAULT 1, notes TEXT,
    source TEXT NOT NULL DEFAULT 'manual', external_id TEXT, fingerprint TEXT NOT NULL, import_id TEXT, created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (account_id, fingerprint))`);
  old.exec(`CREATE TABLE budgets (
    id TEXT PRIMARY KEY, household_id TEXT NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '🧾', color TEXT NOT NULL DEFAULT '#4F46E5',
    amount INTEGER NOT NULL, period TEXT NOT NULL, anchor_date TEXT NOT NULL, categories TEXT NOT NULL DEFAULT '[]',
    sort INTEGER NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  old.exec(`INSERT INTO budgets (id, household_id, name, amount, period, anchor_date) VALUES ('b', 'h', 'Food', 100, 'monthly', '2026-01-01')`);
  old.close();
  const db = openDb(file);
  const cols = (db.prepare('PRAGMA table_info(transactions)').all() as { name: string }[]).map((c) => c.name);
  assert.ok(cols.includes('refund_of'));
  assert.equal((db.prepare("SELECT kind FROM budgets WHERE id = 'b'").get() as { kind: string }).kind, 'expense', 'existing budgets are spending budgets');
  db.close();
});

/* ---------- API ---------- */

let server: Server;
let base = '';
let db: DB;

before(async () => {
  process.env.JWT_SECRET = 'test-secret';
  db = openDb(':memory:');
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
after(() => server.close());

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const TODAY = '2026-11-20';

test('budgets track spending per period and reconcile refunds against the original purchase', async () => {
  const token = (await call('POST', '/auth/register', { email: 'budget@example.com', password: 'password123', name: 'Bea' })).body.token;
  const chq = (await call('POST', '/accounts', { name: 'Chequing', type: 'chequing', balance: 500_000 }, token)).body.account;
  const visa = (await call('POST', '/accounts', { name: 'Visa', type: 'credit_card', balance: 0 }, token)).body.account;
  const add = async (accountId: string, date: string, description: string, amount: number, category?: string) => {
    const r = await call('POST', '/transactions', { accountId, date, description, amount, category }, token);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.transaction;
  };

  const bestBuy = await add(visa.id, '2026-10-28', 'BEST BUY #12', -20_000);
  const amazon = await add(visa.id, '2026-11-03', 'AMAZON.CA', -4_000);
  await add(visa.id, '2026-11-05', 'UNIQLO', -6_000);
  await add(visa.id, '2026-11-10', 'STARBUCKS', -500);
  await add(chq.id, '2026-11-02', 'RENT NOVEMBER', -150_000);
  const bestBuyRefund = await add(visa.id, '2026-11-12', 'BEST BUY REFUND', 20_000);
  const amazonRefund = await add(visa.id, '2026-11-15', 'AMAZON.CA REFUND', 1_500);
  const visaPayment = await add(chq.id, '2026-11-18', 'MAPLE VISA PAYMENT', -50_000);
  await add(visa.id, '2026-11-18', 'PAYMENT - THANK YOU', 50_000);
  await add(chq.id, '2026-11-17', 'STARBUCKS', -700);
  await add(chq.id, '2026-11-16', 'ACME PAYROLL', 300_000);
  assert.equal(bestBuyRefund.category, 'Shopping', 'refunds pick up the merchant category');

  // --- create and validate
  assert.equal((await call('POST', '/budgets', { name: 'X', amount: 0 }, token)).status, 400);
  assert.equal((await call('POST', '/budgets', { name: 'X', amount: 100, period: 'daily' }, token)).status, 400);
  assert.match((await call('POST', '/budgets', { name: 'X', amount: 100, categories: ['Income'] }, token)).body.error, /isn't spending/);
  assert.equal((await call('POST', '/budgets', { name: 'X', amount: 100, categories: ['Nope'] }, token)).status, 400);

  const shopping = (await call('POST', '/budgets', { name: 'Shopping', icon: '🛍️', amount: 30_000, period: 'monthly', categories: ['shopping'], today: TODAY }, token)).body.budget;
  assert.equal(shopping.anchorDate, '2026-11-01');
  assert.deepEqual(shopping.categories, ['Shopping']);

  // Before reconciling: unmatched refunds are credits in the month they arrived.
  let nov = shopping.current;
  assert.deepEqual([nov.start, nov.end, nov.spent, nov.refunded, nov.credits, nov.net], ['2026-11-01', '2026-11-30', 10_000, 0, 21_500, -11_500]);
  let oct = (await call('GET', `/budgets/${shopping.id}?offset=-1&date=${TODAY}`, undefined, token)).body.period;
  assert.equal(oct.net, 20_000);

  // --- unmatched refunds come with their most likely purchase
  const unmatched = (await call('GET', '/transactions/unmatched-refunds', undefined, token)).body.refunds;
  assert.deepEqual(unmatched.map((u: any) => u.transaction.description).sort(), ['AMAZON.CA REFUND', 'BEST BUY REFUND'], 'payroll and card payments are not refunds');
  const bb = unmatched.find((u: any) => u.transaction.id === bestBuyRefund.id);
  assert.equal(bb.suggestion.id, bestBuy.id);
  assert.deepEqual(bb.suggestion.reasons, ['Same merchant', 'Exact amount', 'Same account']);
  const cands = (await call('GET', `/transactions/${amazonRefund.id}/refund-candidates`, undefined, token)).body.candidates;
  assert.equal(cands[0].id, amazon.id);
  assert.ok(!cands.some((c: any) => c.id === visaPayment.id), 'transfers are never candidates');
  assert.equal((await call('GET', `/transactions/${amazon.id}/refund-candidates`, undefined, token)).status, 400);

  // --- reconcile: the Best Buy refund moves back to October, where the purchase was
  let linked = await call('PUT', `/transactions/${bestBuyRefund.id}/refund-of`, { originalId: bestBuy.id }, token);
  assert.equal(linked.status, 200);
  assert.equal(linked.body.transaction.refundOf.id, bestBuy.id);
  linked = await call('PUT', `/transactions/${amazonRefund.id}/refund-of`, { originalId: amazon.id }, token);
  assert.equal(linked.body.transaction.refundOf.description, 'AMAZON.CA');

  nov = (await call('GET', `/budgets?date=${TODAY}`, undefined, token)).body.budgets[0].current;
  assert.deepEqual([nov.spent, nov.refunded, nov.credits, nov.net, nov.remaining], [10_000, 1_500, 0, 8_500, 21_500]);
  const octDetail = (await call('GET', `/budgets/${shopping.id}?offset=-1&date=${TODAY}`, undefined, token)).body;
  oct = octDetail.period;
  assert.deepEqual([oct.start, oct.spent, oct.refunded, oct.net], ['2026-10-01', 20_000, 20_000, 0]);
  assert.deepEqual(octDetail.transactions.map((t: any) => t.description).sort(), ['BEST BUY #12', 'BEST BUY REFUND'], 'the November refund shows in October');
  assert.equal(octDetail.transactions.find((t: any) => t.id === bestBuy.id).refunded, 20_000);
  assert.deepEqual(octDetail.history.map((h: any) => h.start), ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01']);
  assert.equal((await call('GET', '/transactions/unmatched-refunds', undefined, token)).body.refunds.length, 0);

  // An unknown merchant's refund is rule-categorized Income but still listed; marking it Income dismisses it.
  const mystery = await add(chq.id, '2026-11-19', 'REFUND 88213', 2_000);
  assert.equal(mystery.category, 'Income');
  assert.equal((await call('GET', '/transactions/unmatched-refunds', undefined, token)).body.refunds.length, 1);
  await call('PATCH', `/transactions/${mystery.id}`, { category: 'Income' }, token);
  assert.equal((await call('GET', '/transactions/unmatched-refunds', undefined, token)).body.refunds.length, 0);

  // Category breakdown adds up to the period's net.
  const novDetail = (await call('GET', `/budgets/${shopping.id}?date=${TODAY}`, undefined, token)).body;
  assert.equal(novDetail.categories.reduce((s: number, c: any) => s + c.net, 0), novDetail.period.net);

  // --- a purchase can't be refunded for more than it cost, and links stay consistent through edits
  const extra = await add(visa.id, '2026-11-19', 'AMAZON.CA REFUND', 3_000);
  const over = await call('PUT', `/transactions/${extra.id}/refund-of`, { originalId: amazon.id }, token);
  assert.equal(over.status, 400);
  assert.match(over.body.error, /Only \$25\.00/);
  assert.equal((await call('PUT', `/transactions/${extra.id}/refund-of`, { originalId: visaPayment.id }, token)).status, 400, 'transfers cannot be refunded');
  assert.equal((await call('PUT', `/transactions/${amazon.id}/refund-of`, { originalId: bestBuy.id }, token)).status, 400, 'purchases cannot be refunds');
  assert.match((await call('PATCH', `/transactions/${amazon.id}`, { amount: -1_000 }, token)).body.error, /refunded/);
  assert.equal((await call('PATCH', `/transactions/${amazonRefund.id}`, { amount: -1_500 }, token)).status, 400);
  assert.equal((await call('PATCH', `/transactions/${amazonRefund.id}`, { amount: 2_500 }, token)).status, 200, 'up to what is left');
  assert.equal((await call('PATCH', `/transactions/${amazonRefund.id}`, { amount: 1_500 }, token)).status, 200);

  // Unlinking turns it back into an unmatched credit in the month it arrived.
  const unlinked = await call('DELETE', `/transactions/${amazonRefund.id}/refund-of`, undefined, token);
  assert.equal(unlinked.body.transaction.refundOf, null);
  nov = (await call('GET', `/budgets?date=${TODAY}`, undefined, token)).body.budgets[0].current;
  assert.deepEqual([nov.refunded, nov.credits, nov.net], [0, 4_500, 5_500]);
  await call('DELETE', `/transactions/${extra.id}`, undefined, token);

  // Deleting a purchase keeps its refund, unlinked.
  await call('DELETE', `/transactions/${bestBuy.id}`, undefined, token);
  const list = (await call('GET', '/transactions?q=BEST%20BUY', undefined, token)).body.transactions;
  assert.equal(list[0].refundOf, null);

  // --- an "everything" weekly budget skips transfers and income, and reports pace
  const weekly = (await call('POST', '/budgets', { name: 'Everyday', amount: 900, period: 'weekly', today: TODAY }, token)).body.budget;
  assert.equal(weekly.anchorDate, '2026-11-16');
  assert.deepEqual([weekly.current.start, weekly.current.end, weekly.current.spent], ['2026-11-16', '2026-11-22', 700]);
  assert.deepEqual([weekly.current.daysElapsed, weekly.current.daysLeft, weekly.current.dailyAllowance], [5, 3, 66]);
  assert.equal(weekly.current.status, 'warning', '$7 after 5 of 7 days projects past $9');

  const dining = (await call('POST', '/budgets', { name: 'Coffee', amount: 1_000, categories: ['Dining'], today: TODAY }, token)).body.budget;
  assert.equal(dining.current.net, 1_200);
  assert.equal(dining.current.status, 'over');

  // --- edit, other households, delete
  const patched = (await call('PATCH', `/budgets/${dining.id}`, { period: 'weekly', today: TODAY }, token)).body.budget;
  assert.equal(patched.anchorDate, '2026-11-16', 'changing the period re-aligns the anchor');
  assert.equal(patched.current.net, 700);

  const stranger = (await call('POST', '/auth/register', { email: 'other@example.com', password: 'password123', name: 'Oz' })).body.token;
  assert.equal((await call('GET', `/budgets/${shopping.id}`, undefined, stranger)).status, 404);
  assert.equal((await call('PUT', `/transactions/${amazonRefund.id}/refund-of`, { originalId: amazon.id }, stranger)).status, 404);
  assert.equal((await call('GET', '/budgets', undefined, stranger)).body.budgets.length, 0);

  assert.equal((await call('DELETE', `/budgets/${dining.id}`, undefined, token)).status, 204);
  assert.equal((await call('GET', '/budgets', undefined, token)).body.budgets.length, 2);
});

test('income budgets track money coming in, and the plan says whether it covers spending', async () => {
  const token = (await call('POST', '/auth/register', { email: 'income@example.com', password: 'password123', name: 'Ina' })).body.token;
  const chq = (await call('POST', '/accounts', { name: 'Chequing', type: 'chequing', balance: 100_000 }, token)).body.account;
  const add = (date: string, description: string, amount: number, category?: string) =>
    call('POST', '/transactions', { accountId: chq.id, date, description, amount, category }, token);
  await add('2026-11-14', 'ACME PAYROLL', 250_000);
  await add('2026-11-28', 'ACME PAYROLL', 250_000);
  await add('2026-11-05', 'INTEREST PAID', 1_000);
  await add('2026-11-10', 'TRANSFER FROM SAVINGS', 50_000); // a transfer, never income
  await add('2026-11-12', 'GROCER', -20_000);

  assert.equal((await call('POST', '/budgets', { name: 'Pay', kind: 'income', amount: 100, categories: ['Dining'] }, token)).status, 400);
  assert.equal((await call('POST', '/budgets', { name: 'Pay', kind: 'salary', amount: 100 }, token)).status, 400);

  const pay = (await call('POST', '/budgets', { name: 'Pay', kind: 'income', amount: 500_000, categories: ['Income'], today: TODAY }, token)).body.budget;
  assert.equal(pay.kind, 'income');
  assert.equal(pay.icon, '💵');
  assert.deepEqual(pay.categories, []);
  // Everything categorized Income in the period counts; transfers between your accounts don't.
  assert.deepEqual([pay.current.received, pay.current.net, pay.current.remaining, pay.current.status], [501_000, 501_000, -1_000, 'ok']);

  const detail = (await call('GET', `/budgets/${pay.id}?date=${TODAY}`, undefined, token)).body;
  assert.deepEqual(detail.transactions.map((t: any) => t.description).sort(), ['ACME PAYROLL', 'ACME PAYROLL', 'INTEREST PAID']);
  assert.deepEqual(detail.categories, []);
  // A period that ended below what was expected is short; one still running is pending.
  const oct = (await call('GET', `/budgets/${pay.id}?offset=-1&date=${TODAY}`, undefined, token)).body.period;
  assert.deepEqual([oct.received, oct.status], [0, 'short']);
  const dec = (await call('GET', `/budgets?date=2026-12-03`, undefined, token)).body.budgets[0].current;
  assert.deepEqual([dec.start, dec.received, dec.status], ['2026-12-01', 0, 'pending']);

  // The plan: $5,000/month expected vs spending budgets.
  await call('POST', '/budgets', { name: 'Groceries', amount: 60_000, categories: ['Groceries'], today: TODAY }, token);
  await call('POST', '/budgets', { name: 'Fun', amount: 10_000, period: 'weekly', categories: ['Dining', 'Entertainment'], today: TODAY }, token);
  let plan = (await call('GET', `/budgets?date=${TODAY}`, undefined, token)).body.plan;
  assert.deepEqual([plan.income, plan.expenses, plan.surplus, plan.covered], [500_000, 103_333, 396_667, true]);

  const big = (await call('POST', '/budgets', { name: 'Everything', amount: 7_200_000, period: 'yearly', today: TODAY }, token)).body.budget;
  plan = (await call('GET', `/budgets?date=${TODAY}`, undefined, token)).body.plan;
  assert.deepEqual([plan.expenses, plan.surplus, plan.covered], [600_000, -100_000, false]);
  assert.deepEqual(plan.umbrella.names, ['Everything']);

  // Switching a budget's kind: income budgets drop their categories.
  const switched = (await call('PATCH', `/budgets/${big.id}`, { kind: 'income' }, token)).body.budget;
  assert.deepEqual([switched.kind, switched.categories], ['income', []]);
  plan = (await call('GET', `/budgets?date=${TODAY}`, undefined, token)).body.plan;
  assert.deepEqual([plan.income, plan.expenses], [1_100_000, 103_333]);
});
