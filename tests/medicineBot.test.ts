import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COPY } from '../api/_lib/botCommon';
import { getDb, setDb } from '../api/_lib/db';
import { loadDoses, saveDose } from '../api/_lib/medicine';
import { remindMedicine } from '../api/_lib/medicineReminders';
import { runReminders } from '../api/_lib/reminders';
import { type DoseLog, doseLogFor, instantAt, type MedCourse } from '../shared/medicine';
import { parsePrescriptionText } from '../shared/medicineParse';
import {
  button,
  call,
  connectChat,
  initDataFor,
  installFakeTelegram,
  labels,
  last,
  login,
  out,
  resetFakeTelegram,
  say,
  setLanguage,
  tap,
} from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;
const KID_CHAT = 222;

const SUMMARY = JSON.stringify({
  patient: { name: 'Sok Vichea', prescription_date: '2026-11-02' },
  medications: [
    { name: 'FLUVIR (Oseltamivir)', dose: '1.0 mL', frequency: 'Twice daily (every 12 hours)', total_days: 5, type: 'Scheduled' },
    { name: 'PEDIARIUS (Desloratadine)', dose: '2.0 mL', frequency: 'Once daily (Evening)', total_days: 5, type: 'Scheduled' },
    {
      name: 'PEDIAPROFEN (Ibuprofen)',
      dose: '2.5 mL',
      frequency: 'Every 6 to 8 hours as needed (Max 3 doses/day)',
      total_days: 3,
      min_interval_same_drug: '6 hours',
      type: 'As-needed',
    },
    {
      name: 'PEDIACETAMOL (Paracetamol)',
      dose: 'As directed',
      frequency: 'Every 4 to 6 hours as needed',
      total_days: 3,
      min_interval_same_drug: '4 hours',
      type: 'As-needed',
    },
  ],
});
const RULES = '\nBetween alternating Pediaprofen and Pediacetamol: Minimum 3 hours apart.\n';

const pp = (day: string, time: string) => instantAt(day, time);

describe('medicine reminders and the bot', () => {
  let uninstall = () => {};
  let dad = '';
  let course: MedCourse;

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());
  afterEach(() => vi.useRealTimers());

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD_CHAT);
    await setLanguage(dad, 'en');
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('vichea', 'Sok Vichea (Baby)', 'Child', '', '', 'Full', '')`,
    );
    const draft = parsePrescriptionText(SUMMARY + RULES, '2026-11-02');
    if (!draft) throw new Error('the summary should parse');
    course = {
      id: 'c1',
      memberId: 'vichea',
      patientName: 'Sok Vichea',
      diagnosis: 'Influenza A',
      prescribedOn: '2026-11-02',
      startOn: '2026-11-02',
      drugs: draft.drugs,
      gaps: draft.gaps,
    };
    expect((await put('medCourse', course)).status).toBe(200);
    out.length = 0;
  });

  const put = (collection: string, body: { id: string } & Record<string, unknown>) =>
    call({ method: 'PUT', url: `/api/records/${collection}/${body.id}`, cookie: dad, body });
  const drug = (name: string) => course.drugs.find((d) => d.name === name) ?? course.drugs[0];
  const giveAt = async (name: string, day: string, time: string, extra: Partial<DoseLog> = {}) =>
    saveDose(getDb(), doseLogFor(course, drug(name), pp(day, time), { id: `${name}-${day}-${time}`, by: 'Dad', ...extra }), 'Kosal');
  /** What the family wrote down on 2 November. */
  const firstDay = async () => {
    await giveAt('Pediacetamol', '2026-11-02', '12:40');
    await giveAt('Fluvir', '2026-11-02', '15:00');
    await giveAt('Pediaprofen', '2026-11-02', '17:00');
    await giveAt('Pediarius', '2026-11-02', '17:00');
    await giveAt('Pediacetamol', '2026-11-02', '21:00');
  };
  /** The text the bot last put into a message it edited. */
  const edited = (): string => JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}').text ?? '';
  const sent = () => out.filter((o) => o.method === 'sendMessage');
  const notes = async () =>
    (await getDb().query(`SELECT kind, params, dedupe_key, url FROM notifications WHERE kind LIKE 'med%' ORDER BY id`)) as {
      kind: string;
      params: { title: string };
      dedupe_key: string;
      url: string;
    }[];
  const clock = (day: string, time: string) => vi.useFakeTimers({ toFake: ['Date'] }) && vi.setSystemTime(pp(day, time));

  describe('the reminders', () => {
    it('asks for the 7:30 AM dose with Given and Skip buttons, once, and again if it is still not marked', async () => {
      await firstDay();
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:00'))).toEqual([]);

      const first = await remindMedicine(getDb(), pp('2026-11-03', '07:40'));
      expect(first).toEqual(['med:c1:fluvir:2026-11-03:07:30:due']);
      expect(last()?.text).toBe('💊 Sok Vichea: time for Fluvir (1.0 mL)');
      expect(labels()).toEqual(['✅ Given', '⏭ Skip']);
      expect(button('✅ Given')).toBe('m:g:c1:0:0730');
      // tapping the notification opens the Medicine tab in Health
      expect(await notes()).toMatchObject([{ kind: 'medDue', params: { title: 'Fluvir' }, url: '/health?open=medicine' }]);

      // the job runs again a few minutes later: nothing more
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:50'))).toEqual([]);
      expect(sent()).toHaveLength(1);

      // still not marked 45 minutes later: one nudge
      expect(await remindMedicine(getDb(), pp('2026-11-03', '08:30'))).toEqual(['med:c1:fluvir:2026-11-03:07:30:late']);
      expect(last()?.text).toContain('was due at 7:30 AM and is not marked as given');
      expect(await remindMedicine(getDb(), pp('2026-11-03', '08:40'))).toEqual([]);
      // and after a few hours nothing more is said
      expect(await remindMedicine(getDb(), pp('2026-11-03', '11:30'))).toEqual([]);
    });

    it('does not remind about a dose that was given, skipped, or is too soon after the last one', async () => {
      await firstDay();
      // 7:30 PM on the first day is 4.5 hours after the 3 PM dose
      expect(await remindMedicine(getDb(), pp('2026-11-02', '19:40'))).toEqual([]);
      await giveAt('Fluvir', '2026-11-03', '07:35', { slot: '07:30' });
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:40'))).toEqual([]);
      await giveAt('Pediarius', '2026-11-03', '18:05', { slot: '18:00', skipped: true });
      expect(await remindMedicine(getDb(), pp('2026-11-03', '18:10'))).toEqual([]);
    });

    it('does not message a chat that turned medicine reminders off, but still fills the inbox', async () => {
      await firstDay();
      await getDb().query(`UPDATE telegram_chats SET prefs = '{"medicine": false}'::jsonb`);
      await remindMedicine(getDb(), pp('2026-11-03', '07:40'));
      expect(sent()).toHaveLength(0);
      expect(await notes()).toHaveLength(1);
    });

    it('is quiet for a stopped course', async () => {
      await firstDay();
      await put('medCourse', { ...course, stopped: true });
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:40'))).toEqual([]);
    });

    it('says in the morning of its last day that every dose must be given, once', async () => {
      const last = { ...course, id: 'c2', drugs: [{ ...drug('Fluvir'), id: 'fluvir2', days: 1, times: ['09:00'] }], gaps: [] };
      await put('medCourse', last);
      await put('medCourse', { ...course, stopped: true });
      out.length = 0;
      expect(await remindMedicine(getDb(), pp('2026-11-03', '06:00'))).toEqual([]);
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:30'))).toEqual(['med:c2:fluvir2:2026-11-03:ends']);
      expect((await notes()).map((n) => n.kind)).toEqual(['medEnds']);
      expect(await remindMedicine(getDb(), pp('2026-11-03', '08:00'))).toEqual([]);
    });

    it('is part of the daily job, and the morning message lists the day’s doses', async () => {
      await firstDay();
      await runReminders(getDb(), pp('2026-11-03', '08:00'));
      const digest = sent().find((m) => m.text?.includes('Good morning'));
      expect(digest?.text).toContain('💊 Sok Vichea today: Fluvir 7:30 AM, 7:30 PM · Pediarius 6:00 PM (/medicine)');
      // the 7:30 dose is 30 minutes past: the daily job asks for it too (it has no later run to wait for)
      expect(sent().some((m) => m.text?.startsWith('💊 Sok Vichea: time for Fluvir'))).toBe(true);
    });
  });

  describe('the buttons', () => {
    it('logs a dose against its planned time when ✅ Given is tapped, and the reminder stops', async () => {
      await firstDay();
      await remindMedicine(getDb(), pp('2026-11-03', '07:40'));
      clock('2026-11-03', '07:44');
      await tap(button('✅ Given'));
      expect(edited()).toBe('✅ Fluvir given at 7:44 AM (Dad)');
      const logs = await loadDoses(getDb(), ['c1']);
      expect(logs.find((l) => l.day === '2026-11-03')).toMatchObject({ drugId: 'fluvir', slot: '07:30', by: 'Dad', givenAt: '2026-11-03T00:44:00.000Z' });
      expect(await remindMedicine(getDb(), pp('2026-11-03', '08:30'))).toEqual([]);
    });

    it('logs a skip when ⏭ Skip is tapped, and it does not count as a dose', async () => {
      await firstDay();
      await remindMedicine(getDb(), pp('2026-11-03', '07:40'));
      clock('2026-11-03', '07:44');
      await tap(button('⏭ Skip'));
      expect(edited()).toBe('⏭ Fluvir skipped');
      const mine = (await loadDoses(getDb(), ['c1'])).find((l) => l.day === '2026-11-03');
      expect(mine).toMatchObject({ skipped: true, slot: '07:30' });
    });

    it('refuses a dose that is too soon, says why and when, and gives it only after "Give anyway"', async () => {
      await firstDay();
      clock('2026-11-02', '22:00'); // 5 hours after the ibuprofen at 5 PM, 1 hour after the paracetamol
      await say(DAD_CHAT, '/medicine');
      await tap(`m:g:c1:2:-`);
      expect(last()?.text).toContain('⚠️ Too soon to give Pediaprofen.');
      expect(last()?.text).toContain('Pediaprofen was given at 5:00 PM. Wait until 11:00 PM.');
      expect(last()?.text).toContain('Pediacetamol was given at 9:00 PM; keep 3 h between them. Wait until Nov 3, 12:00 AM.');
      expect((await loadDoses(getDb(), ['c1'])).filter((l) => l.drugId === 'pediaprofen')).toHaveLength(1);
      await tap(button('Give anyway'));
      expect((await loadDoses(getDb(), ['c1'])).filter((l) => l.drugId === 'pediaprofen')).toHaveLength(2);
      expect(edited()).toContain('✅ Pediaprofen given at 10:00 PM (Dad)');
    });

    it('says when an as-needed medicine may be given again, after it is given', async () => {
      clock('2026-11-03', '10:00');
      await say(DAD_CHAT, '/medicine');
      await tap('m:g:c1:2:-');
      expect(edited()).toContain('Next Pediaprofen: not before 4:00 PM.');
    });

    it('answers for a medicine that is no longer on the plan', async () => {
      await tap('m:g:c1:9:-');
      expect(last()?.text).toBe('That medicine is no longer on the plan.');
      await tap('m:g:nope:0:-');
      expect(last()?.text).toBe('That medicine is no longer on the plan.');
    });
  });

  describe('/medicine', () => {
    it('shows where every medicine stands, with a button to give each one', async () => {
      await firstDay();
      clock('2026-11-03', '00:55');
      await say(DAD_CHAT, '/medicine');
      const text = last()?.text ?? '';
      expect(text).toContain('💊 Sok Vichea · Influenza A (day 2)');
      expect(text).toContain('• Fluvir (1.0 mL): 1 of 10 doses — next 7:30 AM · last given Nov 2, 3:00 PM');
      expect(text).toContain('• Pediaprofen (2.5 mL), when needed — OK to give now · last given Nov 2, 5:00 PM');
      expect(text).toContain('• Pediacetamol (As directed), when needed — not before 1:00 AM · last given Nov 2, 9:00 PM');
      expect(labels()).toEqual([
        '💊 Fluvir',
        '🕒',
        '💊 Pediarius',
        '🕒',
        '💊 Pediaprofen',
        '🕒',
        '💊 Pediacetamol',
        '🕒',
        '📅 History',
        '⚙️ Manage',
        '➕ Add prescription',
      ]);
    });

    it('says when there is nothing yet', async () => {
      await call({ method: 'DELETE', url: '/api/records/medCourse/c1', cookie: dad });
      await say(DAD_CHAT, '/medicine');
      expect(last()?.text).toBe('No medicine plan yet. Tap ➕ Add prescription, or paste the prescription here.');
      expect(labels()).toEqual(['➕ Add prescription']);
    });

    it('is for parents: a child account gets nothing', async () => {
      const m = await call({ method: 'POST', url: '/api/members', cookie: dad, body: { name: 'Kid', role: 'Child', language: 'en' } });
      await say(KID_CHAT, `/start ${new URL(m.body.invite.url).searchParams.get('start')}`);
      const r = await call({ method: 'POST', url: '/api/auth/telegram', body: { initData: initDataFor(KID_CHAT) } });
      expect(r.status).toBe(200);
      await say(KID_CHAT, '/medicine');
      expect(last()?.text).toBe(COPY.en.restricted);
      out.length = 0;
      await tap('m:g:c1:0:-', KID_CHAT);
      expect((await loadDoses(getDb(), ['c1'])).length).toBe(0);
    });

    it('is in Khmer for a Khmer account', async () => {
      await setLanguage(dad, 'km');
      await say(DAD_CHAT, '/medicine');
      expect(last()?.text).toContain('💊 Sok Vichea · Influenza A (ថ្ងៃទី');
    });
  });
});
