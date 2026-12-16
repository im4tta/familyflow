import { addDays, phnomPenhDate, toISODate } from '../../shared/dates.js';
import type { Db } from './db.js';
import { notify } from './push.js';
import { sendWeeklyFamily } from './weekly.js';

/** Spending alerts that need no AI: the 80% / 100% budget warnings and the Monday summary of last week. */

const usd = (n: number) => `$${n.toFixed(2)}`;
const THRESHOLDS = [100, 80];

/**
 * This month's spending (Phnom Penh calendar) by category, biggest first, and the family's monthly budget. It counts what
 * the app shows as "spent" (shared/spending.ts): payments made up to today, not the master rows of subscriptions.
 */
export const monthSpending = async (db: Db, now = new Date()) => {
  const today = toISODate(phnomPenhDate(now));
  const month = today.slice(0, 7);
  const [rows, settings] = await db.batch([
    {
      text: `SELECT category, sum(amount)::float AS total, count(*)::int AS n FROM expenses
             WHERE date LIKE $1 AND date <= $2 AND issubscription IS NOT TRUE GROUP BY category ORDER BY total DESC`,
      params: [`${month}-%`, today],
    },
    { text: `SELECT monthlybudget FROM app_settings WHERE user_id = '__family__'` },
  ]);
  const byCategory = rows.map((r) => ({ category: String(r.category), total: Number(r.total), count: Number(r.n) }));
  return {
    month,
    byCategory,
    total: byCategory.reduce((s, c) => s + c.total, 0),
    budget: Number(settings[0]?.monthlybudget ?? 0),
  };
};

/**
 * Called after spending is added. Tells the whole family once a month when spending passes 80% and again at 100% of the
 * monthly budget (each threshold has its own dedupe key, so it is never repeated).
 */
export const checkBudget = async (db: Db, now = new Date()) => {
  const { month, total, budget } = await monthSpending(db, now);
  if (budget <= 0) return null;
  const percent = (total / budget) * 100;
  const threshold = THRESHOLDS.find((t) => percent >= t);
  if (!threshold) return null;
  return notify(db, {
    kind: 'budgetWarning',
    params: { percent: Math.round(percent), amount: usd(total), total: usd(budget), module: 'Finance' },
    url: '/finance',
    dedupeKey: `budget:${month}:${threshold}`,
  });
};

/** Monday morning: what was spent Monday–Sunday last week, the biggest category, and the month so far. */
export const weeklySummary = async (db: Db, now = new Date()) => {
  const today = phnomPenhDate(now);
  if (today.getDay() !== 1) return null;
  const todayS = toISODate(today);
  const from = addDays(todayS, -7);
  const to = addDays(todayS, -1);
  const rows = await db.query<{ category: string; total: number }>(
    `SELECT category, sum(amount)::float AS total FROM expenses WHERE date >= $1 AND date <= $2 AND issubscription IS NOT TRUE GROUP BY category ORDER BY total DESC`,
    [from, to],
  );
  const week = rows.reduce((s, r) => s + Number(r.total), 0);
  const { total } = await monthSpending(db, now);
  // The push and the inbox carry the money; Telegram gets the whole family's week (api/_lib/weekly.ts), once (the key).
  const id =
    week > 0
      ? await notify(db, {
          kind: 'weeklySummary',
          params: { amount: usd(week), category: rows[0]?.category, total: usd(total), module: 'Finance' },
          url: '/finance',
          dedupeKey: `week:${from}`,
          telegram: false,
        })
      : null;
  await sendWeeklyFamily(db, now, `weekly:${from}`);
  return id;
};
