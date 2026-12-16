import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { defaultBoardState, upgradeBoardLibrary } from '../shared/boardData';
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

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};

const login = async (username: string, password: string) => {
  const r = await call({ method: 'POST', url: '/api/auth/login', body: { username, password } });
  return String(r.headers['set-cookie']).split(';')[0];
};

// 08:00 in Phnom Penh on the given day
const morning = (day: string) => new Date(`${day}T01:00:00Z`);
const PAY = (extra: object = {}) => ({ paidOn: '2026-12-20', amount: 152.75, alsoExpense: false, ...extra });
const ID = 'education-saver';
// A made-up policy for the family's child: 152.75 every six months from 27 June 2025, 5,000 at 15; the first three premiums are paid.
const SAMPLE = {
  id: ID,
  title: 'Education Saver',
  provider: 'Sample Life',
  childId: 'c3',
  premium: 152.75,
  intervalMonths: 6,
  firstDueDate: '2025-06-27',
  payoutAmount: 5000,
  payoutAge: 15,
  remind: true,
};

describe('Family Board: insurance policies', () => {
  let dad = '';
  let mom = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
  });

  beforeEach(async () => {
    sent.length = 0;
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'battery-staple-2');
    await call({ method: 'PUT', url: `/api/policies/${ID}`, cookie: dad, body: SAMPLE });
    for (const [dueDate, paidOn] of [
      ['2025-06-27', null],
      ['2025-12-27', null],
      ['2026-06-27', '2026-06-27'],
    ])
      await call({ method: 'PUT', url: `/api/policies/${ID}/payments/${dueDate}`, cookie: dad, body: { paidOn, amount: 152.75, alsoExpense: false } });
    sent.length = 0;
  });

  const subscribe = (cookie: string, who: string) =>
    call({
      method: 'POST',
      url: '/api/push/subscribe',
      cookie,
      body: { endpoint: `https://fcm.googleapis.com/fcm/send/${who}`, keys: { p256dh: 'k', auth: 'a' } },
    });
  // Reminders about the plan only (other things, such as vaccines, are pushed too).
  const plan = () => sent.filter((s) => s.url === '/board?tab=plan');
  const policies = async () => (await call({ url: '/api/policies', cookie: dad })).body.policies as any[];

  it('needs a sign-in', async () => {
    expect((await call({ url: '/api/policies' })).status).toBe(401);
    expect((await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, body: PAY() })).status).toBe(401);
  });

  it('keeps the policy and the premiums paid on it', async () => {
    const [p] = await policies();
    expect(p).toMatchObject({
      id: ID,
      title: 'Education Saver',
      provider: 'Sample Life',
      childId: 'c3',
      premium: 152.75,
      intervalMonths: 6,
      firstDueDate: '2025-06-27',
      payoutAmount: 5000,
      payoutAge: 15,
      remind: true,
    });
    expect(p.payments.map((x: any) => [x.dueDate, x.paidOn, x.amount])).toEqual([
      ['2025-06-27', null, 152.75],
      ['2025-12-27', null, 152.75],
      ['2026-06-27', '2026-06-27', 152.75],
    ]);
  });

  it('deletes a policy for good', async () => {
    expect((await call({ method: 'DELETE', url: `/api/policies/${ID}`, cookie: dad })).body.policies).toEqual([]);
    expect(await policies()).toEqual([]);
  });

  it('records the December payment, tells the other parent, and adds the Finance expense once', async () => {
    await subscribe(mom, 'mom');
    await subscribe(dad, 'dad');
    sent.length = 0;
    const r = await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: dad, body: PAY({ alsoExpense: true }) });
    expect(r.status).toBe(200);
    expect(r.body.policies[0].payments.at(-1)).toMatchObject({
      dueDate: '2026-12-27',
      paidOn: '2026-12-20',
      amount: 152.75,
      paidBy: 'Dad',
      expenseId: `pol-${ID}-2026-12-27`,
    });
    expect(plan().map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/mom']);

    // Tapping again (a retry, or the other parent) changes nothing.
    await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: mom, body: PAY({ alsoExpense: true }) });
    expect(plan()).toHaveLength(1);
    const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses.filter((e: any) => e.title === 'Education Saver');
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ amount: 152.75, category: 'Bills', date: '2026-12-20', currency: 'USD', isSubscription: false });
  });

  it('records a payment without touching Finance when asked not to', async () => {
    await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: dad, body: PAY() });
    const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
    expect(expenses.filter((e: any) => e.title === 'Education Saver')).toHaveLength(0);
  });

  it('only accepts real premium dates', async () => {
    const off = await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-28`, cookie: dad, body: PAY() });
    expect(off.status).toBe(400);
    expect(off.body.code).toBe('not_a_due_date');
    expect((await call({ method: 'PUT', url: '/api/policies/nope/payments/2026-12-27', cookie: dad, body: PAY() })).status).toBe(404);
    expect((await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: dad, body: PAY({ paidOn: '2026-02-30' }) })).status).toBe(400);
  });

  it('takes a payment back together with its expense', async () => {
    await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: dad, body: PAY({ alsoExpense: true }) });
    const r = await call({ method: 'DELETE', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: dad });
    expect(r.body.policies[0].payments).toHaveLength(3);
    const expenses = (await call({ url: '/api/bootstrap', cookie: dad })).body.data.expenses;
    expect(expenses.filter((e: any) => e.title === 'Education Saver')).toHaveLength(0);
  });

  it('saves edits and checks them', async () => {
    const [p] = await policies();
    const { payments: _payments, ...fields } = p;
    const ok = await call({ method: 'PUT', url: `/api/policies/${ID}`, cookie: mom, body: { ...fields, policyNumber: 'POL-123', lastDueDate: '2038-12-27' } });
    expect(ok.status).toBe(200);
    expect(ok.body.policies[0]).toMatchObject({ policyNumber: 'POL-123', lastDueDate: '2038-12-27' });
    expect(ok.body.policies[0].payments).toHaveLength(3);

    const put = (body: object, id = ID) => call({ method: 'PUT', url: `/api/policies/${id}`, cookie: dad, body });
    expect((await put({ ...fields, premium: -1 })).status).toBe(400);
    expect((await put({ ...fields, intervalMonths: 5 })).status).toBe(400);
    expect((await put({ ...fields, firstDueDate: '2026-13-01' })).status).toBe(400);
    expect((await put({ ...fields, lastDueDate: '2025-01-01' })).status).toBe(400);
    expect((await put({ ...fields, childId: 'c1' })).body.code).toBe('unknown_child'); // a parent, not a child
    expect((await put(fields, 'other')).status).toBe(400); // id must match the URL
  });

  it('adds a second policy', async () => {
    const body = { id: 'life', title: 'Life cover', premium: 40, intervalMonths: 1, firstDueDate: '2026-11-05', remind: true };
    const r = await call({ method: 'PUT', url: '/api/policies/life', cookie: dad, body });
    expect(r.body.policies.map((p: any) => p.id)).toEqual([ID, 'life']);
  });

  describe('reminders', () => {
    const run = (day: string) => runReminders(getDb(), morning(day));
    const keys = (r: { keys: string[] }) => r.keys.filter((k) => k.startsWith('policy:'));

    it('stay quiet until 30 days before, then once per stage', async () => {
      await subscribe(mom, 'mom');
      expect(keys(await run('2026-10-09'))).toEqual([]);
      expect(keys(await run('2026-11-26'))).toEqual([]); // 31 days
      expect(keys(await run('2026-11-27'))).toEqual([`policy:${ID}:2026-12-27:before-30`]);
      expect(keys(await run('2026-11-28'))).toEqual([]); // same stage
      expect(keys(await run('2026-12-13'))).toEqual([`policy:${ID}:2026-12-27:before-14`]);
      expect(keys(await run('2026-12-24'))).toEqual([`policy:${ID}:2026-12-27:before-3`]);
      expect(keys(await run('2026-12-26'))).toEqual([`policy:${ID}:2026-12-27:before-1`]);
      expect(keys(await run('2026-12-27'))).toEqual([`policy:${ID}:2026-12-27:before-0`]);
    });

    it('say what is due, in the reader’s language', async () => {
      await subscribe(mom, 'mom');
      sent.length = 0;
      await run('2026-12-24');
      expect(plan()).toHaveLength(1);
      expect(plan()[0].title).toBe('ផ្ទាំងគ្រួសារ');
      expect(plan()[0].body).toContain('Education Saver');
      expect(plan()[0].body).toContain('$152.75');
      expect(plan()[0].body).toContain('ក្នុង 3 ថ្ងៃ');
    });

    it('stop as soon as the payment is recorded', async () => {
      await subscribe(mom, 'mom');
      await run('2026-12-20');
      await call({ method: 'PUT', url: `/api/policies/${ID}/payments/2026-12-27`, cookie: dad, body: PAY() });
      sent.length = 0;
      expect(keys(await run('2026-12-26'))).toEqual([]);
      expect(keys(await run('2026-12-27'))).toEqual([]);
      expect(keys(await run('2027-01-05'))).toEqual([]);
      expect(plan()).toHaveLength(0);
    });

    it('go on while the premium is overdue, then weekly', async () => {
      await subscribe(mom, 'mom');
      expect(keys(await run('2026-12-28'))).toEqual([`policy:${ID}:2026-12-27:late-1`]);
      expect(keys(await run('2026-12-29'))).toEqual([]);
      expect(keys(await run('2026-12-30'))).toEqual([`policy:${ID}:2026-12-27:late-3`]);
      expect(keys(await run('2027-01-03'))).toEqual([`policy:${ID}:2026-12-27:late-7`]);
      expect(keys(await run('2027-02-01'))).toEqual([`policy:${ID}:2026-12-27:late-w5`]);
      sent.length = 0;
      await run('2027-02-08');
      expect(plan()[0].body).toContain('ហួសកំណត់');
      expect(plan()[0].body).toContain('$152.75');
    });

    it('can be turned off for one policy', async () => {
      const [p] = await policies();
      const { payments: _payments, ...fields } = p;
      await call({ method: 'PUT', url: `/api/policies/${ID}`, cookie: dad, body: { ...fields, remind: false } });
      expect(keys(await run('2026-12-26'))).toEqual([]);
    });

    it('remind about the payout when the child is nearly 15', async () => {
      await subscribe(mom, 'mom');
      // Keep the premium out of the way: everything paid up to the last date.
      const [p] = await policies();
      const { payments: _payments, ...fields } = p;
      await call({ method: 'PUT', url: `/api/policies/${ID}`, cookie: dad, body: { ...fields, lastDueDate: '2026-06-27' } });
      expect(keys(await run('2038-02-13'))).toEqual([`policy:${ID}:2038-05-14:payout-90`]); // 90 days to 14 May 2038
      expect(keys(await run('2038-05-14'))).toEqual([`policy:${ID}:2038-05-14:payout-0`]);
      expect(keys(await run('2038-05-15'))).toEqual([]);
    });
  });
});

describe('the board is brought up to date', () => {
  let dad = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
  });

  beforeEach(async () => {
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
  });

  it('adds the early-years jobs and rewards to a board saved before them, keeping deletions', async () => {
    // A board as it was saved before the early years existed: no library number, no early jobs, one starter job deleted.
    const old = defaultBoardState();
    const first = old.jobs.find((j) => j.id === 'jr_role_1')?.id;
    const state = {
      ...old,
      library: undefined,
      jobs: old.jobs.filter((j) => j.phase !== 'early' && j.id !== first),
      rewards: old.rewards.filter((r) => !r.id.startsWith('er_')).map((r) => ({ ...r, phases: undefined })),
    };
    await getDb().query(`INSERT INTO family_board (id, state) VALUES ('family', $1::jsonb)`, [JSON.stringify(state)]);

    const r = await call({ url: '/api/board', cookie: dad });
    const board = r.body.state;
    expect(board.library).toBe(2);
    expect(board.jobs.filter((j: any) => j.phase === 'early').length).toBeGreaterThanOrEqual(10);
    expect(board.jobs.some((j: any) => j.id === first)).toBe(false);
    expect(board.rewards.filter((x: any) => x.phases?.includes('early')).length).toBeGreaterThanOrEqual(3);
    expect(board.rewards.find((x: any) => x.id === 'rew_1').phases).toEqual(['junior', 'senior', 'teen']);

    // And only once: the same board is returned next time.
    const again = await call({ url: '/api/board', cookie: dad });
    expect(again.body.updatedAt).toBe(r.body.updatedAt);
  });

  it('leaves an up-to-date board untouched', () => {
    const fresh = defaultBoardState();
    expect(upgradeBoardLibrary(fresh)).toBe(fresh);
  });
});
