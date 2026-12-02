import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openDb, reapplyCategoryRules, type DB } from '../src/db.js';
import { createApp } from '../src/app.js';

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

test('full flow: auth, accounts, CSV import, buckets, shortfall, partner sharing', async () => {
  // --- auth
  const reg = await call('POST', '/auth/register', { email: 'Alex@Example.com', password: 'password123', name: 'Alex' });
  assert.equal(reg.status, 201);
  const token = reg.body.token;
  assert.equal((await call('POST', '/auth/register', { email: 'alex@example.com', password: 'password123', name: 'A' })).status, 409);
  assert.equal((await call('POST', '/auth/login', { email: 'alex@example.com', password: 'nope' })).status, 401);
  assert.equal((await call('GET', '/accounts')).status, 401);

  // --- accounts
  const chq = (await call('POST', '/accounts', { name: 'Chequing', type: 'chequing', balance: 0 }, token)).body.account;
  const hisa = (await call('POST', '/accounts', { name: 'HISA', type: 'savings', balance: 1_000_000 }, token)).body.account;
  const visa = (await call('POST', '/accounts', { name: 'Visa', type: 'credit_card', balance: 0 }, token)).body.account;

  // --- CSV import with preview, dedup on re-import, and ending balance reconciliation
  const csv = 'Date,Description,Amount\n2026-11-01,ACME PAYROLL,3000.00\n2026-11-02,STARBUCKS,-5.00\n2026-11-02,STARBUCKS,-5.00\n2026-11-05,RENT NOVEMBER,-1500.00\n';
  const preview = await call('POST', '/imports/preview', { csv, accountId: chq.id }, token);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.count, 4);
  assert.equal(preview.body.moneyIn, 300000);
  const imp = await call('POST', '/imports', { csv, accountId: chq.id, mapping: preview.body.mapping, filename: 'nov.csv' }, token);
  assert.equal(imp.status, 201);
  assert.equal(imp.body.imported, 4, 'identical same-day rows both import');
  assert.equal(imp.body.balance, 149000);
  const again = await call('POST', '/imports', { csv, accountId: chq.id, mapping: preview.body.mapping, endingBalance: 200000 }, token);
  assert.equal(again.body.imported, 0);
  assert.equal(again.body.duplicates, 4);
  assert.equal(again.body.balance, 200000);

  // credit card export with positive purchases gets flipped automatically
  const ccPreview = await call('POST', '/imports/preview', { csv: 'Date,Description,Amount\n2026-11-03,AMAZON,40.00\n2026-11-04,NETFLIX,20.00\n', accountId: visa.id }, token);
  assert.equal(ccPreview.body.mapping.invert, true);
  assert.equal(ccPreview.body.transactions[0].amount, -4000);

  // generic ingestion endpoint (future automatic feeds)
  const ingest = await call('POST', `/ingest/${visa.id}`, { source: 'test-feed', transactions: [{ date: '2026-11-10', description: 'UBER EATS', amount: -2500, externalId: 'x1' }] }, token);
  assert.equal(ingest.status, 201);
  assert.equal((await call('POST', `/ingest/${visa.id}`, { transactions: [{ date: '2026-11-10', description: 'dup', amount: -2500, externalId: 'x1' }] }, token)).body.duplicates, 1);

  // --- buckets
  let snap = (await call('POST', '/buckets', { name: 'Car', icon: '🚗', targetAmount: 1_000_000 }, token)).body;
  const car = snap.buckets[0];
  snap = (await call('POST', '/buckets', { name: 'Trip', icon: '✈️' }, token)).body;
  const trip = snap.buckets.find((b: any) => b.name === 'Trip');
  assert.equal(snap.totals.unassigned, 1_200_000);

  snap = (await call('POST', '/buckets/transfer', { from: null, to: car.id, legs: [{ accountId: chq.id, amount: 150_000 }, { accountId: hisa.id, amount: 500_000 }] }, token)).body;
  assert.equal(snap.buckets.find((b: any) => b.id === car.id).balance, 650_000);
  assert.equal(snap.totals.unassigned, 550_000);

  // over-allocating chequing is rejected
  const over = await call('POST', '/buckets/transfer', { from: null, to: trip.id, legs: [{ accountId: chq.id, amount: 60_000 }] }, token);
  assert.equal(over.status, 400);
  assert.match(over.body.error, /Only \$500\.00/);

  snap = (await call('POST', '/buckets/transfer', { from: car.id, to: trip.id, amount: 65_000 }, token)).body;
  assert.equal(snap.buckets.find((b: any) => b.id === trip.id).balance, 65_000);
  assert.equal(snap.totals.allocated + snap.totals.unassigned, snap.totals.fundable, 'money adds up');

  // spending on chequing creates a shortfall, which we resolve by covering from HISA
  await call('POST', '/transactions', { accountId: chq.id, date: '2026-11-20', description: 'Big purchase', amount: -100_000 }, token);
  snap = (await call('GET', '/buckets', undefined, token)).body;
  const chqState = snap.accounts.find((a: any) => a.id === chq.id);
  assert.equal(chqState.shortfall, 50_000);
  snap = (await call('POST', '/buckets/resolve', { accountId: chq.id, strategy: 'cover', coverAccountId: hisa.id }, token)).body;
  assert.equal(snap.totals.shortfall, 0);
  assert.equal(snap.totals.allocated, 650_000);

  // bucket history
  const detail = (await call('GET', `/buckets/${trip.id}`, undefined, token)).body;
  assert.ok(detail.history.some((h: any) => h.kind === 'move' && h.counterparty === 'Car'));

  // deleting a bucket releases its money
  snap = (await call('DELETE', `/buckets/${trip.id}`, undefined, token)).body;
  assert.equal(snap.totals.allocated, 585_000);

  // drill-down from Cashflow: one category, one month, money out only
  await call('POST', '/transactions', { accountId: chq.id, date: '2026-11-03', description: 'STARBUCKS REFUND', amount: 500, category: 'Dining' }, token);
  await call('POST', '/transactions', { accountId: chq.id, date: '2026-10-15', description: 'STARBUCKS', amount: -700 }, token);
  const drill = (await call('GET', `/transactions?category=Dining&month=2026-11&direction=out`, undefined, token)).body.transactions;
  // Two Starbucks on chequing + the Uber Eats ingested on the Visa; excludes the refund and October.
  assert.deepEqual(drill.map((t: any) => [t.date, t.amount]), [['2026-11-10', -2500], ['2026-11-02', -500], ['2026-11-02', -500]]);
  const refunds = (await call('GET', `/transactions?category=Dining&month=2026-11&direction=in`, undefined, token)).body.transactions;
  assert.equal(refunds.length, 1);

  // a category the user picks survives rule re-application
  const coffee = drill[1];
  await call('PATCH', `/transactions/${coffee.id}`, { category: 'Gifts' }, token);
  reapplyCategoryRules(db);
  const after = (await call('GET', `/transactions?q=STARBUCKS&month=2026-11`, undefined, token)).body.transactions;
  assert.equal(after.find((t: any) => t.id === coffee.id).category, 'Gifts');

  // cashflow excludes transfers, counts income/expenses
  const cf = (await call('GET', '/insights/cashflow?months=2', undefined, token)).body;
  assert.equal(cf.months.length, 2);

  // --- partner
  const partner = (await call('POST', '/auth/register', { email: 'sam@example.com', password: 'password123', name: 'Sam' })).body;
  await call('POST', '/accounts', { name: "Sam's Savings", type: 'savings', balance: 50_000 }, partner.token);
  await call('POST', '/household/invites', { email: 'sam@example.com' }, token);
  const samMe = (await call('GET', '/me', undefined, partner.token)).body;
  assert.equal(samMe.incomingInvites.length, 1);
  const accepted = (await call('POST', `/invites/${samMe.incomingInvites[0].id}/accept`, undefined, partner.token)).body;
  assert.equal(accepted.household.members.length, 2);
  const shared = (await call('GET', '/accounts', undefined, token)).body.accounts;
  assert.equal(shared.length, 4, "partner's accounts merged into the shared household");
  const samSees = (await call('GET', '/buckets', undefined, partner.token)).body;
  assert.equal(samSees.buckets.length, 1);

  // undo import
  const imports = (await call('GET', '/imports', undefined, token)).body.imports;
  const nov = imports.find((i: any) => i.filename === 'nov.csv');
  assert.equal((await call('DELETE', `/imports/${nov.id}`, undefined, token)).status, 204);
});
