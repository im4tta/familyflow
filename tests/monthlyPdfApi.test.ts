import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { loadMonthlyReport } from '../api/_lib/monthlyReport';
import { runReminders } from '../api/_lib/reminders';
import { call, connectChat, initDataFor, installFakeTelegram, login, out, resetFakeTelegram, say, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const KID_CHAT = 222;

describe('the monthly family report', () => {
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

  const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh
  const expense = (id: string, date: string, amount: number, category = 'Food', patch: object = {}) =>
    getDb().query(`INSERT INTO expenses (id, title, amount, category, date, issubscription, currency) VALUES ($1, $2, $3, $4, $5, FALSE, 'USD')`, [
      id,
      patch && 'title' in patch ? (patch as { title: string }).title : `Payment ${id}`,
      amount,
      category,
      date,
    ]);
  const isPdf = (bytes: unknown) =>
    !!bytes &&
    Buffer.from(bytes as Uint8Array)
      .subarray(0, 5)
      .toString('latin1') === '%PDF-';
  // The first of the month also sends the data backup (a ZIP), which is a document too.
  const documents = () => out.filter((o) => o.method === 'sendDocument' && isPdf(o.doc));

  describe('what goes in it', () => {
    it('gathers the month, the subscriptions, health and what is coming up in the next 30 days', async () => {
      await expense('a', '2026-10-02', 120, 'Food', { title: 'Lucky Supermarket' });
      await expense('b', '2026-10-15', 300, 'Bills');
      await expense('c', '2026-09-10', 200, 'Food');
      await getDb().query(
        `INSERT INTO app_settings (user_id, monthlybudget) VALUES ('__family__', 600) ON CONFLICT (user_id) DO UPDATE SET monthlybudget = 600`,
      );
      await getDb().query(
        `INSERT INTO expenses (id, title, amount, category, date, issubscription, frequency, status, currency) VALUES ('nf', 'Netflix', 9.99, 'Subscription', '2026-09-20', TRUE, 'Monthly', 'Active', 'USD')`,
      );
      await getDb().query(
        `INSERT INTO health_records (id, type, title, date, time, status) VALUES ('v1', 'Visit', 'Paediatrician', '2026-11-05', '09:30', 'Scheduled')`,
      );
      await getDb().query(
        `INSERT INTO trips (id, title, location, startdate, enddate, status, todos) VALUES ('t1', 'Italy', 'Rome', '2026-11-25', '2026-12-05', 'Upcoming', '[]')`,
      );
      await call({
        method: 'PUT',
        url: '/api/records/familyEvent/swim',
        cookie: dad,
        body: { id: 'swim', title: 'Swimming', date: '2026-10-05', time: '16:00', remindDays: [], repeat: 'Weekly' },
      });

      const r = await loadMonthlyReport(getDb(), '2026-10', at('2026-11-01'));
      expect(r).toMatchObject({ month: '2026-10', generatedOn: '2026-11-01', partial: false });
      expect(r.money).toMatchObject({ total: 420, count: 2, previousTotal: 200, budget: 600 });
      expect(r.money.biggest.map((p) => p.amount)).toEqual([300, 120]);
      expect(r.subscriptions.count).toBe(1);
      expect(r.subscriptions.monthlyCost).toBeCloseTo(9.99);
      expect(r.subscriptions.coming).toEqual([{ title: 'Netflix', date: '2026-11-20', amount: 9.99 }]);
      expect(r.health.appointments).toEqual([{ date: '2026-11-05', time: '09:30', title: 'Paediatrician' }]);
      expect(r.coming.trips).toEqual([{ date: '2026-11-25', title: 'Italy', location: 'Rome' }]);
      // A weekly event comes up each week in the window: 2, 9, 16, 23 and 30 November are Mondays.
      expect(r.coming.events.map((e) => e.date)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    });

    it('says the month is not over when it is still going', async () => {
      const r = await loadMonthlyReport(getDb(), '2026-11', at('2026-11-10'));
      expect(r.partial).toBe(true);
    });
  });

  describe('downloading it', () => {
    const get = (query: string, cookie = dad) => call({ url: `/api/report/monthly${query}`, cookie });

    it('is a PDF file, named for the month', async () => {
      await expense('a', '2026-10-02', 120);
      const r = await get('?month=2026-10&lang=en');
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toBe('application/pdf');
      expect(r.headers['content-disposition']).toBe('attachment; filename="FamilyFlow-2026-10.pdf"');
      expect(r.headers['cache-control']).toBe('no-store');
      expect(isPdf(r.body)).toBe(true);
    });

    it('is in the language asked for, or else the person’s own', async () => {
      const en = await get('?month=2026-10&lang=en');
      const km = await get('?month=2026-10&lang=km');
      expect(isPdf(en.body) && isPdf(km.body)).toBe(true);
      expect(Buffer.from(en.body).equals(Buffer.from(km.body))).toBe(false);
      expect(isPdf((await get('?month=2026-10')).body)).toBe(true);
    });

    it('refuses a month that is not one, or is still to come', async () => {
      for (const month of ['2026-13', 'october', '2026-1', '2099-01', '']) expect((await get(`?month=${month}`)).status, month).toBe(400);
      expect((await get('?month=2026-13')).body.code).toBe('bad_month');
    });

    it('is for parents: a signed-out visitor and a child are refused', async () => {
      expect((await call({ url: '/api/report/monthly?month=2026-10' })).status).toBe(401);
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Kid', role: 'Child', language: 'en' } });
      await say(KID_CHAT, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const kid = String((await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(KID_CHAT) } })).headers['set-cookie']).split(
        ';',
      )[0];
      expect((await get('?month=2026-10', kid)).status).toBe(403);
    });

    it('is limited to 20 an hour, since each one is drawn on demand', async () => {
      for (let i = 0; i < 20; i++) expect((await get('?month=2026-10&lang=en')).status).toBe(200);
      const r = await get('?month=2026-10&lang=en');
      expect(r.status).toBe(429);
      expect(r.body.code).toBe('rate_limited');
    });
  });

  describe('on the first of the month, in Telegram', () => {
    it('sends last month as a PDF with the text report, once, in the chat’s language', async () => {
      await expense('a', '2026-10-02', 120);
      await runReminders(getDb(), at('2026-11-01'));
      const files = documents();
      expect(files).toHaveLength(1);
      expect(isPdf(files[0].doc)).toBe(true);
      expect(files[0].caption).toBe('📄 October 2026: the family report');
      expect(files[0].chatId).toBe(DAD_CHAT);
      // however often the job runs that day
      await runReminders(getDb(), at('2026-11-01'));
      await runReminders(getDb(), at('2026-11-01'));
      expect(documents()).toHaveLength(1);
    });

    it('is in Khmer for a Khmer chat', async () => {
      await setLanguage(dad, 'km');
      out.length = 0;
      await runReminders(getDb(), at('2026-12-01'));
      expect(documents().map((d) => d.caption)).toEqual(['📄 របាយការណ៍គ្រួសារ ខែវិច្ឆិកា 2026']);
    });

    it('is not sent on other days, or to a chat that turned the monthly report off', async () => {
      await runReminders(getDb(), at('2026-11-02'));
      expect(documents()).toHaveLength(0);
      await getDb().query(`UPDATE telegram_chats SET prefs = '{"monthly": false}'::jsonb`);
      await runReminders(getDb(), at('2026-11-01'));
      expect(documents()).toHaveLength(0);
    });
  });
});
