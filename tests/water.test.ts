import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import handler from '../api/index';
import { billDates, billLines, fillLastStep, finishBill, nextBillFrom, payableOf, rielPerM3, roundingOf, roundUpTo, stepsGap, usedM3 } from '../shared/water';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

// The bill of 8 Oct 2026 (invoice PPWSA0000123456): meter 438 → 482, three steps, 10 % sewage, 2 months of meter upkeep.
const OCT = {
  tiers: [
    { m3: 13.3, rate: 400 },
    { m3: 15.2, rate: 720 },
    { m3: 15.5, rate: 960 },
  ],
  sewagePct: 10,
  meterMonths: 2,
  meterRate: 750,
};

describe('water bill maths (PPWSA)', () => {
  it('works out every line of the real bill', () => {
    const lines = billLines(OCT);
    expect(lines.steps.map((s) => s.amount)).toEqual([5320, 10944, 14880]);
    expect(lines.water).toBe(31144);
    expect(lines.sewage).toBe(3114.4);
    expect(lines.meter).toBe(1500);
    expect(lines.charges).toBe(35758.4);
  });

  it('rounds the total up to the next 100 riel, as the bill does', () => {
    expect(payableOf(OCT)).toBe(35800);
    expect(roundingOf(OCT, 35800)).toBe(41.6);
    expect(roundUpTo(35800)).toBe(35800);
    expect(roundUpTo(35800.01)).toBe(35900);
    expect(roundUpTo(0)).toBe(0);
  });

  it('adds what was carried over (or takes off what was paid in advance)', () => {
    expect(payableOf({ ...OCT, carried: 1200 })).toBe(37000);
    expect(payableOf({ ...OCT, carried: -800 })).toBe(35000);
    expect(roundingOf({ ...OCT, carried: 1200 }, 37000)).toBe(41.6);
  });

  it('counts cubic metres between two readings and never goes negative', () => {
    expect(usedM3(438, 482)).toBe(44);
    expect(usedM3(482, 438)).toBe(0);
    expect(usedM3(undefined, 12.5)).toBe(12.5);
  });

  it('gives the last step what the others leave, so only two steps have to be typed', () => {
    const typed = [
      { m3: 13.3, rate: 400 },
      { m3: 15.2, rate: 720 },
      { m3: 0, rate: 960 },
    ];
    expect(fillLastStep(typed, 44).map((t) => t.m3)).toEqual([13.3, 15.2, 15.5]);
    expect(stepsGap(fillLastStep(typed, 44), 44)).toBe(0);
    // Steps that already use more than the meter says: the last step is 0 and the gap shows the problem.
    expect(fillLastStep(typed, 20).map((t) => t.m3)).toEqual([13.3, 15.2, 0]);
    expect(stepsGap(fillLastStep(typed, 20), 20)).toBe(-8.5);
    // Nothing to share out until the usage is known, or before any earlier step is typed.
    expect(fillLastStep(typed, 0)).toBe(typed);
    const empty = typed.map((x) => ({ ...x, m3: 0 }));
    expect(fillLastStep(empty, 44)).toBe(empty);
  });

  it('starts the next bill from the last one: same rates and fees, the period carries on', () => {
    const first = nextBillFrom(undefined);
    expect(first.tiers.map((t) => t.rate)).toEqual([400, 720, 960]);
    expect(first.periodStart).toBeUndefined();
    const next = nextBillFrom({
      bill: {
        ...OCT,
        periodEnd: '2026-10-08',
        tiers: [
          { m3: 20, rate: 500 },
          { m3: 10, rate: 800 },
        ],
      },
    });
    expect(next.tiers).toEqual([
      { m3: 0, rate: 500 },
      { m3: 0, rate: 800 },
    ]);
    expect(next.periodStart).toBe('2026-10-08');
    expect(next.sewagePct).toBe(10);
    expect(next.meterRate).toBe(750);
  });

  it('fills the dates in from the bill date (due two weeks later) unless they were typed', () => {
    expect(billDates({}, '2026-10-08')).toEqual({ periodEnd: '2026-10-08', dueDate: '2026-10-23' });
    expect(billDates({ periodEnd: '2026-10-06', dueDate: '2026-10-30' }, '2026-10-08')).toEqual({ periodEnd: '2026-10-06', dueDate: '2026-10-30' });
  });

  it('keeps a bill only when something of it was filled in', () => {
    expect(finishBill(nextBillFrom(undefined), '2026-10-08')).toBeUndefined();
    expect(finishBill({ ...nextBillFrom(undefined), invoiceNo: '  PPWSA1 ' }, '2026-10-08')?.invoiceNo).toBe('PPWSA1');
    expect(finishBill(OCT, '2026-10-08')?.dueDate).toBe('2026-10-23');
  });

  it('says what a cubic metre really cost', () => {
    expect(rielPerM3(35800, 44)).toBe(814);
    expect(rielPerM3(35800, 0)).toBeNull();
  });
});

describe('water bill through the API', () => {
  let dad = '';
  const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
    const { res, out } = mkRes();
    await handler(mkReq(o), res);
    return out;
  };

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
  });

  beforeEach(async () => {
    setDb(await memoryDb());
    const r = await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } });
    dad = String(r.headers['set-cookie']).split(';')[0];
  });

  const water = (over: object = {}) => ({
    id: 'w1',
    title: 'PPWSA Water Bill',
    amount: 8.95,
    category: 'Water',
    date: '2026-10-08',
    isSubscription: false,
    currency: 'KHR',
    riel: 35800,
    previousReading: 438,
    currentReading: 482,
    bill: { ...OCT, invoiceNo: 'PPWSA0000123456', dueDate: '2026-10-23', periodStart: '2026-08-11', periodEnd: '2026-10-08' },
    ...over,
  });

  it('keeps the whole bill, line by line, and the riel paid', async () => {
    expect((await call({ method: 'PUT', url: '/api/data/expenses/w1', cookie: dad, body: water() })).status).toBe(200);
    const got = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses.find((e: any) => e.id === 'w1');
    expect(got.riel).toBe(35800);
    expect(got.bill.invoiceNo).toBe('PPWSA0000123456');
    expect(got.bill.tiers).toEqual(OCT.tiers);
    expect(got.bill.sewagePct).toBe(10);
    expect(got.bill.dueDate).toBe('2026-10-23');
  });

  it('keeps old water bills (readings and one rate) working', async () => {
    const old = water({ id: 'w0', bill: undefined, unitRate: 1600, riel: 70400, amount: 17.6 });
    expect((await call({ method: 'PUT', url: '/api/data/expenses/w0', cookie: dad, body: old })).status).toBe(200);
    const got = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses.find((e: any) => e.id === 'w0');
    expect(got.bill).toBeUndefined();
    expect(got.unitRate).toBe(1600);
  });

  it('only keeps a bill on water expenses, and rejects nonsense in it', async () => {
    await call({ method: 'PUT', url: '/api/data/expenses/o1', cookie: dad, body: water({ id: 'o1', category: 'Other' }) });
    const got = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses.find((e: any) => e.id === 'o1');
    expect(got.bill).toBeUndefined();
    const bad = await call({ method: 'PUT', url: '/api/data/expenses/w2', cookie: dad, body: water({ id: 'w2', bill: { tiers: [{ m3: -1, rate: 400 }] } }) });
    expect(bad.status).toBe(400);
  });
});
