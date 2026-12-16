import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { renderNotification } from '../shared/notifCopy';
import { call, installFakeTelegram, login, resetFakeTelegram } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

describe('free trials and price rises on subscriptions', () => {
  let uninstall = () => {};
  let dad = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
  });

  const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh
  const netflix = (patch: object = {}) => ({
    id: 'netflix',
    title: 'Netflix',
    amount: 9.99,
    category: 'Subscription',
    date: '2026-10-20',
    isSubscription: true,
    frequency: 'Monthly',
    status: 'Active',
    ...patch,
  });
  /** Saving a subscription also catches up its payments to today, so the clock is pinned to the test's day. */
  const put = async (body: { id: string } & Record<string, unknown>, day = '2026-10-27') => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(day));
    try {
      return await call({ method: 'PUT', url: `/api/data/expenses/${body.id}`, cookie: dad, body });
    } finally {
      vi.useRealTimers();
    }
  };
  const expenses = async () => (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses as Record<string, any>[];
  const alerts = async (...kinds: string[]) =>
    (await getDb().query(`SELECT kind, params, dedupe_key FROM notifications WHERE kind = ANY($1) ORDER BY id`, [kinds])) as {
      kind: string;
      params: Record<string, unknown>;
      dedupe_key: string;
    }[];

  describe('a free trial', () => {
    it('is kept on a subscription and only on one, and must be a real day', async () => {
      expect((await put(netflix({ trialEnds: '2026-11-10' }))).status).toBe(200);
      expect((await expenses()).find((e) => e.id === 'netflix')?.trialEnds).toBe('2026-11-10');
      expect(
        (await put({ id: 'lunch', title: 'Lunch', amount: 4, category: 'Food', date: '2026-10-26', isSubscription: false, trialEnds: '2026-11-10' })).status,
      ).toBe(200);
      expect((await expenses()).find((e) => e.id === 'lunch')?.trialEnds).toBeUndefined();
      expect((await put(netflix({ id: 'bad', trialEnds: 'soon' }))).status).toBe(400);
      expect((await put(netflix({ id: 'bad2', trialEnds: '2026-02-30' }))).status).toBe(400);
    });

    it('is reminded about three days before, the day before and on the day, once each, and the day before is not also a renewal', async () => {
      await put(netflix({ trialEnds: '2026-11-10' }));
      for (const day of ['2026-11-06', '2026-11-07', '2026-11-07', '2026-11-09', '2026-11-10', '2026-11-10']) await runReminders(getDb(), at(day));
      const trial = await alerts('trialEnds');
      expect(trial.map((a) => [a.params.days, a.dedupe_key])).toEqual([
        [3, 'trial:netflix:2026-11-10:r3'],
        [1, 'trial:netflix:2026-11-10:r1'],
        [0, 'trial:netflix:2026-11-10:r0'],
      ]);
      expect(trial[0].params).toMatchObject({ title: 'Netflix', amount: '$9.99' });
      expect(renderNotification('en', 'trialEnds', trial[1].params).body).toBe(
        'Free trial of Netflix ends tomorrow, then $9.99. Cancel before then if you do not want it.',
      );
      expect(await alerts('renewalTomorrow')).toEqual([]);
    });

    it('charges nothing until it ends, is recorded as paid on the day it ends, and renews each month from that day', async () => {
      await put(netflix({ trialEnds: '2026-11-10' }));
      await runReminders(getDb(), at('2026-11-09'));
      expect((await expenses()).filter((e) => e.title === 'Netflix' && !e.isSubscription)).toEqual([]);
      await runReminders(getDb(), at('2026-11-10'));
      await runReminders(getDb(), at('2026-12-11'));
      const paid = (await expenses())
        .filter((e) => e.title === 'Netflix' && !e.isSubscription)
        .map((e) => e.date)
        .sort();
      expect(paid).toEqual(['2026-11-10', '2026-12-10']);
      // The renewal reminders are back after the trial: the day before 10 January.
      await runReminders(getDb(), at('2027-01-09'));
      expect((await alerts('renewalTomorrow')).map((a) => a.dedupe_key)).toContain('renew:netflix:2027-01-10');
    });

    it('is not reminded about once the subscription is paused or cancelled', async () => {
      await put(netflix({ trialEnds: '2026-11-10', status: 'Canceled' }));
      await runReminders(getDb(), at('2026-11-09'));
      expect(await alerts('trialEnds', 'renewalTomorrow')).toEqual([]);
    });
  });

  describe('a price rise', () => {
    const bankLine = (patch: object = {}) => ({
      id: 'bank1',
      title: 'NETFLIX.COM',
      amount: 11.99,
      category: 'Subscription',
      date: '2026-10-02',
      isSubscription: false,
      source: 'statement',
      ...patch,
    });

    it('is told once, with the old and the new price, when a payment comes in higher than the recorded one', async () => {
      await put(netflix({ date: '2026-09-02' }));
      await put(bankLine());
      await runReminders(getDb(), at('2026-10-27'));
      await runReminders(getDb(), at('2026-10-28'));
      const rises = await alerts('priceUp');
      expect(rises.map((a) => a.dedupe_key)).toEqual(['price:netflix:bank1']);
      expect(rises[0].params).toMatchObject({ title: 'Netflix', amount: '$11.99', total: '$9.99' });
      expect(renderNotification('en', 'priceUp', rises[0].params).body).toBe(
        'Netflix now costs $11.99 (it was $9.99). Update it in Finance if the price has changed.',
      );
      expect(renderNotification('km', 'priceUp', rises[0].params).body).toContain('$11.99');
    });

    it('does not come back once the price is updated, or once the rise was looked at and left', async () => {
      await put(netflix({ date: '2026-09-02', amount: 11.99 }));
      await put(bankLine());
      await runReminders(getDb(), at('2026-10-27'));
      expect(await alerts('priceUp')).toEqual([]);

      await put(netflix({ date: '2026-09-02', amount: 9.99, priceSeen: 'bank1' }));
      await runReminders(getDb(), at('2026-10-28'));
      expect(await alerts('priceUp')).toEqual([]);
      // The mark is kept with the subscription.
      expect((await expenses()).find((e) => e.id === 'netflix')?.priceSeen).toBe('bank1');
    });

    it('is not told for the payments the app records by itself', async () => {
      await put(netflix({ date: '2026-09-02' }));
      await runReminders(getDb(), at('2026-10-27')); // records the 2 October renewal at the recorded price
      expect((await expenses()).some((e) => e.id === 'rec-netflix-2026-10-02')).toBe(true);
      expect(await alerts('priceUp')).toEqual([]);
    });
  });
});
