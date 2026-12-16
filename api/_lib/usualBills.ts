import { addDays } from '../../shared/dates.js';
import { type Payment, USUAL_CATEGORIES, usualAmountText, usualBills, usualReminder, usualState } from '../../shared/usualBills.js';
import type { Db } from './db.js';
import { notify } from './push.js';

/**
 * Tells the parents when a bill they pay every month is about to be due or looks forgotten, from what they have paid before (see
 * shared/usualBills.ts): once when its usual day is near or has just passed, and once more when it is late. Each notice is keyed by bill,
 * month and stage, so the daily job can run any number of times and a missed day is made up.
 */
export const remindUsualBills = async (db: Db, todayS: string): Promise<string[]> => {
  const rows = await db.query(
    `SELECT title, amount, category, date, currency, riel, bill FROM expenses WHERE category = ANY($1::text[]) AND issubscription = FALSE AND date >= $2`,
    [USUAL_CATEGORIES, addDays(todayS, -400)],
  );
  const payments: Payment[] = rows.map((r) => ({
    title: r.title,
    amount: Number(r.amount),
    category: r.category,
    date: r.date,
    isSubscription: false,
    currency: r.currency === 'KHR' ? 'KHR' : 'USD',
    riel: r.riel == null ? undefined : Number(r.riel),
    bill: r.bill ?? null,
  }));
  const sent: string[] = [];
  for (const bill of usualBills(payments, todayS)) {
    const stage = usualReminder(usualState(bill, payments, todayS).state);
    if (!stage) continue;
    const dedupeKey = `usual:${bill.key}:${todayS.slice(0, 7)}:${stage}`;
    const id = await notify(db, {
      kind: stage === 'soon' ? 'usualSoon' : 'usualLate',
      params: { title: bill.title, day: bill.day, amount: usualAmountText(bill), module: 'Finance' },
      url: '/finance',
      dedupeKey,
    });
    if (id) sent.push(dedupeKey);
  }
  return sent;
};
