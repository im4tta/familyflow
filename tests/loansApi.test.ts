import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { buildSchedule, type Loan, paymentFor } from '../shared/loans';
import { call, connectChat, initDataFor, installFakeTelegram, login, resetFakeTelegram, say } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const CHILD_CHAT = 333;
const GUEST_CHAT = 444;

const car = (over: Partial<Loan> = {}): Loan => ({
  id: 'car',
  kind: 'car',
  name: 'Car loan',
  lender: 'ABA',
  currency: 'USD',
  principal: 12000,
  annualRate: 8,
  termMonths: 48,
  startDate: '2026-11-05',
  fees: [],
  remindDays: [3, 0],
  ...over,
});
const plan = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-11-05', currency: 'USD' });

describe('loans', () => {
  let dad = '';
  let uninstall = () => {};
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
    await connectChat(dad, 111);
  });

  const read = async () => (await call({ url: '/api/loans', cookie: dad })).body as { loans: Loan[]; payments: any[] };
  const putLoan = (l: Loan, cookie = dad) => call({ method: 'PUT', url: `/api/loans/${l.id}`, cookie, body: l });
  const putPayment = (loanId: string, p: { id: string } & Record<string, unknown>, cookie = dad) =>
    call({ method: 'PUT', url: `/api/loans/${loanId}/payments/${p.id}`, cookie, body: p });
  const installment = (n: number, over = {}) => ({ ...paymentFor(plan[n - 1], 'car'), ...over });

  it('starts with no loans', async () => {
    const { loans, payments } = await read();
    expect(loans).toEqual([]);
    expect(payments).toEqual([]);
  });

  it('saves a car loan, changes it and removes it with its payments', async () => {
    expect((await putLoan(car())).status).toBe(200);
    expect((await read()).loans.find((l) => l.id === 'car')).toMatchObject({
      name: 'Car loan',
      lender: 'ABA',
      principal: 12000,
      annualRate: 8,
      termMonths: 48,
      remindDays: [3, 0],
    });
    await putLoan(car({ name: 'Toyota', annualRate: 7.5 }));
    expect((await read()).loans.find((l) => l.id === 'car')).toMatchObject({ name: 'Toyota', annualRate: 7.5 });
    await putPayment('car', installment(1));
    const gone = await call({ method: 'DELETE', url: '/api/loans/car', cookie: dad });
    expect(gone.body.loans.map((l: Loan) => l.id)).toEqual([]);
    expect(await getDb().query(`SELECT 1 FROM loan_payments WHERE loan_id = 'car'`)).toHaveLength(0);
  });

  it('refuses a loan that makes no sense', async () => {
    expect((await putLoan(car({ principal: 0 }))).status).toBe(400);
    expect((await putLoan(car({ startDate: '2026-02-30' }))).status).toBe(400);
    expect((await call({ method: 'PUT', url: '/api/loans/other', cookie: dad, body: car() })).status).toBe(400);
  });

  it('records payments with the principal, interest and fees of each, and keeps one per instalment', async () => {
    await putLoan(car());
    expect((await putPayment('car', installment(1, { paidOn: '2026-11-05', fees: 5 }))).status).toBe(200);
    expect((await putPayment('car', installment(2))).status).toBe(200);
    const again = await putPayment('car', { ...installment(2), id: 'dup' });
    expect(again.status).toBe(409);
    const { payments } = await read();
    expect(payments).toMatchObject([
      { installmentNo: 1, principal: plan[0].principal, interest: plan[0].interest, fees: 5, paidOn: '2026-11-05' },
      { installmentNo: 2, paidOn: null },
    ]);
    // marking it again (same id) changes it rather than adding one
    await putPayment('car', installment(1, { paidOn: '2026-11-06' }));
    expect((await read()).payments).toHaveLength(2);
    const removed = await call({ method: 'DELETE', url: '/api/loans/car/payments/car-2', cookie: dad });
    expect(removed.body.payments).toHaveLength(1);
  });

  it('refuses a payment for an instalment that does not exist, or more principal than is owed', async () => {
    await putLoan(car());
    expect((await putPayment('car', installment(1, { id: 'x', installmentNo: 49 }))).status).toBe(400);
    expect((await putPayment('car', { id: 'big', loanId: 'car', installmentNo: null, principal: 12000.5, interest: 0, fees: 0 })).status).toBe(400);
    expect((await putPayment('car', { id: 'all', loanId: 'car', installmentNo: null, principal: 12000, interest: 0, fees: 0 })).status).toBe(200);
    expect((await putPayment('nothing', { id: 'x', loanId: 'nothing', principal: 1, interest: 0, fees: 0 })).status).toBe(404);
  });

  it('will not shorten a loan below the instalments already paid', async () => {
    await putLoan(car());
    await putPayment('car', installment(30));
    expect((await putLoan(car({ termMonths: 24 }))).status).toBe(400);
    expect((await putLoan(car({ termMonths: 36 }))).status).toBe(200);
  });

  it('is closed to a child account and to a guest', async () => {
    await putLoan(car());
    for (const [role, chat] of [
      ['Child', CHILD_CHAT],
      ['Guest', GUEST_CHAT],
    ] as const) {
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: role, role, language: 'en' } });
      await say(chat, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(chat) } });
      const account = String(r.headers['set-cookie']).split(';')[0];
      expect((await call({ url: '/api/loans', cookie: account })).status).toBe(403);
      expect((await putLoan(car(), account)).status).toBe(403);
      expect((await call({ method: 'DELETE', url: '/api/loans/car', cookie: account })).status).toBe(403);
      expect((await putPayment('car', { id: 'x', loanId: 'car', principal: 1, interest: 0, fees: 0 }, account)).status).toBe(403);
    }
    expect((await read()).loans.map((l) => l.id)).toContain('car');
  });

  describe('reminders', () => {
    const keys = async (day: string) => (await runReminders(getDb(), new Date(`${day}T03:00:00Z`))).keys.filter((k) => k.startsWith('loan:'));
    const inbox = () => getDb().query(`SELECT kind, params FROM notifications WHERE dedupe_key LIKE 'loan:%' ORDER BY id`);

    it('reminds before an instalment is due, on the day and while it is late, once each', async () => {
      await putLoan(car());
      expect(await keys('2026-10-30')).toEqual([]);
      expect(await keys('2026-11-02')).toEqual(['loan:car:1:d3']);
      expect(await keys('2026-11-02')).toEqual([]); // the same day again: nothing new
      expect(await keys('2026-11-03')).toEqual([]); // still the same stage
      expect(await keys('2026-11-05')).toEqual(['loan:car:1:d0']);
      expect(await keys('2026-11-06')).toEqual(['loan:car:1:late1']);
      const [first, , late] = await inbox();
      expect(first).toMatchObject({ kind: 'loanDue', params: { title: 'Car loan', amount: '$292.96', module: 'Loans' } });
      expect(late).toMatchObject({ kind: 'loanOverdue', params: { days: 1 } });
    });

    it('is quiet about an instalment that is paid, and moves on to the next', async () => {
      await putLoan(car());
      await putPayment('car', installment(1, { paidOn: '2026-11-04' }));
      expect(await keys('2026-11-05')).toEqual([]);
      expect(await keys('2026-12-03')).toEqual(['loan:car:2:d3']);
    });

    it('says nothing about a closed loan', async () => {
      await putLoan(car({ closedOn: '2026-10-01' }));
      expect(await keys('2026-11-02')).toEqual([]);
    });
  });
});
