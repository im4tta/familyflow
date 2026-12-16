import { nextChargeDate } from './constants.js';
import { addDays, parseISODate, toISODate } from './dates.js';
import { refillStats } from './gas.js';
import { payments as madePayments } from './spending.js';
import type { Expense, ExpenseCategory } from './types.js';

/**
 * Things worth knowing about the family's spending, worked out from what is already recorded: where the month is
 * heading, a category that jumped, a payment far above the usual, and what is due soon (renewals, the next gas refill,
 * the next utility bill). Pure, so the app and tests share it.
 */

export type Insight =
  | { kind: 'pace'; projected: number; budget?: number }
  | { kind: 'categoryUp'; category: ExpenseCategory; now: number; before: number }
  | { kind: 'unusual'; expense: Expense; times: number }
  | { kind: 'renewals'; count: number; total: number }
  | { kind: 'gasDue'; date: string; daysLeft: number }
  | { kind: 'billDue'; category: 'Electricity' | 'Water'; date: string };

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const sumBy = (list: Expense[]) => {
  const totals = new Map<ExpenseCategory, number>();
  for (const e of list) totals.set(e.category, (totals.get(e.category) ?? 0) + e.amount);
  return totals;
};

export const spendingInsights = (expenses: Expense[], today: string, monthlyBudget = 0): Insight[] => {
  const out: Insight[] = [];
  const payments = madePayments(expenses, today);
  const month = today.slice(0, 7);
  const dayOfMonth = Number(today.slice(8, 10));
  const now = parseISODate(today);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const thisMonth = payments.filter((e) => e.date.startsWith(month));
  const spent = thisMonth.reduce((s, e) => s + e.amount, 0);

  // Where the month is heading, once there are enough days to judge (the first days are mostly rent and bills).
  if (dayOfMonth >= 5 && dayOfMonth < daysInMonth && spent > 0) {
    out.push({ kind: 'pace', projected: Math.round((spent / dayOfMonth) * daysInMonth), budget: monthlyBudget || undefined });
  }

  // The category that grew most against the same days of last month.
  const lastMonthStart = toISODate(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const lastMonthSameDay = toISODate(
    new Date(now.getFullYear(), now.getMonth() - 1, Math.min(dayOfMonth, new Date(now.getFullYear(), now.getMonth(), 0).getDate())),
  );
  const before = sumBy(payments.filter((e) => e.date >= lastMonthStart && e.date <= lastMonthSameDay));
  const jumps = [...sumBy(thisMonth)]
    .map(([category, total]) => ({ category, now: total, before: before.get(category) ?? 0 }))
    .filter((c) => c.before > 0 && c.now - c.before >= 10 && c.now >= c.before * 1.3)
    .sort((a, b) => b.now - b.before - (a.now - a.before));
  if (jumps[0]) out.push({ kind: 'categoryUp', ...jumps[0] });

  // A payment this month far above what that category usually costs.
  const unusual = thisMonth
    .map((e) => {
      const usual = payments.filter((o) => o.category === e.category && o.id !== e.id && !o.date.startsWith(month)).map((o) => o.amount);
      return { expense: e, times: usual.length >= 4 ? e.amount / median(usual) : 0 };
    })
    .filter((u) => u.times >= 3 && u.expense.amount >= 20)
    .sort((a, b) => b.times - a.times)[0];
  if (unusual) out.push({ kind: 'unusual', expense: unusual.expense, times: Math.round(unusual.times) });

  // Subscriptions renewing within a week.
  const weekEnd = addDays(today, 7);
  const renewing = expenses.filter((e) => {
    if (!e.isSubscription || e.status !== 'Active') return false;
    const next = toISODate(nextChargeDate(e, now));
    return next >= today && next <= weekEnd;
  });
  if (renewing.length) out.push({ kind: 'renewals', count: renewing.length, total: renewing.reduce((s, e) => s + e.amount, 0) });

  // The next cooking-gas refill, from the family's own rhythm.
  const gas = refillStats(expenses, today);
  if (gas.nextRefill && gas.nextRefill <= addDays(today, 5)) {
    out.push({ kind: 'gasDue', date: gas.nextRefill, daysLeft: dayNumber(gas.nextRefill) - dayNumber(today) });
  }

  // Utility bills come about monthly: the next one is due when the last is a month old and none came since.
  for (const category of ['Electricity', 'Water'] as const) {
    const dates = payments
      .filter((e) => e.category === category)
      .map((e) => e.date)
      .sort();
    if (dates.length < 2) continue;
    const gaps = dates
      .slice(1)
      .map((d, i) => dayNumber(d) - dayNumber(dates[i]))
      .filter((g) => g >= 20);
    if (!gaps.length) continue;
    const due = addDays(dates[dates.length - 1], Math.round(median(gaps.slice(-6))));
    if (due >= addDays(today, -3) && due <= weekEnd) out.push({ kind: 'billDue', category, date: due });
  }
  return out;
};
