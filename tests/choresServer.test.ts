import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runChoreTick } from '../api/_lib/choreTick';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import type { Chore } from '../shared/chores';
import { button, call, connectChat, installFakeTelegram, labels, last, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const MOM_CHAT = 222;
const STRANGER = 999;

/** An instant given as Phnom Penh time: pp('2026-10-12', '07:05'). */
const pp = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`);

const bin = (over: Partial<Chore> = {}): Chore => ({
  id: 'bin',
  title: 'Bin collection',
  kind: 'chore',
  recurrence: { type: 'weekly', days: [1, 4] }, // Monday and Thursday
  time: '07:00',
  startDate: '2026-10-01',
  assignees: ['Kosal'],
  rotate: false,
  remindBefore: 0,
  active: true,
  ...over,
});

describe('recurring tasks', () => {
  let dad = '';
  let mom = '';
  let uninstall = () => {};

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.CRON_SECRET = 'cron-secret';
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => {
    uninstall();
    delete process.env.CRON_SECRET;
  });

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'battery-staple-2');
    await setLanguage(dad, 'en');
    await setLanguage(mom, 'en');
    await connectChat(dad, DAD_CHAT);
    await connectChat(mom, MOM_CHAT);
    out.length = 0;
  });

  const save = (c: Chore, cookie = dad) => call({ method: 'PUT', url: `/api/chores/${c.id}`, cookie, body: c });
  const doc = async (cookie = dad) => (await call({ url: '/api/chores', cookie })).body;
  const runs = async () =>
    (await doc()).runs as { id: string; choreId: string; dueDate: string; assignee: string | null; status: string; doneBy?: string; snoozeUntil?: string }[];
  const action = (id: string, body: object, cookie = dad) => call({ method: 'POST', url: `/api/chores/runs/${id}`, cookie, body });
  const tick = (now: Date) => runChoreTick(getDb(), now);
  const textsTo = (chat: number) => out.filter((o) => o.method === 'sendMessage' && o.chatId === chat);
  /** A first run of the job, so that later ones see a recent run before them (a job that runs often, not once a day). */
  const warmUp = (now: Date) => tick(now);

  describe('saving', () => {
    it('needs a sign-in, and starts empty', async () => {
      expect((await call({ url: '/api/chores' })).status).toBe(401);
      const d = await doc();
      expect(d).toMatchObject({ chores: [], runs: [] });
      expect(d.accounts).toEqual(
        [
          { username: 'Kosal', name: 'Dad' },
          { username: 'Chanthy', name: 'Mom' },
        ].sort((a, b) => a.name.localeCompare(b.name)),
      );
      expect(d.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('keeps a chore with its schedule and people, and lets both parents see it', async () => {
      const r = await save(bin({ assignees: ['Kosal', 'Chanthy'], rotate: true, remindBefore: 1, note: 'Blue bin to the gate' }));
      expect(r.status).toBe(200);
      expect((await doc(mom)).chores).toMatchObject([
        {
          id: 'bin',
          title: 'Bin collection',
          recurrence: { type: 'weekly', days: [1, 4] },
          time: '07:00',
          assignees: ['Kosal', 'Chanthy'],
          rotate: true,
          remindBefore: 1,
          note: 'Blue bin to the gate',
        },
      ]);
    });

    it('refuses what cannot be scheduled', async () => {
      expect((await save(bin({ time: '7am' }))).status).toBe(400);
      expect((await save(bin({ recurrence: { type: 'weekly', days: [] } }))).status).toBe(400);
      expect((await save(bin({ recurrence: { type: 'monthly', day: 40 } }))).status).toBe(400);
      expect((await save(bin({ title: '   ' }))).status).toBe(400);
      expect((await save(bin({ startDate: '2026-02-30' }))).status).toBe(400);
      expect((await save(bin({ endDate: '2026-09-01' }))).status).toBe(400);
      expect((await save(bin({ assignees: ['Nobody'] }))).status).toBe(400);
      expect((await call({ method: 'PUT', url: '/api/chores/other', cookie: dad, body: bin() })).status).toBe(400);
    });

    it('deletes a chore with its runs', async () => {
      await save(bin());
      await warmUp(pp('2026-10-12', '06:00'));
      await tick(pp('2026-10-12', '07:05'));
      expect(await runs()).toHaveLength(1);
      const gone = await call({ method: 'DELETE', url: '/api/chores/bin', cookie: dad });
      expect(gone.body).toMatchObject({ chores: [], runs: [] });
    });
  });

  describe('the job', () => {
    it('asks the person at the chosen time, once, with Done, Reassign and Remind buttons', async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin());
      // Monday 12 October: before 07:00 nothing yet.
      await tick(pp('2026-10-12', '06:50'));
      expect(await runs()).toEqual([]);
      expect(out).toEqual([]);

      const made = await tick(pp('2026-10-12', '07:05'));
      expect(made.created).toHaveLength(1);
      const [run] = await runs();
      expect(run).toMatchObject({ choreId: 'bin', dueDate: '2026-10-12', assignee: 'Kosal', status: 'open' });

      // Dad's chat is asked (not Mom's), with the three buttons.
      expect(textsTo(MOM_CHAT)).toEqual([]);
      const asked = textsTo(DAD_CHAT);
      expect(asked).toHaveLength(1);
      expect(asked[0].text).toBe('📋 Bin collection · 07:00');
      expect(labels()).toEqual(['✅ Done', '🔁 Reassign to…', '⏰ Remind in 30m']);
      // Telegram gets exactly one message (the in-app/push copy does not send a second, button-less one).
      expect(out.filter((o) => o.method === 'sendMessage')).toHaveLength(1);

      // The inbox has it for Dad only.
      const inbox = async (cookie: string) =>
        (await call({ url: '/api/notifications', cookie })).body.notifications.filter((n: { kind: string }) => n.kind === 'choreDue');
      expect(inbox(dad)).resolves.toHaveLength(1);
      expect(inbox(mom)).resolves.toHaveLength(0);

      // Running again, now or later that day, changes nothing.
      await tick(pp('2026-10-12', '07:10'));
      await tick(pp('2026-10-12', '12:00'));
      expect(await runs()).toHaveLength(1);
      expect(out.filter((o) => o.method === 'sendMessage')).toHaveLength(1);
    });

    it('does nothing on days it does not fall on', async () => {
      await warmUp(pp('2026-10-13', '06:00'));
      await save(bin());
      await tick(pp('2026-10-13', '08:00')); // Tuesday
      expect(await runs()).toEqual([]);
    });

    it('when it only runs now and then (once a day), makes the whole day’s tasks at that run, whatever their time', async () => {
      await save(bin({ time: '18:00' }));
      // The first run ever, at 08:00: nothing to compare with, so the 18:00 task is made now instead of never.
      const first = await tick(pp('2026-10-12', '08:00'));
      expect(first.created).toHaveLength(1);
      // The next day's run, 24 hours later, is also "once a day".
      await tick(pp('2026-10-13', '08:00'));
      await tick(pp('2026-10-15', '08:00')); // Thursday
      expect((await runs()).map((r) => r.dueDate).sort()).toEqual(['2026-10-12', '2026-10-15']);
    });

    it('is part of the daily reminder run', async () => {
      await save(bin());
      const result = await runReminders(getDb(), pp('2026-10-12', '08:00'));
      expect(result.keys.filter((k: string) => k.startsWith('chore:'))).toHaveLength(1);
      expect(await runs()).toHaveLength(1);
    });

    it('asks every connected chat when the task is for anyone, and names who it is for when that person has no chat', async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin({ id: 'anyone', title: 'Wipe the table', assignees: [] }));
      await tick(pp('2026-10-12', '07:05'));
      expect(textsTo(DAD_CHAT)).toHaveLength(1);
      expect(textsTo(MOM_CHAT)).toHaveLength(1);

      out.length = 0;
      await call({ method: 'DELETE', url: '/api/telegram/chats/222', cookie: dad });
      await getDb().query(`DELETE FROM telegram_chats WHERE username = 'Chanthy'`);
      await save(bin({ id: 'mom', title: 'Water the plants', assignees: ['Chanthy'] }));
      await tick(pp('2026-10-12', '07:20'));
      // Mom has no chat: it goes to the chat that is connected, saying who it is for.
      expect(textsTo(DAD_CHAT).at(-1)?.text).toBe('📋 Water the plants · 07:00\n👤 Mom');
    });

    it('takes turns when asked to', async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin({ assignees: ['Kosal', 'Chanthy'], rotate: true }));
      await tick(pp('2026-10-12', '07:05')); // Monday
      await tick(pp('2026-10-15', '07:05')); // Thursday
      await tick(pp('2026-10-19', '07:05')); // next Monday
      const byDay = Object.fromEntries((await runs()).map((r) => [r.dueDate, r.assignee]));
      expect(byDay).toEqual({ '2026-10-12': 'Kosal', '2026-10-15': 'Chanthy', '2026-10-19': 'Kosal' });
    });

    it('does not make tasks before the start date or after the end, or for a chore that is switched off', async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin({ id: 'later', startDate: '2026-11-01' }));
      await save(bin({ id: 'over', endDate: '2026-10-05' }));
      await save(bin({ id: 'off', active: false }));
      await tick(pp('2026-10-12', '07:05'));
      expect(await runs()).toEqual([]);
    });

    it('sends a heads-up some days before, once, to the person who will be asked', async () => {
      await warmUp(pp('2026-10-13', '06:00'));
      await save(bin({ remindBefore: 2 })); // Thursday 15th: heads-up on Tuesday 13th
      await tick(pp('2026-10-13', '08:00'));
      await tick(pp('2026-10-13', '09:00'));
      expect(textsTo(DAD_CHAT).map((o) => o.text)).toEqual(['🔔 Tasks & chores\nBin collection is due in 2 days']);
      expect(textsTo(MOM_CHAT)).toEqual([]);
    });

    it('asks again about a task still open after 1 and after 3 days, and then stops', async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin({ recurrence: { type: 'weekly', days: [1] } }));
      await tick(pp('2026-10-12', '07:05'));
      out.length = 0;
      await tick(pp('2026-10-13', '07:05')); // 1 day late
      expect(textsTo(DAD_CHAT).map((o) => o.text)).toEqual(['⚠️ Still not done (1 day ago): Bin collection\n📋 Bin collection · 07:00']);
      await tick(pp('2026-10-13', '08:00')); // same day: not again
      await tick(pp('2026-10-14', '07:05')); // 2 days: nothing
      expect(textsTo(DAD_CHAT)).toHaveLength(1);
      await tick(pp('2026-10-15', '07:05')); // 3 days late
      expect(textsTo(DAD_CHAT).at(-1)?.text).toContain('(3 days ago)');
      await tick(pp('2026-10-16', '07:05'));
      await tick(pp('2026-10-17', '07:05'));
      expect(textsTo(DAD_CHAT)).toHaveLength(2);
    });

    it('needs the cron secret to be run from outside', async () => {
      expect((await call({ url: '/api/cron/tick' })).status).toBe(401);
      expect((await call({ url: '/api/cron/tick', headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
      const ok = await call({ url: '/api/cron/tick', headers: { authorization: 'Bearer cron-secret' } });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ created: [], headsUp: [], late: [], snoozed: [] });
    });
  });

  describe('supplies that are counted from when they were last done', () => {
    const water = (over: Partial<Chore> = {}) =>
      bin({ id: 'water', title: 'Drinking water', kind: 'supply', recurrence: { type: 'afterDone', every: 7, unit: 'days' }, remindBefore: 2, ...over });

    it('is due at the start, then 7 days after each time it is done, a day late moving the next one', async () => {
      await warmUp(pp('2026-10-01', '06:00'));
      await save(water());
      await tick(pp('2026-10-01', '07:05'));
      let [run] = await runs();
      expect(run).toMatchObject({ dueDate: '2026-10-01', status: 'open' });
      // Waiting, so the next days do not pile up more runs.
      await tick(pp('2026-10-02', '07:05'));
      await tick(pp('2026-10-03', '07:05'));
      expect(await runs()).toHaveLength(1);

      // Done on the 3rd (two days late): the next one is due on the 10th, and its heads-up on the 8th.
      expect((await action(run.id, { action: 'done' })).status).toBe(200);
      await call({ method: 'PUT', url: '/api/chores/water', cookie: dad, body: water() });
      await getDb().query(`UPDATE chores SET last_done_on = '2026-10-03' WHERE id = 'water'`);
      out.length = 0;
      await tick(pp('2026-10-08', '07:05'));
      expect(textsTo(DAD_CHAT).map((o) => o.text)).toEqual(['🔔 Tasks & chores\nDrinking water is due in 2 days']);
      await tick(pp('2026-10-09', '07:05'));
      expect((await runs()).filter((r) => r.status === 'open')).toEqual([]);
      await tick(pp('2026-10-10', '07:05'));
      [run] = (await runs()).filter((r) => r.status === 'open');
      expect(run).toMatchObject({ dueDate: '2026-10-10', assignee: 'Kosal' });
    });
  });

  describe('Telegram buttons', () => {
    // Runs are read back with the real clock, which only lists the last 45 days, so these tests keep to their own day.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(pp('2026-10-12', '06:00'));
    });
    afterEach(() => vi.useRealTimers());
    const asked = async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin({ assignees: ['Kosal'] }));
      await tick(pp('2026-10-12', '07:05'));
      return (await runs())[0];
    };

    it('✅ Done marks it done, says who, and keeps the day for "after done" schedules', async () => {
      const run = await asked();
      await tap(button('✅ Done'), DAD_CHAT, 55);
      const edited = out.filter((o) => o.method === 'editMessageText').at(-1);
      expect(JSON.parse(edited?.text ?? '{}')).toMatchObject({ message_id: 55, text: '✅ Bin collection: done by Dad' });
      expect(await runs()).toMatchObject([{ id: run.id, status: 'done', doneBy: 'Kosal' }]);
      expect((await doc()).chores[0].lastDoneOn).toBeTruthy();
      // A second tap (or Mom tapping the same message) does not do it twice.
      await tap(`k:d:${run.id}`, MOM_CHAT, 56);
      const again = out.filter((o) => o.method === 'editMessageText').at(-1);
      expect(JSON.parse(again?.text ?? '{}').text).toBe('✅ Bin collection: done by Dad');
    });

    it('⏰ Remind in 30m brings it back after 30 minutes', async () => {
      await asked();
      // The tap counts its 30 minutes from the real clock, so pin that to the test's day; otherwise the later ticks land on today's
      // date and this passes or fails depending on the hour the suite runs at.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(pp('2026-10-12', '07:10'));
      try {
        await tap(button('⏰ Remind in 30m'), DAD_CHAT, 55);
      } finally {
        vi.useRealTimers();
      }
      const edited = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(edited.text).toMatch(/^⏰ Bin collection: I will remind you again around \d\d:\d\d\.$/);
      // The edited message keeps a Done button.
      expect(edited.reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text)).toEqual(['✅ Done']);
      const [run] = await runs();
      expect(run.snoozeUntil).toBeTruthy();
      out.length = 0;

      // Not yet: the job runs again before the time is up.
      const due = new Date(run.snoozeUntil as string);
      await tick(new Date(due.getTime() - 5 * 60_000));
      expect(out).toEqual([]);
      // After the time: asked again, once.
      await tick(new Date(due.getTime() + 60_000));
      expect(textsTo(DAD_CHAT)).toHaveLength(1);
      expect(textsTo(DAD_CHAT)[0].text).toBe('📋 Bin collection · 07:00');
      await tick(new Date(due.getTime() + 10 * 60_000));
      expect(textsTo(DAD_CHAT)).toHaveLength(1);
      expect((await runs())[0].snoozeUntil).toBeNull();
    });

    it('is honest when the job only runs once a day: the snooze comes back tomorrow, not in 30 minutes', async () => {
      await save(bin());
      await tick(pp('2026-10-12', '08:00'));
      await tick(pp('2026-10-13', '08:00')); // a day later: the job runs once a day
      await tick(pp('2026-10-15', '08:00'));
      const run = (await runs()).find((r) => r.dueDate === '2026-10-15') as { id: string };
      await tap(`k:z:${run.id}`, DAD_CHAT, 55);
      const edited = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(edited.text).toMatch(/only checked once a day.*tomorrow morning/);
    });

    it('🔁 Reassign to… lists the family, hands it over, and asks the new person', async () => {
      const run = await asked();
      out.length = 0;
      await tap(`k:r:${run.id}`, DAD_CHAT, 55);
      const pick = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(pick.text).toBe('🔁 Who should do “Bin collection”?');
      expect(pick.reply_markup.inline_keyboard.flat().map((b: { text: string }) => b.text)).toEqual(['✓ Dad', 'Mom', '← Back']);

      await tap(`k:a:${run.id}:Chanthy`, DAD_CHAT, 55);
      expect((await runs())[0]).toMatchObject({ assignee: 'Chanthy', status: 'open' });
      const edited = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(edited.text).toBe('🔁 Bin collection → Mom');
      // Mom is asked at once, told who gave it to her, with buttons of her own.
      expect(textsTo(MOM_CHAT).map((o) => o.text)).toEqual(['🔁 Dad gave you a task: Bin collection\n📋 Bin collection · 07:00']);
      expect(labels()).toEqual(['✅ Done', '🔁 Reassign to…', '⏰ Remind in 30m']);
    });

    it('← Back returns to the task, and handing it to yourself keeps the buttons', async () => {
      const run = await asked();
      await tap(`k:r:${run.id}`, DAD_CHAT, 55);
      await tap(`k:b:${run.id}`, DAD_CHAT, 55);
      const back = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(back.text).toBe('📋 Bin collection · 07:00');
      expect(back.reply_markup.inline_keyboard.flat()).toHaveLength(3);
      out.length = 0;
      await tap(`k:a:${run.id}:Kosal`, DAD_CHAT, 55);
      expect(textsTo(MOM_CHAT)).toEqual([]);
      const mine = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
      expect(mine.reply_markup.inline_keyboard.flat()).toHaveLength(3);
    });

    it('says so when the task was removed or the buttons are stale', async () => {
      const run = await asked();
      await call({ method: 'DELETE', url: '/api/chores/bin', cookie: dad });
      await tap(`k:d:${run.id}`, DAD_CHAT, 55);
      expect(JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}').text).toBe('That task was removed.');
    });

    it('does nothing for a chat that is not connected', async () => {
      const run = await asked();
      out.length = 0;
      await tap(`k:d:${run.id}`, STRANGER);
      expect(out.filter((o) => o.method === 'editMessageText')).toEqual([]);
      expect((await runs())[0].status).toBe('open');
    });
  });

  describe('📋 Tasks', () => {
    it('lists what is open for you and for anyone, each with its buttons, and what is coming', async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin());
      await save(bin({ id: 'moms', title: 'Mom’s task', assignees: ['Chanthy'] }));
      await save(bin({ id: 'anyone', title: 'Wipe the table', assignees: [] }));
      await save(bin({ id: 'later', title: 'Water the plants', recurrence: { type: 'weekly', days: [3] }, assignees: [] })); // Wednesday
      await tick(pp('2026-10-12', '07:05'));
      out.length = 0;

      // The list is worked out for "today", so the clock is the test's day.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(pp('2026-10-12', '08:00'));
      try {
        await say(DAD_CHAT, '📋 Tasks');
      } finally {
        vi.useRealTimers();
      }
      const texts = out.filter((o) => o.method === 'sendMessage').map((o) => o.text);
      expect(texts[0]).toMatch(/^📋 Today: 2 for you · 1 for others/);
      expect(texts[0]).toMatch(/Coming up: Water the plants \(10-14\)/);
      expect(texts.slice(1)).toEqual(['📋 Bin collection · 07:00', '📋 Wipe the table · 07:00']);
      expect(out.filter((o) => o.buttons)).toHaveLength(2);
    });

    it('says what to do when nothing is set up, and that all is done when it is', async () => {
      await say(DAD_CHAT, '/tasks');
      expect(last()?.text).toMatch(/Add recurring tasks in FamilyFlow/);
      await save(bin({ recurrence: { type: 'weekly', days: [2] } }));
      await say(DAD_CHAT, '/tasks');
      expect(last()?.text).toContain('Nothing to do right now 🎉');
    });

    it('speaks Khmer to a Khmer-language account', async () => {
      await setLanguage(dad, 'km');
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin());
      await tick(pp('2026-10-12', '07:05'));
      expect(labels()).toEqual(['✅ រួចហើយ', '🔁 ប្រគល់ឱ្យ…', '⏰ រំលឹកក្នុង 30 នាទី']);
    });
  });

  describe('in the app', () => {
    // Runs are read back with the real clock, which only lists the last 45 days, so these tests keep to their own day.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(pp('2026-10-12', '06:00'));
    });
    afterEach(() => vi.useRealTimers());
    const asked = async () => {
      await warmUp(pp('2026-10-12', '06:00'));
      await save(bin());
      await tick(pp('2026-10-12', '07:05'));
      return (await runs())[0];
    };

    it('marks a task done, and undoes it again', async () => {
      const run = await asked();
      expect((await action(run.id, { action: 'done' })).body.runs[0]).toMatchObject({ status: 'done', doneBy: 'Kosal' });
      expect((await action(run.id, { action: 'done' })).status).toBe(409);
      const back = await action(run.id, { action: 'reopen' });
      expect(back.body.runs[0]).toMatchObject({ status: 'open' });
      expect(back.body.chores[0].lastDoneOn).toBeNull();
    });

    it('skips a task, snoozes one, and hands one to someone else', async () => {
      const run = await asked();
      const snoozed = await action(run.id, { action: 'snooze', minutes: 60 });
      expect(snoozed.body.runs[0].snoozeUntil).toBeTruthy();
      const handed = await action(run.id, { action: 'reassign', to: 'Chanthy' });
      expect(handed.body.runs[0]).toMatchObject({ assignee: 'Chanthy' });
      expect(handed.body.runs[0].snoozeUntil).toBeNull();
      expect((await action(run.id, { action: 'reassign', to: 'Nobody' })).status).toBe(400);
      expect((await action(run.id, { action: 'skip' }, mom)).body.runs[0]).toMatchObject({ status: 'skipped' });
      expect((await action('nothing', { action: 'done' })).status).toBe(409);
      expect((await action(run.id, { action: 'dance' })).status).toBe(400);
    });

    it('marks a chore done before its reminder has come ("do it now"), and "after done" schedules count from today', async () => {
      await save(bin({ id: 'water', title: 'Water', recurrence: { type: 'afterDone', every: 7, unit: 'days' }, startDate: '2099-01-01' }));
      const done = await call({ method: 'POST', url: '/api/chores/water/do', cookie: dad });
      expect(done.status).toBe(200);
      expect(done.body.runs[0]).toMatchObject({ choreId: 'water', status: 'done', doneBy: 'Kosal' });
      expect(done.body.chores.find((c: { id: string }) => c.id === 'water').lastDoneOn).toBe(done.body.today);
      expect((await call({ method: 'POST', url: '/api/chores/nothing/do', cookie: dad })).status).toBe(404);
      expect((await call({ method: 'POST', url: '/api/chores/water/do' })).status).toBe(401);
    });

    it('finishes the task that is already waiting instead of making another', async () => {
      const run = await asked();
      const done = await call({ method: 'POST', url: '/api/chores/bin/do', cookie: mom });
      expect(done.body.runs).toHaveLength(1);
      expect(done.body.runs[0]).toMatchObject({ id: run.id, status: 'done', doneBy: 'Chanthy' });
    });
  });
});
