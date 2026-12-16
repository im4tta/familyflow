import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../api/_lib/botCommon';
import { setDb } from '../api/_lib/db';
import { call, connectChat, initDataFor, installFakeTelegram, last, login, out, resetFakeTelegram, say, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const CHILD_CHAT = 333;

const cost = (patch: object = {}) => ({
  id: 'power',
  title: 'Electricity',
  date: '2026-10-20',
  amount: 90,
  currency: 'USD',
  paidBy: 'Dad',
  split: 'equal',
  parts: [{ name: 'Dad' }, { name: 'Mom' }, { name: 'Uncle' }],
  ...patch,
});

describe('shared costs: the records and /split', () => {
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
    await connectChat(dad, DAD_CHAT);
    await setLanguage(dad, 'en');
    out.length = 0;
  });

  const put = (collection: string, body: { id: string } & Record<string, unknown>, cookie = dad) =>
    call({ method: 'PUT', url: `/api/records/${collection}/${body.id}`, cookie, body });

  describe('saving', () => {
    it('keeps a shared cost and a payment back, and lists them', async () => {
      expect((await put('sharedCost', cost())).status).toBe(200);
      expect((await put('settlement', { id: 'p1', date: '2026-10-21', from: 'Mom', to: 'Dad', amount: 30, currency: 'USD' })).status).toBe(200);
      const list = await call({ url: '/api/records?c=sharedCost,settlement', cookie: dad });
      expect(list.body.sharedCost).toMatchObject([{ id: 'power', amount: 90, paidBy: 'Dad' }]);
      expect(list.body.settlement).toMatchObject([{ id: 'p1', from: 'Mom', amount: 30 }]);
    });

    it('refuses a cost that cannot be shared as written, with the reason', async () => {
      const bad = async (patch: object) => (await put('sharedCost', cost(patch))).status;
      expect(await bad({ parts: [] })).toBe(400);
      expect(await bad({ parts: [{ name: 'Dad' }, { name: ' dad ' }] })).toBe(400);
      expect(await bad({ amount: 10.005 })).toBe(400);
      expect(await bad({ amount: 0 })).toBe(400);
      expect(await bad({ currency: 'EUR' })).toBe(400);
      expect(
        await bad({
          split: 'amounts',
          parts: [
            { name: 'Dad', amount: 50 },
            { name: 'Mom', amount: 30 },
          ],
        }),
      ).toBe(400);
      expect(
        await bad({
          split: 'amounts',
          parts: [
            { name: 'Dad', amount: 50 },
            { name: 'Mom', amount: 40 },
          ],
        }),
      ).toBe(200);
      const wrong = await put('sharedCost', cost({ id: 'x', split: 'amounts', parts: [{ name: 'Dad', amount: 1 }] }));
      expect(JSON.stringify(wrong.body)).toContain('add up to the total');
    });

    it('refuses a payment from someone to themselves, or in odd amounts', async () => {
      const pay = (patch: object) => put('settlement', { id: 'p', date: '2026-10-21', from: 'Mom', to: 'Dad', amount: 30, currency: 'USD', ...patch });
      expect((await pay({ to: ' mom' })).status).toBe(400);
      expect((await pay({ amount: 0 })).status).toBe(400);
      expect((await pay({ amount: 12.345 })).status).toBe(400);
      expect((await pay({ currency: 'KHR', amount: 1000.5 })).status).toBe(400);
      expect((await pay({ currency: 'KHR', amount: 40_000 })).status).toBe(200);
    });

    it('can be deleted', async () => {
      await put('sharedCost', cost());
      expect((await call({ method: 'DELETE', url: '/api/records/sharedCost/power', cookie: dad })).status).toBe(200);
      expect((await call({ url: '/api/records?c=sharedCost', cookie: dad })).body.sharedCost).toEqual([]);
    });
  });

  describe('who can reach them', () => {
    it('is closed to a child account and to a guest', async () => {
      await put('sharedCost', cost());
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Kid', role: 'Child', language: 'en' } });
      await say(CHILD_CHAT, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(CHILD_CHAT) } });
      const kid = String(r.headers['set-cookie']).split(';')[0];
      expect((await call({ url: '/api/records?c=sharedCost,settlement', cookie: kid })).status).toBe(403);
      expect((await put('sharedCost', cost({ id: 'hack' }), kid)).status).toBe(403);
      expect((await call({ method: 'DELETE', url: '/api/records/sharedCost/power', cookie: kid })).status).toBe(403);
      // And in the bot a child gets "not for this account", not the family's balances.
      out.length = 0;
      await say(CHILD_CHAT, '/split');
      expect(last()?.text).toBe(COPY.en.restricted);
      expect(out.some((o) => /owes|owed|Shared costs/.test(o.text ?? ''))).toBe(false);
    });
  });

  describe('/split in Telegram', () => {
    it('says how to start when nothing is shared yet', async () => {
      await say(DAD_CHAT, '/split');
      expect(last()?.text).toBe('No shared costs yet. Add one in the app: Explore → Shared costs.');
    });

    it('shows who owes whom and the payments that settle it (also as /owe)', async () => {
      await put('sharedCost', cost());
      await say(DAD_CHAT, '/split');
      expect(last()?.text).toBe(
        [
          '💸 Shared costs: who owes whom',
          '',
          'USD',
          '• Mom owes $30.00',
          '• Uncle owes $30.00',
          '• Dad is owed $60.00',
          '',
          'To settle up:',
          '1. Mom pays Dad $30.00',
          '2. Uncle pays Dad $30.00',
        ].join('\n'),
      );
      await say(DAD_CHAT, '/owe');
      expect(last()?.text).toContain('Dad is owed $60.00');
    });

    it('keeps dollars and riel apart, and drops what has been paid back', async () => {
      await put('sharedCost', cost());
      await put('sharedCost', cost({ id: 'rice', title: 'Rice', amount: 40_000, currency: 'KHR', paidBy: 'Mom', parts: [{ name: 'Dad' }, { name: 'Mom' }] }));
      await put('settlement', { id: 'p1', date: '2026-10-21', from: 'Mom', to: 'Dad', amount: 30, currency: 'USD' });
      await say(DAD_CHAT, '/split');
      const text = last()?.text ?? '';
      expect(text).toContain('USD\n• Uncle owes $30.00\n• Dad is owed $30.00');
      expect(text).not.toContain('Mom owes $');
      expect(text).toContain('KHR\n• Dad owes 20,000៛\n• Mom is owed 20,000៛');
      expect(text).toContain('1. Dad pays Mom 20,000៛');
    });

    it('says everyone is square once all is paid back', async () => {
      await put('sharedCost', cost({ parts: [{ name: 'Dad' }, { name: 'Mom' }], amount: 60 }));
      await put('settlement', { id: 'p1', date: '2026-10-21', from: 'Mom', to: 'Dad', amount: 30, currency: 'USD' });
      await say(DAD_CHAT, '/split');
      expect(last()?.text).toBe('💸 Shared costs: who owes whom\n\nEveryone is square. Nobody owes anyone.');
    });

    it('answers in Khmer for a Khmer chat', async () => {
      await setLanguage(dad, 'km');
      await put('sharedCost', cost());
      await say(DAD_CHAT, '/split');
      expect(last()?.text).toContain('អ្នកណាជំពាក់អ្នកណា');
      expect(last()?.text).toContain('Mom ជំពាក់ $30.00');
      expect(last()?.text).toContain('Mom បង់ឱ្យ Dad $30.00');
    });
  });
});
