import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../api/_lib/botCommon';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { openItems, type ShoppingItem } from '../shared/shopping';
import { call, connectChat, initDataFor, installFakeTelegram, last, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const KID_CHAT = 222;

const rice = { id: 'rice', name: 'Rice', everyDays: 30, lastBought: '2026-10-01', remind: true };

describe('shopping list and supplies', () => {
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
  const list = async () =>
    (await call({ url: '/api/records?c=shoppingItem,supply', cookie: dad })).body as {
      shoppingItem: Record<string, unknown>[];
      supply: Record<string, unknown>[];
    };
  const bought = (id: string, value = true) => call({ method: 'POST', url: `/api/shopping/${id}/bought`, cookie: dad, body: { bought: value } });
  const item = (patch: object = {}) => ({ id: 'milk', title: 'Milk', done: false, addedOn: '2026-10-20', ...patch });
  const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh
  const supplyAlerts = async () =>
    (await getDb().query(`SELECT params, dedupe_key FROM notifications WHERE kind = 'supplyLow' ORDER BY id`)) as {
      params: { title: string; days: number };
      dedupe_key: string;
    }[];

  describe('the records', () => {
    it('keeps items and supplies, and refuses what makes no sense', async () => {
      expect((await put('shoppingItem', item())).status).toBe(200);
      expect((await put('supply', rice)).status).toBe(200);
      expect((await list()).shoppingItem).toMatchObject([{ id: 'milk', title: 'Milk' }]);
      expect((await list()).supply).toMatchObject([{ id: 'rice', everyDays: 30 }]);
      expect((await put('shoppingItem', item({ id: 'x', title: '  ' }))).status).toBe(400);
      expect((await put('supply', { ...rice, id: 'y', everyDays: 0 })).status).toBe(400);
      expect((await put('supply', { ...rice, id: 'z', lastBought: '2026-02-30' })).status).toBe(400);
    });

    it('is closed to a child account', async () => {
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Kid', role: 'Child', language: 'en' } });
      await say(KID_CHAT, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(KID_CHAT) } });
      const kid = String(r.headers['set-cookie']).split(';')[0];
      await put('shoppingItem', item());
      expect((await call({ url: '/api/records?c=shoppingItem', cookie: kid })).status).toBe(403);
      expect((await put('shoppingItem', item({ id: 'hack' }), kid)).status).toBe(403);
      expect((await call({ method: 'POST', url: '/api/shopping/milk/bought', cookie: kid, body: { bought: true } })).status).toBe(403);
      await say(KID_CHAT, '/list');
      expect(last()?.text).toBe(COPY.en.restricted);
      await say(KID_CHAT, '/buy sweets');
      expect((await list()).shoppingItem).toHaveLength(1);
    });
  });

  describe('buying', () => {
    it('ticks an item bought, and puts it back, any number of times', async () => {
      await put('shoppingItem', item());
      expect((await bought('milk')).body.item).toMatchObject({ done: true, doneOn: expect.any(String), doneBy: 'Kosal' });
      expect((await bought('milk')).status).toBe(200);
      expect((await list()).shoppingItem[0]).toMatchObject({ done: true });
      expect((await bought('milk', false)).body.item).toMatchObject({ done: false, doneOn: null });
      expect((await bought('nope')).status).toBe(404);
    });

    it('starts the next round of the supply the item was bought for', async () => {
      await put('supply', rice);
      await put('shoppingItem', item({ id: 'supply-rice-2026-10-31', title: 'Rice', supplyId: 'rice' }));
      const res = await bought('supply-rice-2026-10-31');
      expect(res.body.supply).toMatchObject({ id: 'rice', lastBought: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
      expect((await list()).supply[0].lastBought).not.toBe('2026-10-01');
      // Putting it back on the list does not undo the purchase.
      await bought('supply-rice-2026-10-31', false);
      expect((await list()).supply[0].lastBought).not.toBe('2026-10-01');
    });
  });

  describe('the daily job', () => {
    it('puts a supply on the list a few days before it runs out, once, and tells the parents', async () => {
      await put('supply', rice); // due 2026-10-31
      await runReminders(getDb(), at('2026-10-27'));
      expect((await list()).shoppingItem).toEqual([]);
      await runReminders(getDb(), at('2026-10-28'));
      await runReminders(getDb(), at('2026-10-28'));
      await runReminders(getDb(), at('2026-10-31'));
      await runReminders(getDb(), at('2026-11-04'));
      expect((await list()).shoppingItem).toMatchObject([{ id: 'supply-rice-2026-10-31', title: 'Rice', done: false, supplyId: 'rice' }]);
      expect(await supplyAlerts()).toMatchObject([{ params: { title: 'Rice', days: 30 }, dedupe_key: 'supply:rice:2026-10-31' }]);
      expect(
        out.filter((o) => o.chatId === DAD_CHAT && /Rice is probably running low \(usually every 30 days\)\. It is on the shopping list\./.test(o.text ?? '')),
      ).toHaveLength(1);
    });

    it('does not remind about a supply that is switched off, and starts over once it has been bought', async () => {
      await put('supply', { ...rice, id: 'soap', name: 'Soap', remind: false, lastBought: '2026-09-01' });
      await put('supply', rice);
      await runReminders(getDb(), at('2026-10-30'));
      expect((await list()).shoppingItem.map((i) => i.title)).toEqual(['Rice']);
      await bought('supply-rice-2026-10-31');
      const { lastBought } = (await list()).supply.find((s) => s.id === 'rice') as { lastBought: string };
      expect(lastBought > '2026-10-01').toBe(true);
      await runReminders(getDb(), at('2026-10-31'));
      expect((await list()).shoppingItem).toHaveLength(1);
    });

    it('is told in Khmer to a Khmer chat', async () => {
      await setLanguage(dad, 'km');
      await put('supply', rice);
      out.length = 0;
      await runReminders(getDb(), at('2026-10-29'));
      expect(out.some((o) => o.chatId === DAD_CHAT && /ប្រហែលជាជិតអស់ហើយ \(ជាធម្មតារៀងរាល់ 30 ថ្ងៃ\)/.test(o.text ?? ''))).toBe(true);
    });
  });

  describe('in Telegram', () => {
    it('adds what is typed, a name already waiting only once', async () => {
      await say(DAD_CHAT, '/buy milk, eggs\nrice');
      expect(last()?.text).toBe('🛒 Added: milk, eggs, rice');
      await say(DAD_CHAT, '/buy MILK, soap');
      expect(last()?.text).toBe('🛒 Added: soap');
      await say(DAD_CHAT, '/buy milk');
      expect(last()?.text).toBe('Those are already on the list.');
      await say(DAD_CHAT, '/buy');
      expect(last()?.text).toBe('Say what to buy, like this: /buy milk, eggs');
      // In the order the app shows them (when each was added), not in the order the database happens to hand them back: items added in
      // one message share a created_at, so the raw order of the records route is by id, which is random.
      expect(openItems((await list()).shoppingItem as unknown as ShoppingItem[]).map((i) => i.title)).toEqual(['milk', 'eggs', 'rice', 'soap']);
    });

    it('shows the list with a button per item, and ticks one off when it is tapped', async () => {
      await say(DAD_CHAT, '/list');
      expect(last()?.text).toBe('The shopping list is empty. Add things with /buy milk, eggs');
      await say(DAD_CHAT, '/buy milk, eggs');
      await say(DAD_CHAT, '/list');
      expect(last()?.text).toBe('🛒 Shopping list (2)\nTap an item when you have bought it.');
      const buttons = last()?.buttons?.flat() ?? [];
      expect(buttons.map((b) => b.text)).toEqual(['☐ milk', '☐ eggs']);
      await tap(buttons[0].callback_data, DAD_CHAT, 70);
      const edit = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(edit.text).toBe('🛒 Shopping list (1)\nTap an item when you have bought it.');
      expect(edit.reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text)).toEqual(['☐ eggs']);
      await tap(buttons[0].callback_data, DAD_CHAT, 70);
      expect((await list()).shoppingItem.filter((i) => i.done)).toHaveLength(1);
      // Tapping the same item again changes nothing (two people at the shop).
      expect((await list()).shoppingItem.filter((i) => !i.done).map((i) => i.title)).toEqual(['eggs']);
    });

    it('buying a supply from the list in Telegram starts its next round', async () => {
      await put('supply', rice);
      await runReminders(getDb(), at('2026-10-29'));
      await say(DAD_CHAT, '/list');
      const data = last()?.buttons?.flat()[0].callback_data ?? '';
      await tap(data, DAD_CHAT, 71);
      expect(((await list()).supply[0] as { lastBought: string }).lastBought > '2026-10-01').toBe(true);
      const edit = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(edit.text).toBe('🛒 Everything on the list is bought.');
    });

    it('answers in Khmer', async () => {
      await setLanguage(dad, 'km');
      await say(DAD_CHAT, '/buy ទឹកដោះគោ, ស៊ុត');
      expect(last()?.text).toBe('🛒 បានបន្ថែម៖ ទឹកដោះគោ, ស៊ុត');
      await say(DAD_CHAT, '/list');
      expect(last()?.text).toContain('បញ្ជីទិញ (2)');
    });
  });
});
