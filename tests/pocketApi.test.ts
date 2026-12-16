import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { creditAllowances } from '../api/_lib/pocket';
import { runReminders } from '../api/_lib/reminders';
import { phnomPenhDate, toISODate } from '../shared/dates';
import { call, connectChat, initDataFor, installFakeTelegram, last, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const VICHEA_CHAT = 222;
const MIA_CHAT = 333;
const SATURDAY = '2026-10-24';
// Entries made by a parent are dated today, whatever day the tests run on.
const TODAY = toISODate(phnomPenhDate());

interface Child {
  username: string;
  name: string;
  plan: { amount: number; weekday: number } | null;
  balances: { USD?: number; KHR?: number };
  requests: { id: string; title: string; status: string }[];
  entries: { id: string; kind: string; amount: number }[];
}

describe('pocket money', () => {
  let uninstall = () => {};
  let dad = '';
  let vichea = '';
  let mia = '';
  let vicheaName = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());

  /** A child account that has signed in through Telegram: its session cookie and its account name. */
  const addChild = async (name: string, chat: number) => {
    const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name, role: 'Child', language: 'en' } });
    await say(chat, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
    const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(chat) } });
    const username = (m.body.members as { username: string; name: string }[]).find((x) => x.name === name)?.username ?? '';
    return { cookie: String(r.headers['set-cookie']).split(';')[0], username };
  };

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD_CHAT);
    await setLanguage(dad, 'en');
    ({ cookie: vichea, username: vicheaName } = await addChild('Vichea', VICHEA_CHAT));
    ({ cookie: mia } = await addChild('Mia', MIA_CHAT));
    out.length = 0;
  });

  const view = async (cookie = dad) => (await call({ url: '/api/pocket', cookie })).body.children as Child[];
  const mine = async (cookie: string, username: string) => (await view(cookie)).find((c) => c.username === username) as Child;
  const plan = (owner: string, body: object = {}) =>
    call({
      method: 'PUT',
      url: `/api/pocket/plan/${owner}`,
      cookie: dad,
      body: { amount: 2, currency: 'USD', weekday: 6, active: true, startDate: '2026-10-01', ...body },
    });
  const entry = (owner: string, body: object = {}) =>
    call({ method: 'POST', url: '/api/pocket/entries', cookie: dad, body: { owner, kind: 'bonus', amount: 5, currency: 'USD', ...body } });
  const ask = (cookie: string, body: object) =>
    call({ method: 'POST', url: '/api/pocket/requests', cookie, body: { title: 'Ice cream', amount: 1, currency: 'USD', ...body } });
  const decide = (id: string, approve: boolean, cookie = dad, reply?: string) =>
    call({ method: 'POST', url: `/api/pocket/requests/${id}/decision`, cookie, body: { approve, reply } });
  /** The last message the bot edited (a button was answered): the edit call's body is kept as JSON in `text`. */
  const edited = (): { text: string; reply_markup?: unknown } => JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
  const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh

  describe('who sees what', () => {
    it('shows a parent every child, and each child only themselves', async () => {
      expect((await view()).map((c) => c.name)).toEqual(['Mia', 'Vichea']);
      expect((await view(vichea)).map((c) => c.name)).toEqual(['Vichea']);
      expect((await view(mia)).map((c) => c.name)).toEqual(['Mia']);
    });

    it('lets a child ask and look, and nothing else', async () => {
      await entry(vicheaName);
      expect((await plan(vicheaName, {})).status).toBe(200);
      for (const attempt of [
        call({ method: 'PUT', url: `/api/pocket/plan/${vicheaName}`, cookie: vichea, body: { amount: 99, currency: 'USD', weekday: 1, active: true } }),
        call({ method: 'POST', url: '/api/pocket/entries', cookie: vichea, body: { owner: vicheaName, kind: 'bonus', amount: 50, currency: 'USD' } }),
        call({ method: 'DELETE', url: '/api/pocket/entries/anything', cookie: vichea }),
        call({ url: '/api/records?c=pocketEntry', cookie: vichea }),
      ])
        expect((await attempt).status).toBe(403);
      const r = await ask(vichea, {});
      expect(r.status).toBe(200);
      const [request] = (await mine(vichea, vicheaName)).requests;
      expect((await decide(request.id, true, vichea)).status).toBe(403);
      expect((await mine(vichea, vicheaName)).balances.USD).toBe(500);
    });

    it('is closed to a guest', async () => {
      const g = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Gran', role: 'Guest', language: 'en' } });
      await say(444, `/start ${new URL(g.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(444) } });
      expect((await call({ url: '/api/pocket', cookie: String(r.headers['set-cookie']).split(';')[0] })).status).toBe(403);
    });
  });

  describe('the allowance', () => {
    it('is set by a parent for a child account only', async () => {
      expect((await plan(vicheaName)).status).toBe(200);
      expect((await mine(dad, vicheaName)).plan).toMatchObject({ amount: 2, weekday: 6 });
      expect((await plan('Kosal')).status).toBe(400);
      expect((await plan('nobody')).status).toBe(400);
      expect((await plan(vicheaName, { weekday: 9 })).status).toBe(400);
      expect((await plan(vicheaName, { amount: 0.001 })).status).toBe(400);
    });

    it('is credited on its day, once however often the job runs, and the child is told', async () => {
      await plan(vicheaName);
      out.length = 0;
      await runReminders(getDb(), at(SATURDAY));
      await runReminders(getDb(), at(SATURDAY));
      const child = await mine(dad, vicheaName);
      expect(child.entries.filter((e) => e.kind === 'allowance').map((e) => e.amount)).toEqual([2, 2, 2, 2]);
      expect(child.balances.USD).toBe(800);
      const told = out.filter((o) => o.chatId === VICHEA_CHAT && /Your pocket money \$2\.00 has arrived/.test(o.text ?? ''));
      expect(told).toHaveLength(4);
    });

    it('is not credited before its day, while paused, or to someone who is not a child any more', async () => {
      await plan(vicheaName, { startDate: SATURDAY });
      expect(await creditAllowances(getDb(), '2026-10-23')).toEqual([]);
      await plan(vicheaName, { startDate: SATURDAY, active: false });
      expect(await creditAllowances(getDb(), SATURDAY)).toEqual([]);
      await plan(vicheaName, { startDate: SATURDAY, active: true });
      await getDb().query(`UPDATE users SET role = 'Guest' WHERE username = $1`, [vicheaName]);
      expect(await creditAllowances(getDb(), SATURDAY)).toEqual([]);
    });

    it('keeps its start date when the amount is changed later', async () => {
      await plan(vicheaName, { startDate: '2026-10-17' });
      await plan(vicheaName, { amount: 3, startDate: undefined });
      await creditAllowances(getDb(), SATURDAY);
      expect((await mine(dad, vicheaName)).entries.map((e) => e.amount)).toEqual([3, 3]);
    });
  });

  describe('adding and taking away', () => {
    it('adds a bonus and takes some away, never below zero', async () => {
      expect((await entry(vicheaName, { amount: 5 })).status).toBe(200);
      expect((await entry(vicheaName, { kind: 'deduct', amount: 2 })).status).toBe(200);
      expect((await mine(dad, vicheaName)).balances.USD).toBe(300);
      const tooMuch = await entry(vicheaName, { kind: 'deduct', amount: 3.01 });
      expect(tooMuch.status).toBe(400);
      expect(tooMuch.body.error).toContain('$3.00');
      expect((await entry(vicheaName, { amount: 0.001 })).status).toBe(400);
      expect((await entry('Kosal')).status).toBe(400);
    });

    it('takes back a bonus, but an allowance is reversed with a deduction', async () => {
      await entry(vicheaName);
      await plan(vicheaName, { startDate: SATURDAY });
      await creditAllowances(getDb(), SATURDAY);
      const [allowance, bonus] = [...(await mine(dad, vicheaName)).entries].sort((a) => (a.kind === 'allowance' ? -1 : 1));
      expect((await call({ method: 'DELETE', url: `/api/pocket/entries/${allowance.id}`, cookie: dad })).status).toBe(400);
      expect((await call({ method: 'DELETE', url: `/api/pocket/entries/${bonus.id}`, cookie: dad })).status).toBe(200);
      expect((await mine(dad, vicheaName)).balances.USD).toBe(200);
    });
  });

  describe('requests', () => {
    beforeEach(async () => {
      await entry(vicheaName, { amount: 3 });
      out.length = 0;
    });

    it('is asked by the child, tells the parents with the two buttons, and refuses more than is there', async () => {
      expect((await ask(vichea, { title: 'Ice cream', amount: 1.5 })).status).toBe(200);
      const [request] = (await mine(vichea, vicheaName)).requests;
      expect(request).toMatchObject({ title: 'Ice cream', status: 'pending' });
      const message = out.find((o) => o.chatId === DAD_CHAT && /asks to spend \$1\.50 on Ice cream/.test(o.text ?? ''));
      expect(message?.buttons?.flat().map((b) => b.callback_data)).toEqual([`p:a:${request.id}`, `p:d:${request.id}`]);
      expect(out.some((o) => o.chatId === VICHEA_CHAT)).toBe(false);

      const tooMuch = await ask(vichea, { amount: 3.01 });
      expect(tooMuch.status).toBe(400);
      expect(tooMuch.body.error).toContain('$3.00');
      expect((await ask(vichea, { amount: 0.001 })).status).toBe(400);
      expect((await ask(vichea, { title: '   ' })).status).toBe(400);
    });

    it('takes the money out when a parent approves, once, and tells the child', async () => {
      await ask(vichea, { amount: 1 });
      const [request] = (await mine(vichea, vicheaName)).requests;
      out.length = 0;
      expect((await decide(request.id, true, dad, 'Enjoy!')).status).toBe(200);
      const child = await mine(dad, vicheaName);
      expect(child.balances.USD).toBe(200);
      expect(child.requests[0].status).toBe('approved');
      expect(child.entries.find((e) => e.kind === 'spend')).toMatchObject({ amount: 1 });
      expect(out.some((o) => o.chatId === VICHEA_CHAT && o.text?.includes('Yes! Ice cream ($1.00) was approved. "Enjoy!"'))).toBe(true);
      expect((await decide(request.id, true)).status).toBe(409);
      expect((await decide(request.id, false)).status).toBe(409);
      expect((await mine(dad, vicheaName)).balances.USD).toBe(200);
    });

    it('keeps the money when a parent declines', async () => {
      await ask(vichea, { amount: 1 });
      const [request] = (await mine(vichea, vicheaName)).requests;
      out.length = 0;
      expect((await decide(request.id, false)).status).toBe(200);
      expect((await mine(dad, vicheaName)).balances.USD).toBe(300);
      expect(out.some((o) => o.chatId === VICHEA_CHAT && o.text?.includes('Ice cream ($1.00) was not approved this time.'))).toBe(true);
    });

    it('cannot be approved once the money is gone', async () => {
      await ask(vichea, { amount: 2 });
      await ask(vichea, { title: 'Toy', amount: 2 });
      const requests = (await mine(vichea, vicheaName)).requests;
      expect((await decide(requests[0].id, true)).status).toBe(200);
      const second = await decide(requests[1].id, true);
      expect(second.status).toBe(400);
      expect((await mine(dad, vicheaName)).balances.USD).toBe(100);
      expect((await decide('nope', true)).status).toBe(404);
    });

    it('can be written down by a parent for a child', async () => {
      expect((await ask(dad, { owner: vicheaName, amount: 1 })).status).toBe(200);
      expect((await ask(dad, {})).status).toBe(400);
      expect((await mine(dad, vicheaName)).requests).toHaveLength(1);
    });
  });

  describe('in Telegram', () => {
    beforeEach(async () => {
      await plan(vicheaName, { startDate: SATURDAY });
      await creditAllowances(getDb(), SATURDAY);
      await entry(vicheaName, { amount: 1.5 });
      out.length = 0;
    });

    it('shows a child their pocket, their allowance and what they asked for', async () => {
      await say(VICHEA_CHAT, '/pocket');
      expect(last()?.text).toBe(
        [
          '💰 Pocket money',
          '',
          'In your pocket: $3.50',
          '📅 $2.00 every Saturday',
          '',
          'Latest:',
          `• ${TODAY} +$1.50 bonus`,
          `• ${SATURDAY} +$2.00 allowance`,
          '',
          'To ask for something: /ask 2 ice cream',
        ].join('\n'),
      );
    });

    it('lets a child ask with /ask, in dollars by default and in riel when they say so', async () => {
      await say(VICHEA_CHAT, '/ask 1.50 ice cream');
      expect(last()?.text).toBe('🙋 Asked: ice cream $1.50. I will tell you when a parent answers.');
      expect(out.some((o) => o.chatId === DAD_CHAT && /asks to spend \$1\.50 on ice cream/.test(o.text ?? ''))).toBe(true);
      await say(VICHEA_CHAT, '/ask 4000 riel candy');
      expect(last()?.text).toContain('more than is in your pocket');
      await say(VICHEA_CHAT, '/ask ice cream');
      expect(last()?.text).toContain('/ask 2 ice cream');
      await say(VICHEA_CHAT, '/ask 99 a bike');
      expect(last()?.text).toBe('That is more than is in your pocket ($3.50).');
      await say(VICHEA_CHAT, '/ask 0.001 gum');
      expect(last()?.text).toContain('/ask 2 ice cream');
    });

    it('shows the parents every child and each waiting request with its buttons, and lets them answer there once', async () => {
      await ask(vichea, { amount: 1 });
      out.length = 0;
      await say(DAD_CHAT, '/pocket');
      const lines = out.filter((o) => o.chatId === DAD_CHAT).map((o) => o.text);
      expect(lines[0]).toBe('💰 Pocket money\n\n👤 Mia: $0.00\n👤 Vichea: $3.50 · $2.00 every Saturday');
      expect(lines[1]).toBe('1 waiting for you:');
      const request = out.find((o) => o.buttons)?.buttons?.flat()[0].callback_data ?? '';
      expect(request).toMatch(/^p:a:/);
      await tap(request, DAD_CHAT, 99);
      expect(edited().text).toBe('✅ Approved: Ice cream $1.00');
      expect((await mine(dad, vicheaName)).balances.USD).toBe(250);
      await tap(request, DAD_CHAT, 99);
      expect(edited().text).toContain('Already answered.');
      expect((await mine(dad, vicheaName)).balances.USD).toBe(250);
    });

    it('answers a decline in Telegram without taking any money', async () => {
      await ask(vichea, { amount: 1 });
      const [r] = (await mine(vichea, vicheaName)).requests;
      await tap(`p:d:${r.id}`, DAD_CHAT, 98);
      expect(edited().text).toBe('✖ Declined: Ice cream $1.00');
      expect((await mine(dad, vicheaName)).balances.USD).toBe(350);
    });

    it('keeps a child out of the parents’ side, and parents out of /ask', async () => {
      await ask(vichea, { amount: 1 });
      const [r] = (await mine(vichea, vicheaName)).requests;
      out.length = 0;
      await tap(`p:a:${r.id}`, VICHEA_CHAT, 55);
      expect((await mine(dad, vicheaName)).requests[0].status).toBe('pending');
      expect(out.some((o) => /Approved/.test(o.text ?? ''))).toBe(false);
      await say(DAD_CHAT, '/ask 1 sweets');
      expect(last()?.text).toBe('Requests are made by the child. Use /pocket to see and answer them.');
      await say(MIA_CHAT, '/pocket');
      expect(last()?.text).toContain('No weekly allowance yet');
    });

    it('speaks Khmer to a Khmer child', async () => {
      await getDb().query(`INSERT INTO app_settings (user_id, language) VALUES ($1, 'km') ON CONFLICT (user_id) DO UPDATE SET language = 'km'`, [vicheaName]);
      await say(VICHEA_CHAT, '/pocket');
      expect(last()?.text).toContain('💰 ប្រាក់ហោប៉ៅ');
      expect(last()?.text).toContain('$2.00 រៀងរាល់ថ្ងៃ សៅរ៍');
    });
  });
});
