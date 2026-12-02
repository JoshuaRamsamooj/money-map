/**
 * Demo data: two partners sharing a household, four accounts, ~6 months of transactions and a
 * few buckets. Run with `npm run seed` (use --reset to wipe the database first).
 *   demo@moneymap.app / password123    taylor@moneymap.app / password123
 */
import fs from 'node:fs';
import path from 'node:path';
import { get, newId, openDb, run } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { ingestTransactions, setAccountBalance } from '../src/ingestion/pipeline.js';
import { planTransfer } from '../src/allocation.js';
import { loadAllocation } from '../src/services.js';
import type { NormalizedTransaction } from '../src/ingestion/types.js';

const dbFile = process.env.DB_FILE ?? path.join(process.cwd(), 'data', 'moneymap.db');
if (process.argv.includes('--reset')) {
  for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) fs.rmSync(f, { force: true });
}
const db = openDb(dbFile);

if (get(db, 'SELECT 1 FROM users WHERE email = ?', 'demo@moneymap.app')) {
  console.log('Demo data already exists. Run `npm run seed -- --reset` to start over.');
  process.exit(0);
}

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
const iso = (d: Date) => d.toISOString().slice(0, 10);

const householdId = newId();
const demo = newId();
const taylor = newId();
run(db, 'INSERT INTO households (id, name) VALUES (?, ?)', householdId, 'Jordan & Taylor');
run(db, 'INSERT INTO users (id, email, name, password_hash, household_id) VALUES (?, ?, ?, ?, ?)', demo, 'demo@moneymap.app', 'Jordan Lee', hashPassword('password123'), householdId);
run(db, 'INSERT INTO users (id, email, name, password_hash, household_id) VALUES (?, ?, ?, ?, ?)', taylor, 'taylor@moneymap.app', 'Taylor Lee', hashPassword('password123'), householdId);

const account = (name: string, type: string, institution: string, owner: string | null, color: string) => {
  const id = newId();
  run(db, 'INSERT INTO accounts (id, household_id, name, type, institution, owner_user_id, color) VALUES (?, ?, ?, ?, ?, ?, ?)', id, householdId, name, type, institution, owner, color);
  return id;
};
const chequing = account('Everyday Chequing', 'chequing', 'Maple Bank', null, '#0EA5E9');
const hisa = account('High Interest Savings', 'savings', 'Evergreen Bank', null, '#10B981');
const visa = account('Rewards Visa', 'credit_card', 'Maple Bank', demo, '#F43F5E');
const tfsa = account('Taylor TFSA', 'investment', 'Northwind Invest', taylor, '#8B5CF6');

const today = new Date();
const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1));
const chq: NormalizedTransaction[] = [];
const cc: NormalizedTransaction[] = [];
const sav: NormalizedTransaction[] = [];

for (let d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
  const date = iso(d);
  const dom = d.getUTCDate();
  if (dom === 1) chq.push({ date, description: 'RENT - OAKWOOD PROPERTIES', amount: -210000 });
  if (dom === 15 || dom === 28) {
    chq.push({ date, description: 'ACME CORP PAYROLL', amount: 312500 });
    chq.push({ date, description: 'NORTHSTAR HEALTH PAYROLL', amount: between(240000, 252000) });
  }
  if (dom === 3) chq.push({ date, description: 'CITY HYDRO', amount: -between(8000, 14000) });
  if (dom === 8) chq.push({ date, description: 'ROGERS INTERNET', amount: -8999 });
  if (dom === 16) {
    chq.push({ date, description: 'TRANSFER TO SAVINGS', amount: -100000 });
    sav.push({ date, description: 'TRANSFER FROM CHEQUING', amount: 100000 });
  }
  if (dom === 22) {
    const paid = between(120000, 180000);
    chq.push({ date, description: 'MAPLE VISA PAYMENT', amount: -paid });
    cc.push({ date, description: 'PAYMENT - THANK YOU', amount: paid });
  }
  if (dom === 28) sav.push({ date, description: 'INTEREST PAID', amount: between(2800, 3600) });
  if (dom === 5) cc.push({ date, description: 'NETFLIX.COM', amount: -1899 });
  if (dom === 12) cc.push({ date, description: 'SPOTIFY P1234', amount: -1199 });
  if (d.getUTCDay() === 6) cc.push({ date, description: pick(['LOBLAWS #1029', 'COSTCO WHOLESALE', 'FARM BOY', 'NO FRILLS']), amount: -between(6000, 21000) });
  if (rand() < 0.45) cc.push({ date, description: pick(['STARBUCKS #4411', 'TIM HORTONS', 'UBER EATS', 'PIZZA NOVA', 'SUSHI GO', 'THE LOCAL PUB']), amount: -between(450, 6500) });
  if (rand() < 0.15) cc.push({ date, description: pick(['SHELL 0391', 'PRESTO TRANSIT', 'UBER TRIP', 'GREEN P PARKING']), amount: -between(800, 7500) });
  if (rand() < 0.08) cc.push({ date, description: pick(['AMAZON.CA', 'IKEA', 'BEST BUY', 'UNIQLO', 'CANADIAN TIRE']), amount: -between(2000, 25000) });
  if (rand() < 0.04) cc.push({ date, description: pick(['CINEPLEX CINEMA', 'TICKETMASTER', 'STEAM GAMES']), amount: -between(1500, 12000) });
  if (rand() < 0.03) cc.push({ date, description: pick(['SHOPPERS DRUG MART', 'DOWNTOWN DENTAL', 'GOODLIFE FITNESS']), amount: -between(1500, 15000) });
}

const ingest = (accountId: string, items: NormalizedTransaction[], endingBalance: number) =>
  ingestTransactions(db, { householdId, accountId, userId: demo, source: 'demo', filename: 'Demo data', items, endingBalance });
ingest(chequing, chq, 642_315);
ingest(hisa, sav, 2_485_020);
ingest(visa, cc, -138_455);
setAccountBalance(db, tfsa, 1_820_000);

const buckets = [
  { name: 'Emergency Fund', icon: '🛟', color: '#10B981', target: 1_800_000, legs: [{ accountId: hisa, amount: 1_200_000 }] },
  { name: 'New Car', icon: '🚗', color: '#6366F1', target: 1_500_000, date: `${today.getUTCFullYear() + 1}-06-01`, legs: [{ accountId: hisa, amount: 450_000 }, { accountId: chequing, amount: 150_000 }] },
  { name: 'Japan Trip', icon: '🗾', color: '#F59E0B', target: 600_000, date: `${today.getUTCFullYear() + 1}-04-01`, legs: [{ accountId: hisa, amount: 220_000 }, { accountId: chequing, amount: 95_000 }] },
  { name: 'Home Down Payment', icon: '🏡', color: '#0EA5E9', target: 6_000_000, legs: [{ accountId: tfsa, amount: 1_500_000 }, { accountId: hisa, amount: 300_000 }] },
];
buckets.forEach((b, i) => {
  const id = newId();
  run(db, 'INSERT INTO buckets (id, household_id, name, icon, color, target_amount, target_date, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, householdId, b.name, b.icon, b.color, b.target, b.date ?? null, i);
  const { state } = loadAllocation(db, householdId);
  const legs = planTransfer(state, { from: null, to: id, legs: b.legs });
  for (const l of legs) {
    run(db, `INSERT INTO bucket_entries (id, household_id, bucket_id, account_id, amount, transfer_id, kind, note, user_id) VALUES (?, ?, ?, ?, ?, ?, 'deposit', 'Starting balance', ?)`,
      newId(), householdId, id, l.accountId, l.amount, newId(), i % 2 ? taylor : demo);
  }
});

const { state } = loadAllocation(db, householdId);
console.log(`Seeded demo household. Allocated $${(state.totalAllocated / 100).toFixed(2)}, unassigned $${(state.totalUnassigned / 100).toFixed(2)}.`);
console.log('Sign in with demo@moneymap.app / password123 (partner: taylor@moneymap.app / password123)');
