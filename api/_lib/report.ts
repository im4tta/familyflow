import { addDays, parseISODate, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { COPY, categoryLabel, describeExpense, EXPENSE_COLUMNS, expenseFromRow, type Lang, type Period, usd } from './botCommon.js';
import type { Db } from './db.js';
import type { Buttons } from './telegram.js';

/**
 * Spending reports for the bot: /report, the 📊 button and the monthly report on the 1st all come from here. Amounts
 * are US dollars (as stored); dates are the Phnom Penh calendar.
 */

const PERIODS: Period[] = ['week', 'month', 'lastMonth', 'year'];
export const isPeriod = (p: string): p is Period => (PERIODS as string[]).includes(p);

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/** The same day `months` months away, kept inside that month (31 March - 1 month = 28/29 February). */
const shiftMonth = (iso: string, months: number) => {
  const d = parseISODate(iso);
  const last = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate();
  return toISODate(new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), last)));
};

/** The period's days, and the equally long stretch just before it to compare with ("this month so far" vs the same days last month). */
const periodRange = (period: Period, today: string) => {
  const d = parseISODate(today);
  if (period === 'week') {
    const from = addDays(today, -((d.getDay() + 6) % 7)); // weeks start on Monday
    return { from, to: today, prevFrom: addDays(from, -7), prevTo: addDays(today, -7) };
  }
  if (period === 'month') {
    const from = `${today.slice(0, 7)}-01`;
    return { from, to: today, prevFrom: shiftMonth(from, -1), prevTo: shiftMonth(today, -1) };
  }
  if (period === 'lastMonth') {
    const from = toISODate(new Date(d.getFullYear(), d.getMonth() - 1, 1));
    return { from, to: addDays(`${today.slice(0, 7)}-01`, -1), prevFrom: shiftMonth(from, -1), prevTo: addDays(from, -1) };
  }
  const from = `${today.slice(0, 4)}-01-01`;
  return { from, to: today, prevFrom: shiftMonth(from, -12), prevTo: shiftMonth(today, -12) };
};

/** The four periods to pick from (/report and the 📊 button). */
export const periodButtons = (lang: Lang): Buttons => {
  const p = COPY[lang].periods;
  return [
    [
      { text: p.week, data: 'r:week' },
      { text: p.month, data: 'r:month' },
    ],
    [
      { text: p.lastMonth, data: 'r:lastMonth' },
      { text: p.year, data: 'r:year' },
    ],
  ];
};

/** Under a report: the other periods, and the same report as a CSV file. */
export const reportButtons = (lang: Lang, period: Period): Buttons => [
  PERIODS.filter((p) => p !== period).map((p) => ({ text: COPY[lang].periods[p], data: `r:${p}` })),
  [{ text: COPY[lang].csvButton, data: `r:csv:${period}` }],
];

const bar = (share: number) => {
  const filled = Math.round(share * 10);
  return '▓'.repeat(filled) + '░'.repeat(10 - filled);
};

export const buildReport = async (db: Db, lang: Lang, period: Period, now = new Date()) => {
  const t = COPY[lang];
  const range = periodRange(period, toISODate(phnomPenhDate(now)));
  const [rows, before, settings] = await db.batch([
    { text: `SELECT ${EXPENSE_COLUMNS} FROM expenses WHERE date >= $1 AND date <= $2 ORDER BY date, id`, params: [range.from, range.to] },
    { text: `SELECT coalesce(sum(amount), 0)::float AS total FROM expenses WHERE date >= $1 AND date <= $2`, params: [range.prevFrom, range.prevTo] },
    { text: `SELECT monthlybudget FROM app_settings WHERE user_id = '__family__'` },
  ]);
  const expenses = rows.map(expenseFromRow);
  const lines = [`📊 ${t.periods[period]} · ${range.from} – ${range.to}`];
  if (!expenses.length) return [...lines, t.nothingInPeriod].join('\n');

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const days = dayNumber(range.to) - dayNumber(range.from) + 1;
  const previous = Number(before[0]?.total ?? 0);
  const budget = Number(settings[0]?.monthlybudget ?? 0);
  lines.push(t.reportTotal(usd(total), expenses.length), t.dailyAverage(usd(total / days)));
  if (previous > 0) {
    const change = Math.round(((total - previous) / previous) * 100);
    lines.push(t.vsPrevious(`${change > 0 ? '▲ +' : change < 0 ? '▼ ' : ''}${change}%`, usd(previous)));
  }
  if ((period === 'month' || period === 'lastMonth') && budget > 0) lines.push(t.budgetUsed(Math.round((total / budget) * 100), usd(budget)));

  const byCategory = new Map<string, number>();
  for (const e of expenses) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);
  lines.push('', t.byCategory);
  for (const [category, sum] of [...byCategory].sort((a, b) => b[1] - a[1]))
    lines.push(`${categoryLabel(category, lang)} ${bar(sum / total)} ${Math.round((sum / total) * 100)}% · ${usd(sum)}`);

  // Titles are grouped loosely ("Coffee" and "coffee " are one), shown as first written.
  const byTitle = new Map<string, { title: string; sum: number; count: number }>();
  for (const e of expenses) {
    const key = e.title.trim().toLowerCase();
    const entry = byTitle.get(key) ?? { title: e.title.trim(), sum: 0, count: 0 };
    entry.sum += e.amount;
    entry.count += 1;
    byTitle.set(key, entry);
  }
  lines.push('', t.topTitles);
  [...byTitle.values()]
    .sort((a, b) => b.sum - a.sum)
    .slice(0, 5)
    .forEach((x, i) => {
      lines.push(`${i + 1}. ${x.title} · ${usd(x.sum)}${x.count > 1 ? ` (${x.count}×)` : ''}`);
    });

  const biggest = expenses.reduce((a, b) => (b.amount > a.amount ? b : a));
  lines.push('', t.biggest(describeExpense(biggest, lang)));
  return lines.join('\n');
};

// A cell that starts with = + - @ would run as a formula when the file is opened in a spreadsheet.
const cell = (v: string) => {
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The period's expenses as CSV (with a BOM, so Excel reads Khmer titles correctly). */
export const reportCsv = async (db: Db, lang: Lang, period: Period, now = new Date()) => {
  const range = periodRange(period, toISODate(phnomPenhDate(now)));
  const rows = await db.query(`SELECT date, title, category, amount, currency, source FROM expenses WHERE date >= $1 AND date <= $2 ORDER BY date, id`, [
    range.from,
    range.to,
  ]);
  const lines = rows.map((r) =>
    [r.date, r.title ?? '', r.category ?? '', Number(r.amount).toFixed(2), r.currency || 'USD', r.source ?? 'app'].map((v) => cell(String(v))).join(','),
  );
  return {
    fileName: `familyflow-${range.from}-${range.to}.csv`,
    content: `﻿${['date,title,category,amount_usd,currency,source', ...lines].join('\n')}\n`,
    caption: `📊 ${COPY[lang].periods[period]} · ${range.from} – ${range.to}`,
  };
};
