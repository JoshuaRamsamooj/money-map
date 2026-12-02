import { Router } from 'express';
import { all, type DB } from '../db.js';
import { currentUser } from '../auth.js';
import { NON_CASHFLOW } from '../ingestion/categorize.js';

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

export function insightRoutes(db: DB) {
  const r = Router();

  /**
   * Monthly income vs spending. Transfers between your own accounts (category "Transfer") are
   * left out, so paying a credit card from chequing isn't counted as spending twice.
   */
  r.get('/cashflow', (req, res) => {
    const u = currentUser(req);
    const n = Math.min(Math.max(parseInt(String(req.query.months ?? '6'), 10) || 6, 1), 24);
    const accountId = typeof req.query.accountId === 'string' && req.query.accountId ? req.query.accountId : null;

    const now = new Date();
    const keys: string[] = [];
    for (let i = n - 1; i >= 0; i--) keys.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
    const from = `${keys[0]}-01`;

    const excluded = [...NON_CASHFLOW];
    const placeholders = excluded.map(() => '?').join(',');
    const accFilter = accountId ? 'AND t.account_id = ?' : '';
    const accParams = accountId ? [accountId] : [];

    const rows = all<{ month: string; income: number; expenses: number; count: number }>(
      db,
      `SELECT substr(t.date, 1, 7) AS month,
              SUM(CASE WHEN t.amount > 0 THEN t.amount ELSE 0 END) AS income,
              SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END) AS expenses,
              COUNT(*) AS count
         FROM transactions t
        WHERE t.household_id = ? AND t.date >= ? AND t.category NOT IN (${placeholders}) ${accFilter}
        GROUP BY month`,
      u.householdId, from, ...excluded, ...accParams,
    );
    const byMonth = new Map(rows.map((r) => [r.month, r]));
    const months = keys.map((k) => {
      const m = byMonth.get(k);
      const income = m?.income ?? 0;
      const expenses = m?.expenses ?? 0;
      return { month: k, income, expenses, net: income - expenses, count: m?.count ?? 0 };
    });

    const selected = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : keys[keys.length - 1];
    const categories = all<{ category: string; amount: number; count: number }>(
      db,
      `SELECT t.category, SUM(-t.amount) AS amount, COUNT(*) AS count
         FROM transactions t
        WHERE t.household_id = ? AND substr(t.date, 1, 7) = ? AND t.amount < 0 AND t.category NOT IN (${placeholders}) ${accFilter}
        GROUP BY t.category ORDER BY amount DESC`,
      u.householdId, selected, ...excluded, ...accParams,
    );
    const incomeSources = all<{ category: string; amount: number; count: number }>(
      db,
      `SELECT t.category, SUM(t.amount) AS amount, COUNT(*) AS count
         FROM transactions t
        WHERE t.household_id = ? AND substr(t.date, 1, 7) = ? AND t.amount > 0 AND t.category NOT IN (${placeholders}) ${accFilter}
        GROUP BY t.category ORDER BY amount DESC`,
      u.householdId, selected, ...excluded, ...accParams,
    );

    const active = months.filter((m) => m.count > 0);
    const avg = (f: (m: (typeof months)[number]) => number) => (active.length ? Math.round(active.reduce((s, m) => s + f(m), 0) / active.length) : 0);
    const totalIncome = months.reduce((s, m) => s + m.income, 0);
    const totalNet = months.reduce((s, m) => s + m.net, 0);
    res.json({
      months,
      selectedMonth: selected,
      categories,
      incomeSources,
      averages: { income: avg((m) => m.income), expenses: avg((m) => m.expenses), net: avg((m) => m.net) },
      savingsRate: totalIncome > 0 ? totalNet / totalIncome : null,
    });
  });

  return r;
}
