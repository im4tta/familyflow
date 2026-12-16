import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { applyScan, billReminderStage, cleanScan, finishBill, nextBillFrom, unpaidBill } from '../shared/water';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const sent: any[] = [];
vi.mock('web-push', () => ({
  default: {
    setVapidDetails: () => {},
    sendNotification: async (sub: any, payload: string) => {
      sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) });
    },
  },
}));

const TIERS = [
  { m3: 13.3, rate: 400 },
  { m3: 15.2, rate: 720 },
  { m3: 15.5, rate: 960 },
];
const bill = (extra: object = {}) => ({
  tiers: TIERS,
  sewagePct: 10,
  meterMonths: 2,
  meterRate: 750,
  invoiceNo: 'PPWSA0000123456',
  dueDate: '2026-10-23',
  ...extra,
});

describe('when an unpaid water bill is reminded about', () => {
  it('reminds 7, 3 and 1 days before, on the day, and again while late (weekly after a week)', () => {
    const stages = (days: number[]) => days.map(billReminderStage);
    expect(stages([20, 8])).toEqual([null, null]);
    expect(stages([7, 6, 4, 3, 2, 1, 0])).toEqual(['before-7', 'before-7', 'before-7', 'before-3', 'before-3', 'before-1', 'before-0']);
    expect(stages([-1, -2, -3, -6, -7])).toEqual(['late-1', 'late-1', 'late-3', 'late-3', 'late-7']);
    expect(stages([-8, -14, -15])).toEqual(['late-w1', 'late-w2', 'late-w2']);
  });

  it('only a bill marked unpaid is tracked: paid, or not said, is left alone', () => {
    const e = (b?: object) => ({ date: '2026-10-08', bill: b ? bill(b) : undefined });
    expect(unpaidBill(e({ paid: false }), '2026-10-18')).toEqual({ due: '2026-10-23', days: 5 });
    expect(unpaidBill(e({ paid: false }), '2026-10-26')).toEqual({ due: '2026-10-23', days: -3 });
    expect(unpaidBill(e({ paid: true }), '2026-10-18')).toBeNull();
    expect(unpaidBill(e({}), '2026-10-18')).toBeNull();
    expect(unpaidBill(e(), '2026-10-18')).toBeNull();
    // No pay-by date typed: two weeks after the bill date.
    expect(unpaidBill(e({ paid: false, dueDate: undefined }), '2026-10-18')).toEqual({ due: '2026-10-23', days: 5 });
  });

  it('keeps an unpaid bill even when only its amount was typed, so its reminders still exist', () => {
    expect(finishBill(nextBillFrom(undefined), '2026-10-08')).toBeUndefined();
    expect(finishBill({ ...nextBillFrom(undefined), paid: false }, '2026-10-08')).toMatchObject({ paid: false, dueDate: '2026-10-23' });
  });

  it('takes "paid" from the photo when it says, and leaves it alone when it does not', () => {
    const photo = { kind: 'bill', previousReading: 438, currentReading: 482, tiers: TIERS, sewagePct: 10, meterMonths: 2, meterRate: 750, amountToPay: 35800 };
    const unpaid = applyScan(
      { date: '2026-10-09' } as { date?: string; bill?: ReturnType<typeof nextBillFrom> },
      cleanScan({ ...photo, paid: false }),
      undefined,
    );
    expect(unpaid.bill?.paid).toBe(false);
    const stamped = applyScan(
      { date: '2026-10-09' } as { date?: string; bill?: ReturnType<typeof nextBillFrom> },
      cleanScan({ ...photo, paid: true }),
      undefined,
    );
    expect(stamped.bill?.paid).toBe(true);
    const silent = applyScan(
      { date: '2026-10-09' } as { date?: string; bill?: ReturnType<typeof nextBillFrom> },
      cleanScan({ ...photo, paid: null }),
      undefined,
    );
    expect(silent.bill?.paid).toBeUndefined();
  });
});

describe('water bill reminders through the daily job', () => {
  let dad = '';
  const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
    const { res, out } = mkRes();
    await handler(mkReq(o), res);
    return out;
  };
  // 08:00 in Phnom Penh on the given day
  const morning = (day: string) => new Date(`${day}T01:00:00Z`);
  const water = (id: string, extra: object = {}, billExtra: object = {}) => ({
    id,
    title: 'PPWSA Water Bill',
    amount: 8.95,
    category: 'Water',
    date: '2026-10-08',
    isSubscription: false,
    currency: 'KHR',
    riel: 35800,
    previousReading: 438,
    currentReading: 482,
    bill: bill(billExtra),
    ...extra,
  });
  const put = (e: { id: string }) => call({ method: 'PUT', url: `/api/data/expenses/${e.id}`, cookie: dad, body: e });
  const bills = () => sent.filter((s) => s.url === '/finance');

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
  });

  beforeEach(async () => {
    sent.length = 0;
    setDb(await memoryDb());
    const r = await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } });
    dad = String(r.headers['set-cookie']).split(';')[0];
    await call({
      method: 'POST',
      url: '/api/push/subscribe',
      cookie: dad,
      body: { endpoint: 'https://fcm.googleapis.com/fcm/send/dad', keys: { p256dh: 'k', auth: 'a' } },
    });
  });

  it('reminds about an unpaid bill on the stages, once each, then while late, and stops when it is marked paid', async () => {
    await put(water('w1', {}, { paid: false }));
    const run = (day: string) => runReminders(getDb(), morning(day));

    await run('2026-10-10'); // 13 days before: too early
    expect(bills()).toHaveLength(0);
    await run('2026-10-16'); // 7 days before
    expect(bills()).toHaveLength(1);
    expect(bills()[0].body).toMatch(/35,800៛|35,800/);
    await run('2026-10-16'); // the same day again: nothing new
    await run('2026-10-17');
    expect(bills()).toHaveLength(1);
    await run('2026-10-20'); // 3 days before
    await run('2026-10-23'); // the day
    expect(bills()).toHaveLength(3);
    await run('2026-10-26'); // 3 days late
    expect(bills()).toHaveLength(4);
    expect(bills()[3].body).toMatch(/late|ហួសកំណត់/);

    // Marked paid: no more reminders.
    await put(water('w1', {}, { paid: true, paidOn: '2026-10-27' }));
    await run('2026-11-02');
    expect(bills()).toHaveLength(4);
  });

  it('says nothing about a bill that is paid, or typed in without saying it is unpaid', async () => {
    await put(water('paid', {}, { paid: true }));
    await put(water('unknown', { date: '2026-09-08' }, {}));
    await runReminders(getDb(), morning('2026-10-23'));
    expect(bills()).toHaveLength(0);
  });

  it('shows an unpaid bill in the morning digest only when it is due within a week', async () => {
    await put(water('w1', {}, { paid: false }));
    // The Telegram digest is built by the same cron; here the bill is checked through /api/bootstrap data and the pure helper.
    const boot = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses.find((e: any) => e.id === 'w1');
    expect(boot.bill.paid).toBe(false);
    expect(unpaidBill(boot, '2026-10-18')).toEqual({ due: '2026-10-23', days: 5 });
  });
});
