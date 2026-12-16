import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../api/_lib/botCommon';
import { type BriefExtras, briefLines, worthSaying } from '../api/_lib/briefExtras';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { phnomPenhDate, toISODate } from '../shared/dates';
import { call, connectChat, initDataFor, installFakeTelegram, last, login, out, resetFakeTelegram, say, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const KID_CHAT = 222;

describe('family events, and the morning brief', () => {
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

  const event = (patch: object = {}) => ({ id: 'dentist', title: 'Dentist', date: '2026-10-26', time: '09:30', remindDays: [1, 0], ...patch });
  const put = (body: { id: string } & Record<string, unknown>, cookie = dad) =>
    call({ method: 'PUT', url: `/api/records/familyEvent/${body.id}`, cookie, body });
  const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh
  const alerts = async () =>
    (await getDb().query(`SELECT params, dedupe_key FROM notifications WHERE kind = 'eventDue' ORDER BY id`)) as {
      params: { title: string; days: number; time?: string };
      dedupe_key: string;
    }[];
  const said = (pattern: RegExp) => out.filter((o) => o.chatId === DAD_CHAT && pattern.test(o.text ?? ''));

  describe('the records', () => {
    it('keeps an event, and refuses what makes no sense', async () => {
      expect((await put(event({ place: 'Clinic', note: 'Bring the card' }))).status).toBe(200);
      expect(((await call({ url: '/api/records?c=familyEvent', cookie: dad })).body.familyEvent as { id: string }[]).map((e) => e.id)).toEqual(['dentist']);
      expect((await put(event({ id: 'a', title: '  ' }))).status).toBe(400);
      expect((await put(event({ id: 'b', date: '2026-02-30' }))).status).toBe(400);
      expect((await put(event({ id: 'c', time: '25:61' }))).status).toBe(400);
      expect((await put(event({ id: 'd', endDate: '2026-10-25' }))).status).toBe(400);
      expect((await put(event({ id: 'e', time: '' }))).status).toBe(200);
    });

    it('is closed to a child account', async () => {
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Kid', role: 'Child', language: 'en' } });
      await say(KID_CHAT, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(KID_CHAT) } });
      const kid = String(r.headers['set-cookie']).split(';')[0];
      expect((await put(event({ id: 'hack' }), kid)).status).toBe(403);
      expect((await call({ url: '/api/records?c=familyEvent', cookie: kid })).status).toBe(403);
    });
  });

  describe('reminders', () => {
    it('come the day before and on the day, once each however often the job runs', async () => {
      await put(event());
      await runReminders(getDb(), at('2026-10-24'));
      expect(await alerts()).toEqual([]);
      for (const day of ['2026-10-25', '2026-10-25', '2026-10-26', '2026-10-26']) await runReminders(getDb(), at(day));
      expect((await alerts()).map((a) => [a.params.days, a.dedupe_key])).toEqual([
        [1, 'event:dentist:2026-10-26:r1'],
        [0, 'event:dentist:2026-10-26:r0'],
      ]);
      // The reminder itself (🔔), once each; the morning message also mentions the event, which is a different message.
      expect(said(/^🔔 Calendar\nDentist at 09:30 is tomorrow/)).toHaveLength(1);
      expect(said(/^🔔 Calendar\nDentist at 09:30 is today/)).toHaveLength(1);
      await runReminders(getDb(), at('2026-10-27'));
      expect(await alerts()).toHaveLength(2);
    });

    it('follow the lead times chosen, including none', async () => {
      await put(event({ id: 'week', title: 'Wedding', time: null, remindDays: [7] }));
      await put(event({ id: 'quiet', title: 'Plumber', remindDays: [] }));
      await runReminders(getDb(), at('2026-10-19'));
      expect((await alerts()).map((a) => a.params.title)).toEqual(['Wedding']);
      await runReminders(getDb(), at('2026-10-26'));
      expect((await alerts()).map((a) => a.params.title)).toEqual(['Wedding']);
      expect(said(/^🔔 Calendar\nWedding is in 7 days/)).toHaveLength(1);
    });

    it('make up a day the job missed, and say nothing about an event that is over', async () => {
      await put(event());
      await runReminders(getDb(), at('2026-10-26'));
      expect((await alerts()).map((a) => a.dedupe_key)).toEqual(['event:dentist:2026-10-26:r0']);
      await runReminders(getDb(), at('2026-11-02'));
      expect(await alerts()).toHaveLength(1);
    });

    it('are in Khmer for a Khmer chat', async () => {
      await setLanguage(dad, 'km');
      await put(event());
      out.length = 0;
      await runReminders(getDb(), at('2026-10-25'));
      expect(said(/^🔔 ប្រតិទិន\nDentist ម៉ោង 09:30/)).toHaveLength(1);
    });
  });

  describe('the morning brief and /today', () => {
    const pending = (id: string) =>
      getDb().query(`INSERT INTO family_records (id, collection, date, data, updated_by) VALUES ($1, 'pocketRequest', '2026-10-25', $2::jsonb, 'x')`, [
        id,
        JSON.stringify({ id, owner: 'vichea', title: 'Toy', amount: 1, currency: 'USD', date: '2026-10-25', status: 'pending' }),
      ]);
    const shopping = (id: string, title: string, done = false) =>
      getDb().query(`INSERT INTO family_records (id, collection, date, data, updated_by) VALUES ($1, 'shoppingItem', '2026-10-25', $2::jsonb, 'x')`, [
        id,
        JSON.stringify({ id, title, done, addedOn: '2026-10-25' }),
      ]);
    const digest = () => out.find((o) => o.chatId === DAD_CHAT && /Good morning/.test(o.text ?? ''))?.text ?? '';

    it('mention the events today and tomorrow, the requests waiting and the shopping list', async () => {
      await put(event({ remindDays: [] })); // 10-26 09:30
      await put(event({ id: 'visit', title: 'Gran visits', time: null, date: '2026-10-25', endDate: '2026-10-27', remindDays: [] }));
      await put(event({ id: 'later', title: 'Next week', date: '2026-11-03', remindDays: [] }));
      await pending('r1');
      await shopping('s1', 'Milk');
      await shopping('s2', 'Eggs');
      await shopping('s3', 'Old', true);
      out.length = 0;
      await runReminders(getDb(), at('2026-10-26'));
      const text = digest();
      expect(text).toContain('📅 Gran visits is today');
      expect(text).toContain('📅 Dentist at 09:30 is today');
      expect(text).not.toContain('Next week');
      expect(text).toContain('🙋 1 pocket money request waiting (/pocket)');
      expect(text).toContain('🛒 2 on the shopping list (/list)');
      // the ones without a time come first
      expect(text.indexOf('Gran visits')).toBeLessThan(text.indexOf('Dentist'));
    });

    it('say "tomorrow" for tomorrow’s events', async () => {
      await put(event({ remindDays: [] }));
      out.length = 0;
      await runReminders(getDb(), at('2026-10-25'));
      expect(digest()).toContain('📅 Dentist at 09:30 is tomorrow');
    });

    it('do not by themselves make a morning message worth sending: a shopping list alone is not news, a waiting request or an event is', () => {
      const none: BriefExtras = { events: [], shopping: 0, requests: 0, medicine: [] };
      expect(worthSaying(none)).toBe(false);
      expect(worthSaying({ ...none, shopping: 12 })).toBe(false);
      expect(worthSaying({ ...none, requests: 1 })).toBe(true);
      expect(worthSaying({ ...none, events: [{ title: 'Dentist', days: 1 }] })).toBe(true);
      expect(briefLines({ ...none, shopping: 12 }, 'en')).toEqual(['🛒 12 on the shopping list (/list)']);
      expect(briefLines({ ...none, requests: 2 }, 'en')).toEqual(['🙋 2 pocket money requests waiting (/pocket)']);
      expect(briefLines(none, 'en')).toEqual([]);
    });

    it('are sent for a waiting request alone, in Khmer for a Khmer chat', async () => {
      await setLanguage(dad, 'km');
      await pending('r1');
      out.length = 0;
      await runReminders(getDb(), at('2026-10-26'));
      expect(out.some((o) => o.chatId === DAD_CHAT && (o.text ?? '').includes('សំណើប្រាក់ហោប៉ៅ 1 កំពុងរង់ចាំ (/pocket)'))).toBe(true);
    });

    it('are in /today too, for parents only', async () => {
      await put(event({ date: '2026-10-24', remindDays: [] }));
      await pending('r1');
      await shopping('s1', 'Milk');
      // The app's "today" is Phnom Penh's, which is not the UTC date for several hours a day.
      const now = toISODate(phnomPenhDate());
      await put(event({ id: 'now', title: 'Right now', date: now, time: '12:00', remindDays: [] }));
      out.length = 0;
      await say(DAD_CHAT, '/today');
      const text = last()?.text ?? '';
      expect(text).toContain('Right now at 12:00 is today');
      expect(text).toContain('🙋 1 pocket money request waiting (/pocket)');
      expect(text).toContain('🛒 1 on the shopping list (/list)');
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Kid', role: 'Child', language: 'en' } });
      await say(KID_CHAT, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      await say(KID_CHAT, '/today');
      expect(last()?.text).toBe(COPY.en.restricted);
    });
  });
  describe('events that repeat', () => {
    // Swimming on Mondays: 5 October 2026 is a Monday.
    const swim = (patch: object = {}) => event({ id: 'swim', title: 'Swimming', date: '2026-10-05', time: '16:00', repeat: 'Weekly', ...patch });

    it('keeps a repeat and where it stops, and refuses one that makes no sense', async () => {
      expect((await put(swim({ repeatUntil: '2026-12-28' }))).status).toBe(200);
      const saved = (
        (await call({ url: '/api/records?c=familyEvent', cookie: dad })).body.familyEvent as { id: string; repeat: string; repeatUntil: string }[]
      )[0];
      expect([saved.repeat, saved.repeatUntil]).toEqual(['Weekly', '2026-12-28']);
      expect((await put(swim({ id: 'half', title: 'Check-up', repeat: 'Every:6:month' }))).status).toBe(200);
      expect((await put(swim({ id: 'n', repeat: '' }))).status).toBe(200);
      expect((await put(swim({ id: 'a', repeat: 'Every:0:month' }))).status).toBe(400);
      expect((await put(swim({ id: 'b', repeat: 'fortnightly' }))).status).toBe(400);
      expect((await put(swim({ id: 'c', repeatUntil: '2026-10-01' }))).status).toBe(400);
      // A trip of 8 days cannot come round every week.
      expect((await put(swim({ id: 'd', endDate: '2026-10-12' }))).status).toBe(400);
    });

    it('remind about each time, a day before and on the day, once each', async () => {
      await put(swim());
      for (const day of ['2026-10-04', '2026-10-05', '2026-10-05', '2026-10-11', '2026-10-12']) await runReminders(getDb(), at(day));
      expect((await alerts()).map((a) => [a.params.days, a.dedupe_key])).toEqual([
        [1, 'event:swim:2026-10-05:r1'],
        [0, 'event:swim:2026-10-05:r0'],
        [1, 'event:swim:2026-10-12:r1'],
        [0, 'event:swim:2026-10-12:r0'],
      ]);
      expect(said(/^🔔 Calendar\nSwimming at 16:00 is tomorrow/)).toHaveLength(2);
    });

    it('stop after the last day they repeat', async () => {
      await put(swim({ repeatUntil: '2026-10-12' }));
      for (const day of ['2026-10-11', '2026-10-12', '2026-10-18', '2026-10-19', '2026-10-25', '2026-10-26']) await runReminders(getDb(), at(day));
      expect((await alerts()).map((a) => a.dedupe_key)).toEqual(['event:swim:2026-10-12:r1', 'event:swim:2026-10-12:r0']);
    });

    it('are in the morning message on each day they come round, and not on the days between', async () => {
      await put(swim({ remindDays: [] }));
      out.length = 0;
      await runReminders(getDb(), at('2026-11-16')); // a Monday, six weeks on
      expect(said(/📅 Swimming at 16:00 is today/)).toHaveLength(1);
      out.length = 0;
      await runReminders(getDb(), at('2026-11-17'));
      expect(said(/Swimming/)).toHaveLength(0);
      out.length = 0;
      await runReminders(getDb(), at('2026-11-22')); // the Sunday before the next
      expect(said(/📅 Swimming at 16:00 is tomorrow/)).toHaveLength(1);
    });
  });
});
