import { addDays } from '../../shared/dates.js';
import { leadReminder } from '../../shared/leadTimes.js';
import { PRICE_WINDOW_DAYS, priceChanges } from '../../shared/priceChanges.js';
import type { Expense } from '../../shared/types.js';
import type { Db } from './db.js';
import { notify } from './push.js';

/** A free trial is reminded about three days before it ends, the day before and on the day: the days to cancel it. */
const TRIAL_LEADS = [3, 1, 0];

type Row = Record<string, unknown>;

const toExpense = (r: Row, isSubscription: boolean): Expense => ({
  id: String(r.id),
  title: String(r.title ?? ''),
  amount: Number(r.amount),
  category: (r.category as Expense['category']) ?? 'Other',
  date: String(r.date ?? ''),
  isSubscription,
  frequency: (r.frequency as string | null) ?? undefined,
  currency: r.currency === 'KHR' ? 'KHR' : 'USD',
  riel: r.riel === null || r.riel === undefined ? undefined : Number(r.riel),
  status: isSubscription ? 'Active' : undefined,
  trialEnds: (r.trial_ends as string | null) || undefined,
  priceSeen: (r.price_seen as string | null) || undefined,
});

const price = (amount: number, currency: 'USD' | 'KHR') => (currency === 'KHR' ? `${Math.round(amount).toLocaleString('en-US')}៛` : `$${amount.toFixed(2)}`);

/**
 * Daily reminders about subscriptions, for the parents: a free trial about to end (so it can be cancelled before it is charged), and
 * a payment that came in higher than the recorded price (a price rise: the bank line, or the notification sent to the bot, says
 * more than the subscription does). Each has a dedupe key (the subscription, and the trial day and stage or the payment), so
 * running the job again never repeats one.
 */
export const remindSubscriptions = async (db: Db, today: string): Promise<string[]> => {
  const sent: string[] = [];
  const [subRows, paymentRows] = await Promise.all([
    db.query<Row>(
      `SELECT id, title, amount, category, date, frequency, currency, riel, trial_ends, price_seen FROM expenses WHERE issubscription = TRUE AND status = 'Active'`,
    ),
    db.query<Row>(
      `SELECT id, title, amount, category, date, currency, riel FROM expenses WHERE issubscription IS NOT TRUE AND id NOT LIKE 'rec-%' AND date >= $1 AND date <= $2`,
      [addDays(today, -PRICE_WINDOW_DAYS), today],
    ),
  ]);
  const subs = subRows.map((r) => toExpense(r, true));

  for (const sub of subs) {
    const r = sub.trialEnds ? leadReminder(sub.trialEnds, TRIAL_LEADS, today) : null;
    if (!sub.trialEnds || !r) continue;
    const key = `trial:${sub.id}:${sub.trialEnds}:${r.stage}`;
    const cost = sub.currency === 'KHR' ? price(sub.riel ?? sub.amount * 4000, 'KHR') : price(sub.amount, 'USD');
    if (
      await notify(db, {
        kind: 'trialEnds',
        params: { title: sub.title, amount: cost, days: r.days, module: 'Finance' },
        url: `/finance?open=${sub.id}&type=Expense`,
        dedupeKey: key,
      })
    )
      sent.push(key);
  }

  for (const change of priceChanges([...subs, ...paymentRows.map((r) => toExpense(r, false))], today)) {
    const key = `price:${change.subscription.id}:${change.payment.id}`;
    if (
      await notify(db, {
        kind: 'priceUp',
        params: { title: change.subscription.title, amount: price(change.now, change.currency), total: price(change.was, change.currency), module: 'Finance' },
        url: `/finance?open=${change.subscription.id}&type=Expense`,
        dedupeKey: key,
      })
    )
      sent.push(key);
  }
  return sent;
};
