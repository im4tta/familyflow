import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setDb } from '../api/_lib/db';
import { withoutNul } from '../api/_lib/http';
import handler from '../api/index';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};

describe('a stray NUL character in text', () => {
  let cookie = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
    const r = await call({ method: 'POST', url: '/api/auth/login', body: { username: 'Kosal', password: 'correct-horse-1' } });
    cookie = String(r.headers['set-cookie']).split(';')[0];
  });

  it('is taken out of every text, keys and nested values included', () => {
    expect(withoutNul({ a: 'x\u0000y', 'k\u0000': ['\u0000z', { n: 'ok' }], num: 3, nothing: null })).toEqual({
      a: 'xy',
      k: ['z', { n: 'ok' }],
      num: 3,
      nothing: null,
    });
  });

  it('no longer turns a save into a server error (Postgres cannot store it)', async () => {
    const loan = {
      id: 'n1',
      kind: 'car',
      name: 'Car\u0000 loan',
      lender: 'Bank\u0000',
      currency: 'USD',
      principal: 1000,
      annualRate: null,
      termMonths: null,
      startDate: '2026-01-02',
      paymentAmount: null,
      schedule: null,
      fees: [],
      stage: null,
      remindDays: [3],
      closedOn: null,
      notes: 'a\u0000b',
    };
    const saved = await call({ method: 'PUT', url: '/api/loans/n1', cookie, body: loan });
    expect(saved.status).toBe(200);
    const stored = (saved.body as { loans: { id: string; name: string; lender: string; notes: string }[] }).loans.find((l) => l.id === 'n1');
    expect(stored).toMatchObject({ name: 'Car loan', lender: 'Bank', notes: 'ab' });
    const payment = { id: 'np1', loanId: 'n1', installmentNo: null, dueDate: null, paidOn: null, principal: 10, interest: 1, fees: 0, note: 'x\u0000' };
    expect((await call({ method: 'PUT', url: '/api/loans/n1/payments/np1', cookie, body: payment })).status).toBe(200);
    const expense = { id: 'ne1', title: 'Lunch\u0000', amount: 3, category: 'Food', date: '2026-01-02', isSubscription: false };
    expect((await call({ method: 'PUT', url: '/api/data/expenses/ne1', cookie, body: expense })).status).toBe(200);
  });
});
