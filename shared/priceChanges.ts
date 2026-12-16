import { rielOf } from './constants.js';
import { addDays } from './dates.js';
import { similarText } from './duplicates.js';
import type { Expense } from './types.js';

/**
 * Price rises on subscriptions. A subscription remembers one price; the payments that actually leave the account (a bank line,
 * a bank notification sent to the bot, something typed in) may say a different one: "Netflix $11.99" against a Netflix that is
 * recorded at $9.99. The newest such payment of the last two months, if it is clearly higher, is a price rise. Payments the app
 * records by itself for each renewal (ids starting "rec-") always carry the recorded price, so they are left out.
 */

interface PriceChange {
  subscription: Expense;
  /** The payment that was higher than the recorded price. */
  payment: Expense;
  currency: 'USD' | 'KHR';
  /** The recorded price and the price paid, in the subscription's own currency (dollars, or riel for a riel subscription). */
  was: number;
  now: number;
}

/** How far back a payment can be and still be "the latest". */
export const PRICE_WINDOW_DAYS = 60;

/** A rise has to be a real one, not rounding or the exchange rate: 3% and at least 25 cents (1,000 riel). */
const RISE = 1.03;
const MIN_RISE = { USD: 0.25, KHR: 1000 } as const;

export const priceChanges = (expenses: readonly Expense[], today: string): PriceChange[] => {
  const earliest = addDays(today, -PRICE_WINDOW_DAYS);
  const payments = expenses.filter((e) => !e.isSubscription && !e.id.startsWith('rec-') && e.date >= earliest && e.date <= today);
  const out: PriceChange[] = [];
  for (const subscription of expenses) {
    if (!subscription.isSubscription || subscription.status !== 'Active') continue;
    const currency = subscription.currency === 'KHR' ? 'KHR' : 'USD';
    // Nothing paid during a free trial says what it costs afterwards.
    const since = [earliest, subscription.date, subscription.trialEnds ?? ''].reduce((a, b) => (a > b ? a : b));
    const latest = payments
      .filter((p) => p.date >= since && (p.currency === 'KHR' ? 'KHR' : 'USD') === currency && similarText(p.title, subscription.title))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))[0];
    if (!latest || latest.id === subscription.priceSeen) continue;
    const [was, now] = currency === 'KHR' ? [rielOf(subscription), rielOf(latest)] : [subscription.amount, latest.amount];
    if (now >= was * RISE && now - was >= MIN_RISE[currency]) out.push({ subscription, payment: latest, currency, was, now });
  }
  return out.sort((a, b) => a.subscription.title.localeCompare(b.subscription.title));
};
