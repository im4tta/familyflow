import { toISODate } from '../../shared/dates.js';
import { addCycle, parseFrequency } from '../../shared/frequency.js';
import type { Db } from './db.js';

/**
 * Turns each active subscription into one dated expense per elapsed billing cycle, so spending history and analytics
 * include renewals that already happened. Ids are deterministic (subscription + date) which makes this safe to run
 * from several devices or from the cron job at once.
 */
export const generateRecurringExpenses = async (db: Db, today: Date): Promise<number> => {
  const todayStr = toISODate(today);
  const [subs, existing] = await db.batch([
    { text: `SELECT id, title, amount, category, date, frequency, currency, riel, trial_ends FROM expenses WHERE issubscription = TRUE AND status = 'Active'` },
    { text: `SELECT title, date FROM expenses WHERE issubscription IS NOT TRUE` },
  ]);
  const seen = new Set(existing.map((e) => `${e.title}|${e.date}`));
  const inserts: { text: string; params: unknown[] }[] = [];

  for (const sub of subs) {
    // After a free trial, payments start on the day it ends (that day is the first) and go on from there; without one they
    // start a period after the subscription's own date.
    const trial = !!sub.trial_ends;
    const [y, m, d] = String(sub.trial_ends || sub.date)
      .split('-')
      .map(Number);
    if (!y) continue;
    let next = new Date(y, m - 1, d);
    const frequency = String(sub.frequency ?? '');
    // Sixty periods back from the start; a period of days is short enough to need far more than that.
    const periods = parseFrequency(frequency).unit === 'day' ? 1000 : 60;
    for (let i = 0; i < periods; i++) {
      if (!trial || i > 0) next = addCycle(next, frequency);
      const dateStr = toISODate(next);
      if (dateStr > todayStr) break;
      if (seen.has(`${sub.title}|${dateStr}`)) continue;
      seen.add(`${sub.title}|${dateStr}`);
      inserts.push({
        text: `INSERT INTO expenses (id, title, amount, category, date, issubscription, currency, riel) VALUES ($1,$2,$3,$4,$5,FALSE,$6,$7) ON CONFLICT (id) DO NOTHING`,
        params: [
          `rec-${sub.id}-${dateStr}`,
          sub.title,
          sub.amount,
          sub.category,
          dateStr,
          sub.currency ?? 'USD',
          sub.currency === 'KHR' ? (sub.riel ?? null) : null,
        ],
      });
    }
  }
  if (inserts.length) await db.batch(inserts);
  return inserts.length;
};
