import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { closeMath, monthRange, previousMonth, splitByShares } from '../src/monthClose.js';

/* ---------- Math ---------- */

test('leftover splits by whole-percent shares in whole cents', () => {
  const s = (total: number, shares: [string, number][]) => Object.fromEntries(splitByShares(total, shares.map(([bucketId, percent]) => ({ bucketId, percent }))));
  assert.deepEqual(s(100_000, [['car', 50], ['trip', 25]]), { car: 50_000, trip: 25_000 });
  assert.deepEqual(s(100, [['a', 34], ['b', 33], ['c', 33]]), { a: 34, b: 33, c: 33 }, 'adds up exactly');
  assert.deepEqual(s(1_001, [['a', 50], ['b', 50]]), { a: 501, b: 500 });
  assert.deepEqual(s(0, [['a', 50]]), {});
  assert.deepEqual(s(-500, [['a', 50]]), {});
});

test('overspending is charged to chosen buckets instead of shrinking every share', () => {
  const shares = [{ bucketId: 'car', percent: 50 }, { bucketId: 'trip', percent: 50 }];
  // On budget: the whole leftover is split.
  let m = closeMath({ income: 500_000, spending: 300_000, plannedSpending: 300_000, shares });
  assert.deepEqual([m.leftover, m.overspend, m.toSplit, m.toCover], [200_000, 0, 200_000, 0]);
  // $500 over budget: split what would have been left, then charge the $500.
  m = closeMath({ income: 500_000, spending: 350_000, plannedSpending: 300_000, shares });
  assert.deepEqual([m.leftover, m.overspend, m.toSplit, m.toCover], [150_000, 50_000, 200_000, 50_000]);
  assert.equal(m.toSplit - m.toCover, m.leftover);
  // Under budget: the extra is split too.
  m = closeMath({ income: 500_000, spending: 250_000, plannedSpending: 300_000, shares });
  assert.deepEqual([m.leftover, m.overspend, m.toSplit, m.toCover], [250_000, 0, 250_000, 0]);
  // Spent more than came in, even on budget: nothing to split, the whole gap is charged.
  m = closeMath({ income: 200_000, spending: 350_000, plannedSpending: 300_000, shares });
  assert.deepEqual([m.leftover, m.overspend, m.toSplit, m.toCover], [-150_000, 50_000, 0, 150_000]);
  // No spending budgets: nothing counts as overspending.
  m = closeMath({ income: 100_000, spending: 130_000, plannedSpending: null, shares });
  assert.deepEqual([m.overspend, m.toSplit, m.toCover], [0, 0, 30_000]);
  // Shares under 100%: the rest stays unassigned.
  m = closeMath({ income: 100_000, spending: 0, plannedSpending: 0, shares: [{ bucketId: 'car', percent: 60 }] });
  assert.equal(m.keptUnassigned, 40_000);
});

test('month helpers', () => {
  assert.deepEqual(monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
  assert.equal(previousMonth('2026-01-15'), '2025-12');
});

/* ---------- API ---------- */

let server: Server;
let base = '';
before(async () => {
  process.env.JWT_SECRET = 'test-secret';
  server = createApp(openDb(':memory:')).listen(0);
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

const TODAY = '2026-11-05';

test('closing a month splits the actual leftover into buckets and charges overspending to chosen buckets', async () => {
  const token = (await call('POST', '/auth/register', { email: 'close@example.com', password: 'password123', name: 'Cleo' })).body.token;
  const chq = (await call('POST', '/accounts', { name: 'Chequing', type: 'chequing', balance: 100_000 }, token)).body.account;
  const add = (date: string, description: string, amount: number, category?: string) =>
    call('POST', '/transactions', { accountId: chq.id, date, description, amount, category }, token);
  await add('2026-10-15', 'ACME PAYROLL', 500_000);
  await add('2026-10-01', 'RENT OCTOBER', -150_000);
  await add('2026-10-10', 'LOBLAWS', -60_000);
  await add('2026-10-12', 'SUSHI GO', -30_000);
  await add('2026-10-20', 'AIR CANADA', -10_000); // Travel: no budget covers it

  const budget = (body: object) => call('POST', '/budgets', { ...body, today: TODAY }, token);
  await budget({ name: 'Pay', kind: 'income', amount: 500_000 });
  await budget({ name: 'Rent', amount: 150_000, categories: ['Housing'] });
  await budget({ name: 'Groceries', amount: 50_000, categories: ['Groceries'] });
  await budget({ name: 'Eating out', amount: 20_000, categories: ['Dining'] });

  let snap = (await call('POST', '/buckets', { name: 'Car' }, token)).body;
  snap = (await call('POST', '/buckets', { name: 'Trip' }, token)).body;
  snap = (await call('POST', '/buckets', { name: 'Emergency' }, token)).body;
  const id = (name: string) => snap.buckets.find((b: any) => b.name === name).id;
  const [car, trip, emergency] = [id('Car'), id('Trip'), id('Emergency')];

  // --- leftover plan
  assert.match((await call('PUT', '/buckets/leftover-shares', { shares: [{ bucketId: car, percent: 80 }, { bucketId: trip, percent: 30 }] }, token)).body.error, /110%/);
  assert.equal((await call('PUT', '/buckets/leftover-shares', { shares: [{ bucketId: car, percent: 12.5 }] }, token)).status, 400);
  snap = (await call('PUT', '/buckets/leftover-shares', { shares: [{ bucketId: car, percent: 50 }, { bucketId: trip, percent: 25 }] }, token)).body;
  assert.equal(snap.buckets.find((b: any) => b.id === car).leftoverShare, 50);

  const list = (await call('GET', `/budgets?date=${TODAY}`, undefined, token)).body;
  assert.equal(list.plan.surplus, 280_000);
  assert.deepEqual(list.leftoverPlan.shares.map((s: any) => [s.name, s.percent, s.amount]), [['Car', 50, 140_000], ['Trip', 25, 70_000]]);
  assert.deepEqual([list.leftoverPlan.keptUnassigned, list.leftoverPlan.unassignedPercent], [70_000, 25]);

  // --- October is waiting to be closed
  const months = (await call('GET', `/budgets/months?date=${TODAY}`, undefined, token)).body;
  assert.deepEqual(months.pending, { month: '2026-10', label: 'October 2026', leftover: 250_000, overspend: 30_000 });

  const p = (await call('GET', `/budgets/months/2026-10?date=${TODAY}`, undefined, token)).body;
  assert.deepEqual([p.income.received, p.spending.actual, p.spending.planned, p.leftover, p.overspend, p.toSplit, p.toCover], [500_000, 250_000, 220_000, 250_000, 30_000, 280_000, 30_000]);
  assert.deepEqual(p.spending.unbudgeted, [{ category: 'Travel', amount: 10_000 }]);
  assert.deepEqual(p.split.map((s: any) => [s.name, s.amount]), [['Car', 140_000], ['Trip', 70_000]]);
  assert.equal(p.ended, true);

  // --- guards
  assert.match((await call('POST', '/budgets/months/2026-11/close', { cover: [], today: TODAY }, token)).body.error, /isn't over yet/);
  assert.match((await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: trip, amount: 10_000 }], today: TODAY }, token)).body.error, /all \$300\.00/);
  assert.equal((await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: 'nope', amount: 30_000 }], today: TODAY }, token)).status, 400);
  assert.equal((await call('POST', '/budgets/months/13-2026/close', { cover: [], today: TODAY }, token)).status, 400);
  // Emergency is empty and gets no share, so it can't pay for the overspending.
  assert.equal((await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: emergency, amount: 30_000 }], today: TODAY }, token)).status, 400);

  // --- close: the trip pays for the overspend
  const closed = await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: trip, amount: 30_000 }], today: TODAY }, token);
  assert.equal(closed.status, 201);
  assert.deepEqual(closed.body.close.moves.map((m: any) => [m.name, m.amount]).sort(), [['Car', 140_000], ['Trip', 40_000]]);
  snap = (await call('GET', '/buckets', undefined, token)).body;
  const bal = (b: string) => snap.buckets.find((x: any) => x.id === b).balance;
  assert.deepEqual([bal(car), bal(trip), bal(emergency)], [140_000, 40_000, 0]);
  assert.equal(snap.totals.allocated + snap.totals.unassigned, snap.totals.fundable, 'money adds up');
  const history = (await call('GET', `/buckets/${car}`, undefined, token)).body.history;
  assert.deepEqual([history[0].kind, history[0].note, history[0].total], ['close', 'October 2026 leftover', 140_000]);

  assert.match((await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: trip, amount: 30_000 }], today: TODAY }, token)).body.error, /already closed/);
  const after1 = (await call('GET', `/budgets/months?date=${TODAY}`, undefined, token)).body;
  assert.equal(after1.pending, null);
  assert.equal(after1.closes[0].leftover, 250_000);

  // --- undo, then close again with the overspend covered by Unassigned money
  assert.equal((await call('DELETE', '/budgets/months/2026-10/close', undefined, token)).status, 200);
  snap = (await call('GET', '/buckets', undefined, token)).body;
  assert.deepEqual([bal(car), bal(trip)], [0, 0]);
  await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: null, amount: 30_000 }], today: TODAY }, token);
  snap = (await call('GET', '/buckets', undefined, token)).body;
  assert.deepEqual([bal(car), bal(trip)], [140_000, 70_000]);

  // --- undo, then close with the split edited for this month: Emergency gets money it has no share for
  assert.equal((await call('DELETE', '/budgets/months/2026-10/close', undefined, token)).status, 200);
  const custom = (split: object[]) => call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: null, amount: 30_000 }], split, today: TODAY }, token);
  assert.match((await custom([{ bucketId: car, amount: 200_000 }, { bucketId: trip, amount: 80_001 }])).body.error, /more than the \$2,800\.00/);
  assert.equal((await custom([{ bucketId: 'nope', amount: 1 }])).status, 400);
  assert.equal((await custom([{ bucketId: car, amount: -1 }])).status, 400);
  const edited = await custom([{ bucketId: car, amount: 100_000 }, { bucketId: emergency, amount: 50_000 }, { bucketId: trip, amount: 0 }]);
  assert.equal(edited.status, 201);
  snap = (await call('GET', '/buckets', undefined, token)).body;
  assert.deepEqual([bal(car), bal(trip), bal(emergency)], [100_000, 0, 50_000]);
  assert.equal((await call('DELETE', '/budgets/months/2026-10/close', undefined, token)).status, 200);
  await call('POST', '/budgets/months/2026-10/close', { cover: [{ bucketId: null, amount: 30_000 }], today: TODAY }, token);

  // Once that money has moved on, undoing would break the ledger, so it's refused.
  await call('POST', '/buckets/transfer', { from: car, to: null, amount: 140_000 }, token);
  assert.match((await call('DELETE', '/budgets/months/2026-10/close', undefined, token)).body.error, /can't be undone/);
});

test('month review: each budget as it was that month, and unbudgeted spending', async () => {
  const token = (await call('POST', '/auth/register', { email: 'review@example.com', password: 'password123', name: 'Rae' })).body.token;
  const chq = (await call('POST', '/accounts', { name: 'Chequing', type: 'chequing', balance: 0 }, token)).body.account;
  const add = (date: string, description: string, amount: number) => call('POST', '/transactions', { accountId: chq.id, date, description, amount }, token);
  await add('2026-10-15', 'ACME PAYROLL', 400_000);
  await add('2026-10-10', 'LOBLAWS', -45_000);
  await add('2026-10-11', 'SUSHI GO', -12_000);
  await add('2026-10-20', 'AIR CANADA', -30_000); // Travel
  await add('2026-10-21', 'ROGERS INTERNET', -8_000); // Utilities
  await add('2026-11-03', 'LOBLAWS', -20_000);

  const created = (body: object) => call('POST', '/budgets', { ...body, today: '2026-10-01' }, token).then((r) => r.body.budget);
  const pay = await created({ name: 'Pay', kind: 'income', amount: 450_000 });
  const groceries = await created({ name: 'Groceries', amount: 40_000, categories: ['Groceries'] });
  await created({ name: 'Coffee', amount: 2_500, period: 'weekly', categories: ['Dining'] }); // ~108.33 / month

  // In November the grocery budget goes up. October keeps the old amount.
  await call('PATCH', `/budgets/${groceries.id}`, { amount: 60_000, today: '2026-11-02' }, token);

  const oct = (await call('GET', '/budgets/months/2026-10?date=2026-11-05', undefined, token)).body;
  assert.deepEqual(
    oct.budgets.map((b: any) => [b.name, b.amount, b.monthly, b.actual, b.status]),
    [
      ['Pay', 450_000, 450_000, 400_000, 'short'],
      ['Groceries', 40_000, 40_000, 45_000, 'over'],
      ['Coffee', 2_500, 10_833, 12_000, 'over'],
    ],
  );
  // Travel and Utilities have no budget: listed as unbudgeted, and still part of the month's spending.
  assert.deepEqual(oct.spending.unbudgeted, [{ category: 'Travel', amount: 30_000 }, { category: 'Utilities', amount: 8_000 }]);
  assert.equal(oct.spending.unbudgetedTotal, 38_000);
  assert.equal(oct.spending.actual, 95_000);
  assert.deepEqual([oct.spending.planned, oct.overspend], [50_833, 44_167]);

  const nov = (await call('GET', '/budgets/months/2026-11?date=2026-11-05', undefined, token)).body;
  assert.deepEqual(nov.budgets.find((b: any) => b.name === 'Groceries').amount, 60_000);
  assert.equal(nov.ended, false);
  assert.equal(nov.budgets.find((b: any) => b.name === 'Pay').status, 'pending');

  // The budget's own detail shows the old amount for October too, and per-period amounts in its history.
  const detail = (await call('GET', `/budgets/${groceries.id}?offset=-1&date=2026-11-05`, undefined, token)).body;
  assert.deepEqual([detail.terms.amount, detail.period.remaining, detail.budget.amount], [40_000, -5_000, 60_000]);
  const now = (await call('GET', `/budgets/${groceries.id}?date=2026-11-05`, undefined, token)).body;
  assert.deepEqual(now.history.slice(-2).map((h: any) => [h.start, h.amount]), [['2026-10-01', 40_000], ['2026-11-01', 60_000]]);
  // ?at= opens the period containing a date.
  const atOct = (await call('GET', `/budgets/${groceries.id}?at=2026-10-31&date=2026-11-05`, undefined, token)).body;
  assert.deepEqual([atOct.offset, atOct.period.start], [-1, '2026-10-01']);
  const weeklyAt = (await call('GET', `/budgets/${pay.id}?at=2026-10-15&date=2026-11-05`, undefined, token)).body;
  assert.equal(weeklyAt.period.start, '2026-10-01');

  const months = (await call('GET', '/budgets/months?date=2026-11-05', undefined, token)).body;
  assert.equal(months.earliest, '2026-10');
});
