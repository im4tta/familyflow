import { describe, expect, it } from 'vitest';
import { nextChargeDate, onTrial } from '../shared/constants';
import { toISODate } from '../shared/dates';
import { priceChanges } from '../shared/priceChanges';
import type { Expense } from '../shared/types';

const TODAY = '2026-10-27';
const sub = (patch: Partial<Expense> = {}): Expense => ({
  id: 'netflix',
  title: 'Netflix',
  amount: 9.99,
  category: 'Subscription',
  date: '2026-06-02',
  isSubscription: true,
  frequency: 'Monthly',
  status: 'Active',
  ...patch,
});
const paid = (patch: Partial<Expense> = {}): Expense => ({
  id: 'p1',
  title: 'NETFLIX.COM',
  amount: 11.99,
  category: 'Subscription',
  date: '2026-10-02',
  isSubscription: false,
  ...patch,
});
const changes = (...expenses: Expense[]) => priceChanges(expenses, TODAY);

describe('price rises on subscriptions', () => {
  it('spots a payment that is higher than the recorded price, whatever the bank calls the shop', () => {
    const [c] = changes(sub(), paid());
    expect(c).toMatchObject({ was: 9.99, now: 11.99, currency: 'USD' });
    expect(c.subscription.id).toBe('netflix');
    expect(c.payment.id).toBe('p1');
    expect(changes(sub({ title: 'Spotify' }), paid({ title: 'Spotify Premium AB' }))).toHaveLength(1);
  });

  it('says nothing about the renewals the app records itself, equal or lower prices, or a rise too small to mean anything', () => {
    expect(changes(sub(), paid({ id: 'rec-netflix-2026-10-02', amount: 11.99 }))).toEqual([]);
    expect(changes(sub(), paid({ amount: 9.99 }))).toEqual([]);
    expect(changes(sub(), paid({ amount: 8.99 }))).toEqual([]);
    expect(changes(sub(), paid({ amount: 10.1 }))).toEqual([]); // 1%, 11 cents
    expect(changes(sub({ amount: 2 }), paid({ amount: 2.2 }))).toEqual([]); // 10%, 20 cents
    expect(changes(sub({ amount: 2 }), paid({ amount: 2.25 }))).toHaveLength(1);
  });

  it('only looks at recent payments of that subscription, in its own currency, after it began', () => {
    expect(changes(sub(), paid({ date: '2026-08-01' }))).toEqual([]); // older than two months
    expect(changes(sub({ date: '2026-10-10' }), paid({ date: '2026-10-02' }))).toEqual([]); // before it began
    expect(changes(sub(), paid({ title: 'Disney+' }))).toEqual([]);
    expect(changes(sub(), paid({ currency: 'KHR', riel: 48_000 }))).toEqual([]);
    expect(changes(sub({ status: 'Paused' }), paid())).toEqual([]);
    expect(changes(sub(), paid({ date: '2026-10-30' }))).toEqual([]); // not yet
  });

  it('compares the newest payment: a rise that was followed by the usual price is not one any more', () => {
    expect(changes(sub(), paid(), paid({ id: 'p2', date: '2026-10-20', amount: 9.99 }))).toEqual([]);
    expect(changes(sub(), paid({ amount: 10.99 }), paid({ id: 'p2', date: '2026-10-20', amount: 11.99 }))[0].now).toBe(11.99);
  });

  it('stays quiet about a rise that was looked at, and speaks again for a newer payment', () => {
    expect(changes(sub({ priceSeen: 'p1' }), paid())).toEqual([]);
    expect(changes(sub({ priceSeen: 'p1' }), paid(), paid({ id: 'p2', date: '2026-10-20', amount: 12.99 }))[0].payment.id).toBe('p2');
  });

  it('counts nothing paid during a free trial, since it says nothing about the price after it', () => {
    expect(changes(sub({ trialEnds: '2026-10-15' }), paid({ date: '2026-10-05', amount: 1 }))).toEqual([]);
    expect(changes(sub({ trialEnds: '2026-10-15' }), paid({ date: '2026-10-15' }))).toHaveLength(1);
  });

  it('works in riel for a riel subscription, with room for the exchange rate', () => {
    const khr = sub({ title: 'Cable TV', amount: 10, currency: 'KHR', riel: 40_000 });
    const [c] = changes(khr, paid({ title: 'Cable TV', currency: 'KHR', amount: 12.5, riel: 50_000 }));
    expect([c.was, c.now, c.currency]).toEqual([40_000, 50_000, 'KHR']);
    expect(changes(khr, paid({ title: 'Cable TV', currency: 'KHR', amount: 10.1, riel: 40_400 }))).toEqual([]);
  });
});

describe('free trials', () => {
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const next = (e: Parameters<typeof nextChargeDate>[0], today: string) => toISODate(nextChargeDate(e, day(today)));

  it('is on for the day it ends, and over after it', () => {
    expect(onTrial({ trialEnds: '2026-10-30' }, '2026-10-27')).toBe(true);
    expect(onTrial({ trialEnds: '2026-10-27' }, '2026-10-27')).toBe(true);
    expect(onTrial({ trialEnds: '2026-10-26' }, '2026-10-27')).toBe(false);
    expect(onTrial({ trialEnds: null }, '2026-10-27')).toBe(false);
    expect(onTrial({}, '2026-10-27')).toBe(false);
  });

  it('is first charged on the day it ends, then each period from that day', () => {
    const e = { date: '2026-10-20', frequency: 'Monthly' };
    expect(next(e, '2026-10-27')).toBe('2026-11-20'); // no trial: counted from its own date
    expect(next({ ...e, trialEnds: '2026-11-03' }, '2026-10-27')).toBe('2026-11-03'); // the day the trial ends
    expect(next({ ...e, trialEnds: '2026-11-03' }, '2026-11-03')).toBe('2026-11-03');
    expect(next({ ...e, trialEnds: '2026-11-03' }, '2026-11-04')).toBe('2026-12-03'); // then monthly from that day
    expect(next({ ...e, trialEnds: '2026-10-10' }, '2026-10-27')).toBe('2026-11-10'); // a trial that ended long ago
  });
});
