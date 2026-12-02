import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AllocationError, computeState, planShortfallFix, planTransfer, proportionalSplit, validateRebalance, type EntryLite } from '../src/allocation.js';

const accounts = [
  { id: 'chq', name: 'Chequing', type: 'chequing', balance: 300_000 },
  { id: 'hisa', name: 'HISA', type: 'savings', balance: 1_000_000 },
  { id: 'visa', name: 'Visa', type: 'credit_card', balance: -50_000 },
];

test('unassigned = fundable balance minus claims; liabilities never fund', () => {
  const s = computeState(accounts, [{ bucketId: 'car', accountId: 'chq', amount: 100_000 }], ['car']);
  assert.equal(s.accounts.get('chq')!.unassigned, 200_000);
  assert.equal(s.accounts.get('hisa')!.unassigned, 1_000_000);
  assert.equal(s.accounts.get('visa')!.unassigned, 0);
  assert.equal(s.totalUnassigned, 1_200_000);
  assert.equal(s.totalAllocated, 100_000);
});

test('cannot allocate more than is unassigned in an account (no double use)', () => {
  const s = computeState(accounts, [{ bucketId: 'car', accountId: 'chq', amount: 250_000 }], ['car', 'trip']);
  assert.throws(() => planTransfer(s, { from: null, to: 'trip', legs: [{ accountId: 'chq', amount: 60_000 }] }), AllocationError);
  const legs = planTransfer(s, { from: null, to: 'trip', legs: [{ accountId: 'chq', amount: 50_000 }] });
  assert.deepEqual(legs, [{ accountId: 'chq', amount: 50_000 }]);
});

test('credit cards cannot fund buckets', () => {
  const s = computeState(accounts, [], ['car']);
  assert.throws(() => planTransfer(s, { from: null, to: 'car', legs: [{ accountId: 'visa', amount: 1 }] }), /can fund buckets/);
});

test('auto split is proportional, exact to the cent, and capped', () => {
  const legs = proportionalSplit(100, new Map([['a', 1000], ['b', 1000], ['c', 1000]]));
  assert.equal(legs.reduce((s, l) => s + l.amount, 0), 100);
  assert.ok(legs.every((l) => l.amount === 33 || l.amount === 34));
  const s = computeState(accounts, [], ['car']);
  const auto = planTransfer(s, { from: null, to: 'car', amount: 130_000 });
  assert.equal(auto.reduce((t, l) => t + l.amount, 0), 130_000);
  assert.equal(auto.find((l) => l.accountId === 'chq')!.amount, 30_000);
  assert.equal(auto.find((l) => l.accountId === 'hisa')!.amount, 100_000);
  assert.throws(() => planTransfer(s, { from: null, to: 'car', amount: 1_300_001 }), /Only/);
});

test('moving between buckets draws from the source bucket slices', () => {
  const entries: EntryLite[] = [
    { bucketId: 'car', accountId: 'chq', amount: 10_000 },
    { bucketId: 'car', accountId: 'hisa', amount: 30_000 },
  ];
  const s = computeState(accounts, entries, ['car', 'trip']);
  const legs = planTransfer(s, { from: 'car', to: 'trip', amount: 20_000 });
  assert.deepEqual(new Map(legs.map((l) => [l.accountId, l.amount])), new Map([['chq', 5_000], ['hisa', 15_000]]));
  assert.throws(() => planTransfer(s, { from: 'car', to: 'trip', legs: [{ accountId: 'chq', amount: 10_001 }] }), AllocationError);
  assert.throws(() => planTransfer(s, { from: 'car', to: 'car', amount: 1 }), AllocationError);
});

test('shortfall appears when spending drops a balance below its claims, and can be fixed', () => {
  const spent = accounts.map((a) => (a.id === 'chq' ? { ...a, balance: 50_000 } : a));
  const entries: EntryLite[] = [
    { bucketId: 'car', accountId: 'chq', amount: 60_000 },
    { bucketId: 'trip', accountId: 'chq', amount: 40_000 },
  ];
  const s = computeState(spent, entries, ['car', 'trip']);
  assert.equal(s.accounts.get('chq')!.shortfall, 50_000);
  assert.equal(s.accounts.get('chq')!.unassigned, 0);

  const reduce = planShortfallFix(s, 'chq', 'reduce');
  assert.equal(reduce.entries.reduce((t, e) => t + e.amount, 0), -50_000);
  assert.equal(reduce.entries.find((e) => e.bucketId === 'car')!.amount, -30_000);
  const after = computeState(spent, [...entries, ...reduce.entries], ['car', 'trip']);
  assert.equal(after.accounts.get('chq')!.shortfall, 0);

  const cover = planShortfallFix(s, 'chq', 'cover', 'hisa');
  const covered = computeState(spent, [...entries, ...cover.entries], ['car', 'trip']);
  assert.equal(covered.accounts.get('chq')!.shortfall, 0);
  assert.equal(covered.totalAllocated, 100_000, 'bucket balances unchanged when covering');
  assert.equal(covered.accounts.get('hisa')!.allocated, 50_000);
  assert.throws(() => planShortfallFix(s, 'chq', 'cover', 'visa'), AllocationError);
});

test('rebalance moves backing between accounts within limits', () => {
  const s = computeState(accounts, [{ bucketId: 'car', accountId: 'chq', amount: 100_000 }], ['car']);
  validateRebalance(s, { bucketId: 'car', fromAccountId: 'chq', toAccountId: 'hisa', amount: 100_000 });
  assert.throws(() => validateRebalance(s, { bucketId: 'car', fromAccountId: 'chq', toAccountId: 'hisa', amount: 100_001 }), /only holds/);
  assert.throws(() => validateRebalance(s, { bucketId: 'car', fromAccountId: 'chq', toAccountId: 'visa', amount: 1 }), AllocationError);
});
