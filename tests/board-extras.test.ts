import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { addMonths, toISODate } from '../shared/dates';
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
const login = async (username: string, password: string) =>
  String((await call({ method: 'POST', url: '/api/auth/login', body: { username, password } })).headers['set-cookie']).split(';')[0];
const morning = (day: string) => new Date(`${day}T01:00:00Z`);

const ID = 'education-saver';
// The server refuses a deposit dated in the future, so deposits are dated today whatever the clock says.
const TODAY = toISODate(new Date());
const THIS_MONTH = TODAY.slice(0, 7);
// A one-pixel PNG and a tiny "PDF", as data URLs.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4 test').toString('base64')}`;

describe('Family Board extras', () => {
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
    // A made-up education plan for the child, paid up to June 2026.
    const body = {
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
    await call({ method: 'PUT', url: `/api/policies/${ID}`, cookie: dad, body });
    for (const due of ['2025-06-27', '2025-12-27', '2026-06-27'])
      await call({ method: 'PUT', url: `/api/policies/${ID}/payments/${due}`, cookie: dad, body: { paidOn: null, amount: 152.75, alsoExpense: false } });
  });

  const subscribe = (cookie: string, who: string) =>
    call({
      method: 'POST',
      url: '/api/push/subscribe',
      cookie,
      body: { endpoint: `https://fcm.googleapis.com/fcm/send/${who}`, keys: { p256dh: 'k', auth: 'a' } },
    });
  const policy = async () => {
    const [p] = (await call({ url: '/api/policies', cookie: dad })).body.policies;
    const { payments: _payments, attachments: _attachments, ...fields } = p;
    return fields;
  };
  const savePolicy = (over: object) => policy().then((p) => call({ method: 'PUT', url: `/api/policies/${ID}`, cookie: dad, body: { ...p, ...over } }));
  const run = (day: string) => runReminders(getDb(), morning(day));
  const planPushes = () => sent.filter((s) => s.url === '/board?tab=plan');

  describe('marking a policy done', () => {
    it('stops its reminders and brings them back when it is reopened', async () => {
      await subscribe(mom, 'mom');
      const done = await savePolicy({ completedOn: '2026-12-01' });
      expect(done.body.policies[0].completedOn).toBe('2026-12-01');
      expect((await run('2026-12-26')).keys.filter((k) => k.startsWith('policy:'))).toEqual([]);
      expect(planPushes()).toHaveLength(0);

      await savePolicy({ completedOn: null });
      expect((await run('2026-12-26')).keys.filter((k) => k.startsWith('policy:'))).toEqual([`policy:${ID}:2026-12-27:before-1`]);
    });

    it('rejects a done date that is not real', async () => {
      expect((await savePolicy({ completedOn: '2026-02-30' })).status).toBe(400);
    });
  });

  describe('the pay-day safety net', () => {
    it('tells the payer first, and everyone once it has been late for three days', async () => {
      await subscribe(dad, 'dad');
      await subscribe(mom, 'mom');
      await savePolicy({ payerUsername: 'Kosal' });
      sent.length = 0;

      await run('2026-12-24'); // before: only the payer
      expect(planPushes().map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/dad']);
      sent.length = 0;
      await run('2026-12-28'); // one day late: still only the payer
      expect(planPushes().map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/dad']);
      sent.length = 0;
      await run('2026-12-30'); // three days late: everyone
      expect(
        planPushes()
          .map((s) => s.endpoint)
          .sort(),
      ).toEqual(['https://fcm.googleapis.com/fcm/send/dad', 'https://fcm.googleapis.com/fcm/send/mom']);
    });

    it('waits as long as the family says, and tells everyone from the start when nobody is the payer', async () => {
      await subscribe(dad, 'dad');
      await subscribe(mom, 'mom');
      await savePolicy({ payerUsername: 'Kosal', backupAfterDays: 7 });
      sent.length = 0;
      await run('2026-12-30'); // 3 days late: not yet
      expect(planPushes().map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/dad']);
      sent.length = 0;
      await run('2027-01-03'); // 7 days late
      expect(planPushes()).toHaveLength(2);

      sent.length = 0;
      await savePolicy({ payerUsername: null, completedOn: null });
      await run('2027-01-10');
      expect(planPushes().length).toBe(2); // no payer: everyone, as before
    });

    it('only accepts a payer who has an account', async () => {
      expect((await savePolicy({ payerUsername: 'nobody' })).body.code).toBe('unknown_user');
    });
  });

  describe('files kept with a policy', () => {
    it('keeps a PDF and a photo, serves them back, and lets them go', async () => {
      const a = await call({ method: 'POST', url: `/api/policies/${ID}/attachments`, cookie: dad, body: { name: 'Schedule.pdf', dataUrl: PDF } });
      expect(a.status).toBe(200);
      const b = await call({ method: 'POST', url: `/api/policies/${ID}/attachments`, cookie: mom, body: { name: 'Card.png', dataUrl: PNG } });
      const files = b.body.policies[0].attachments;
      expect(files.map((f: any) => [f.name, f.mime])).toEqual([
        ['Schedule.pdf', 'application/pdf'],
        ['Card.png', 'image/png'],
      ]);
      expect(files[0].size).toBe('%PDF-1.4 test'.length);

      const file = await call({ url: `/api/attachment/${files[0].id}`, cookie: mom });
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('application/pdf');
      expect(Buffer.from(file.body).toString()).toBe('%PDF-1.4 test');
      expect((await call({ url: `/api/attachment/${files[0].id}` })).status).toBe(401);

      const gone = await call({ method: 'DELETE', url: `/api/policies/${ID}/attachments/${files[0].id}`, cookie: dad });
      expect(gone.body.policies[0].attachments.map((f: any) => f.name)).toEqual(['Card.png']);
      expect((await call({ url: `/api/attachment/${files[0].id}`, cookie: dad })).status).toBe(404);
    });

    it('turns away other kinds of file, and unknown policies', async () => {
      const exe = `data:application/x-msdownload;base64,${Buffer.from('MZ').toString('base64')}`;
      expect((await call({ method: 'POST', url: `/api/policies/${ID}/attachments`, cookie: dad, body: { name: 'x.exe', dataUrl: exe } })).status).toBe(400);
      expect((await call({ method: 'POST', url: '/api/policies/nope/attachments', cookie: dad, body: { name: 'a.pdf', dataUrl: PDF } })).status).toBe(404);
    });

    it('stops at ten files', async () => {
      for (let i = 0; i < 10; i++)
        await call({ method: 'POST', url: `/api/policies/${ID}/attachments`, cookie: dad, body: { name: `f${i}.pdf`, dataUrl: PDF } });
      const over = await call({ method: 'POST', url: `/api/policies/${ID}/attachments`, cookie: dad, body: { name: 'f10.pdf', dataUrl: PDF } });
      expect(over.status).toBe(400);
      expect(over.body.code).toBe('too_many');
    });
  });

  describe('savings', () => {
    const goal = (over: object = {}) => ({
      id: 'g1',
      kind: 'pay_first',
      title: 'Pay myself first',
      income: 1000,
      percent: 20,
      paydayDay: 5,
      remind: true,
      ...over,
    });
    const put = (g: object, cookie = dad) => call({ method: 'PUT', url: `/api/savings/${(g as any).id}`, cookie, body: g });
    const deposit = (goalId: string, entryId: string, amount: number, date = TODAY, cookie = dad) =>
      call({ method: 'PUT', url: `/api/savings/${goalId}/entries/${entryId}`, cookie, body: { date, amount, note: null } });

    it('needs a sign-in', async () => {
      expect((await call({ url: '/api/savings' })).status).toBe(401);
    });

    it('starts empty, saves goals, and checks them', async () => {
      expect((await call({ url: '/api/savings', cookie: dad })).body).toEqual({ goals: [], monthlySpending: null });
      const ok = await put(goal());
      expect(ok.body.goals[0]).toMatchObject({ id: 'g1', kind: 'pay_first', income: 1000, percent: 20, paydayDay: 5, entries: [] });
      expect((await put(goal({ id: 'g2', income: null }))).status).toBe(400); // pay yourself first needs both
      expect((await put(goal({ id: 'g2', kind: 'bogus' }))).status).toBe(400);
      expect((await put(goal({ id: 'g2', dueDate: '2026-02-30' }))).status).toBe(400);
      expect((await put(goal({ id: 'g2', childId: 'c1' }))).body.code).toBe('unknown_child');
      expect((await put(goal({ id: 'g2', kind: 'education', childId: 'c3', target: 5000, income: null, percent: null }))).status).toBe(200);
    });

    it('records money in and out, never lets a goal go below zero, and tells the other parent once', async () => {
      await subscribe(mom, 'mom');
      await put(goal());
      sent.length = 0;
      const first = await deposit('g1', 'e1', 200);
      expect(first.body.goals[0].entries).toEqual([{ id: 'e1', date: TODAY, amount: 200, by: 'Dad', note: null }]);
      expect(sent.filter((s) => s.url === '/board?tab=plan&view=savings').map((s) => s.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/mom']);
      await deposit('g1', 'e1', 200); // a retry
      expect(sent.filter((s) => s.url === '/board?tab=plan&view=savings')).toHaveLength(1);

      expect((await deposit('g1', 'e2', -500)).body.code).toBe('insufficient');
      expect((await deposit('g1', 'e2', -50)).status).toBe(200);
      // Editing a deposit down below what was already taken out is refused too.
      expect((await deposit('g1', 'e1', 10)).status).toBe(409);
      expect((await deposit('g1', 'e3', 0)).status).toBe(400);
      expect((await deposit('g1', 'e4', 5, '2026-02-30')).status).toBe(400);
      expect((await deposit('g1', 'e4', 5, '2099-01-01')).status).toBe(400);
      expect((await deposit('nope', 'e5', 5)).status).toBe(404);

      const gone = await call({ method: 'DELETE', url: '/api/savings/g1/entries/e2', cookie: dad });
      expect(gone.body.goals[0].entries.map((e: any) => e.id)).toEqual(['e1']);
      expect((await call({ method: 'DELETE', url: '/api/savings/g1', cookie: dad })).body.goals).toEqual([]);
    });

    it('works out what the family spends from Finance, so an emergency fund can aim at months of it', async () => {
      const first = (offset: number) => toISODate(addMonths(new Date(new Date().getFullYear(), new Date().getMonth(), 1), -offset));
      const spend = (id: string, date: string, amount: number, extra: object = {}) =>
        call({
          method: 'PUT',
          url: `/api/data/expenses/${id}`,
          cookie: dad,
          body: { id, title: id, amount, category: 'Food', date, isSubscription: false, ...extra },
        });
      await spend('a', first(1).replace(/-01$/, '-10'), 600);
      await spend('b', first(2).replace(/-01$/, '-10'), 1000);
      await spend('c', first(2).replace(/-01$/, '-11'), 200, { category: 'Transfer' }); // moving money is not spending
      await spend('d', first(3).replace(/-01$/, '-10'), 800);
      await spend('e', first(6).replace(/-01$/, '-10'), 9999); // too long ago
      await spend('f', first(1).replace(/-01$/, '-12'), 50, { category: 'Subscription', isSubscription: true }); // master row of a subscription
      const r = await call({ url: '/api/savings', cookie: dad });
      expect(r.body.monthlySpending).toBe(800); // (600 + 1000 + 800) / 3
    });

    it('reminds on payday, then three days later, and not once it is saved', async () => {
      await subscribe(mom, 'mom');
      await put(goal({ paydayDay: 1 }));
      const keys = async (day: string) => (await run(day)).keys.filter((k) => k.startsWith('savings:'));
      expect(await keys(`${THIS_MONTH}-01`)).toEqual([`savings:g1:${THIS_MONTH}:day`]);
      expect(await keys(`${THIS_MONTH}-02`)).toEqual([]);
      sent.length = 0;
      expect(await keys(`${THIS_MONTH}-04`)).toEqual([`savings:g1:${THIS_MONTH}:late3`]);
      expect(sent.some((s) => s.body.includes('$200'))).toBe(true); // 20% of 1000

      await deposit('g1', 'e1', 200);
      expect(await keys(`${THIS_MONTH}-08`)).toEqual([]);
    });

    it('stops reminding for a goal that is marked done, or has reminders off', async () => {
      await put(goal({ completedOn: '2026-09-01' }));
      await put(goal({ id: 'g2', remind: false }));
      expect((await run('2026-10-05')).keys.filter((k) => k.startsWith('savings:'))).toEqual([]);
    });
  });

  describe('the memory book', () => {
    const memory = (over: object = {}) => ({ id: 'm1', childId: 'c3', date: '2026-10-05', caption: 'First day at the park', kind: 'moment', ...over });
    const put = (m: object, cookie = dad) => call({ method: 'PUT', url: `/api/memories/${(m as any).id}`, cookie, body: m });

    it('needs a sign-in', async () => {
      expect((await call({ url: '/api/memories' })).status).toBe(401);
    });

    it('keeps a memory with its photo, serves the photo, and replaces it cleanly', async () => {
      const first = await put(memory({ photo: PNG }));
      const m = first.body.memories[0];
      expect(m).toMatchObject({ id: 'm1', childId: 'c3', caption: 'First day at the park', kind: 'moment', by: 'Dad' });
      expect(m.photoId).toMatch(/^att-/);
      const photo = await call({ url: `/api/attachment/${m.photoId}`, cookie: mom });
      expect(photo.status).toBe(200);
      expect(photo.headers['content-type']).toBe('image/png');

      // Editing the words keeps the photo; a new photo replaces it and the old file is gone.
      const same = await put(memory({ caption: 'At the park' }));
      expect(same.body.memories[0]).toMatchObject({ caption: 'At the park', photoId: m.photoId });
      const swapped = await put(memory({ photo: PNG }));
      expect(swapped.body.memories[0].photoId).not.toBe(m.photoId);
      expect((await call({ url: `/api/attachment/${m.photoId}`, cookie: dad })).status).toBe(404);
    });

    it('lists the newest first, and deleting takes the photo with it', async () => {
      await put(memory({ id: 'old', date: '2026-01-01' }));
      const r = await put(memory({ id: 'new', date: '2026-10-01', photo: PNG }));
      expect(r.body.memories.map((x: any) => x.id)).toEqual(['new', 'old']);
      const photoId = r.body.memories[0].photoId;
      const del = await call({ method: 'DELETE', url: '/api/memories/new', cookie: dad });
      expect(del.body.memories.map((x: any) => x.id)).toEqual(['old']);
      expect((await call({ url: `/api/attachment/${photoId}`, cookie: dad })).status).toBe(404);
    });

    it('checks what it is given', async () => {
      expect((await put(memory({ childId: 'c1' }))).body.code).toBe('unknown_child'); // a parent
      expect((await put(memory({ caption: '  ' }))).status).toBe(400); // nothing to remember
      expect((await put(memory({ date: '2026-02-30' }))).status).toBe(400);
      expect((await put(memory({ kind: 'nope' }))).status).toBe(400);
      expect((await put(memory({ photo: 'data:text/html;base64,PGI+' }))).status).toBe(400);
      expect((await put(memory({ caption: '', photo: PNG }))).status).toBe(200); // a photo alone is a memory
    });
  });

  describe('kid mode over the wire', () => {
    const act = (body: object, cookie = dad) => call({ method: 'POST', url: '/api/board/actions', cookie, body });

    it('lets a claim wait for the other parent, who approves it', async () => {
      const claim = await act({ type: 'claimJob', id: 'cl1', childId: 'c3', jobId: 'er_role_1' });
      expect(claim.body.state.claims[0]).toMatchObject({ id: 'cl1', status: 'pending' });
      expect(claim.body.state.children.c3).toBeUndefined();

      const ok = await act({ type: 'decideClaim', claimId: 'cl1', approve: true }, mom);
      expect(ok.body.state.children.c3).toMatchObject({ points: 1, jobs: 1 });
      expect(ok.body.state.claims[0]).toMatchObject({ status: 'approved', decidedBy: 'Mom' });
      expect((await act({ type: 'decideClaim', claimId: 'nope', approve: true })).body.code).toBe('unknown_claim');
    });
  });
});
