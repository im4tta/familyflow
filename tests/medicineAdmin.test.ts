import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { loadAllDoses, loadCourses, loadDoses, saveDose } from '../api/_lib/medicine';
import { remindMedicine } from '../api/_lib/medicineReminders';
import { upsert } from '../api/_lib/models';
import { type DoseLog, doseLogFor, instantAt, type MedCourse } from '../shared/medicine';
import { parsePrescriptionText } from '../shared/medicineParse';
import { call, connectChat, installFakeTelegram, labels, last, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;

const SUMMARY = JSON.stringify({
  patient: { name: 'Sok Vichea', prescription_date: '2026-11-02', diagnosis: 'Influenza A' },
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
const LOG = '\nMedication Log (November 2, 2026)\n * 3:00 PM: Fluvir (1.0 mL)\n * 5:00 PM: Pediaprofen (2.5 mL) + Pediarius (2.0 mL)\n';

const pp = (day: string, time: string) => instantAt(day, time);

/** The text and the buttons of the last message the bot edited. */
const edited = () => {
  const body = JSON.parse(out.filter((o) => o.method === 'editMessageText').at(-1)?.text ?? '{}');
  return { text: String(body.text ?? ''), buttons: (body.reply_markup?.inline_keyboard ?? []) as { text: string; callback_data: string }[][] };
};
const editedData = (label: string | RegExp) => {
  const found = edited()
    .buttons.flat()
    .find((b) => (typeof label === 'string' ? b.text === label : label.test(b.text)));
  if (!found)
    throw new Error(
      `No button ${label} in ${JSON.stringify(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      )}`,
    );
  return found.callback_data;
};
/** The data of a button in the last message that was sent (not edited). */
const sentData = (label: string | RegExp) => {
  const found = out
    .filter((o) => o.buttons)
    .at(-1)
    ?.buttons?.flat()
    .find((b) => (typeof label === 'string' ? b.text === label : label.test(b.text)));
  if (!found) throw new Error(`No button ${label} in ${JSON.stringify(labels())}`);
  return found.callback_data;
};

describe('managing the medicine plan from Telegram', () => {
  let uninstall = () => {};
  let dad = '';
  let course: MedCourse;

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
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
    expect((await call({ method: 'PUT', url: '/api/records/medCourse/c1', cookie: dad, body: course })).status).toBe(200);
    out.length = 0;
  });

  const drug = (name: string) => course.drugs.find((d) => d.name === name) ?? course.drugs[0];
  const giveAt = (name: string, day: string, time: string, extra: Partial<DoseLog> = {}) =>
    saveDose(getDb(), doseLogFor(course, drug(name), pp(day, time), { id: `${name}-${day}-${time}`, by: 'Dad', ...extra }), 'Kosal');
  /** What the family wrote down on 2 November. */
  const firstDay = async () => {
    await giveAt('Pediacetamol', '2026-11-02', '12:40');
    await giveAt('Fluvir', '2026-11-02', '15:00', { dose: '1.0 mL' });
    await giveAt('Pediaprofen', '2026-11-02', '17:00', { dose: '2.5 mL' });
    await giveAt('Pediarius', '2026-11-02', '17:00', { dose: '2.0 mL' });
    await giveAt('Pediacetamol', '2026-11-02', '21:00');
  };
  const clock = (day: string, time: string) => vi.useFakeTimers({ toFake: ['Date'] }) && vi.setSystemTime(pp(day, time));
  const courseNow = async () => (await loadCourses(getDb())).find((c) => c.id === 'c1');

  describe('the dose history', () => {
    it('lists every dose of yesterday, 2 November, with its day, count, amount and who gave it', async () => {
      await firstDay();
      await giveAt('Pediaprofen', '2026-11-03', '02:00', { dose: '2.5 mL' });
      clock('2026-11-03', '07:00');
      await say(DAD_CHAT, '/medicine');
      await tap(sentData('📅 History'));
      const { text, buttons } = edited();
      expect(text).toContain('📅 Dose history');
      expect(text).toContain('Today · Nov 3 · 1 dose');
      expect(text).toContain('Yesterday · Nov 2 · 5 doses');
      for (const row of [
        '12:40 PM · Pediacetamol · As directed · by Dad',
        '3:00 PM · Fluvir · 1.0 mL · by Dad',
        '5:00 PM · Pediaprofen · 2.5 mL · by Dad',
        '5:00 PM · Pediarius · 2.0 mL · by Dad',
        '9:00 PM · Pediacetamol · As directed · by Dad',
        '2:00 AM · Pediaprofen · 2.5 mL · by Dad',
      ])
        expect(text).toContain(row);
      expect(buttons.flat().map((b) => b.text)).toEqual(['Today (1)', 'Yesterday (5)', '← Back']);
    });

    it('flags a dose that was given sooner than the plan allows, in words', async () => {
      await firstDay();
      await giveAt('Fluvir', '2026-11-02', '17:30'); // two and a half hours after the 3 PM one
      clock('2026-11-03', '07:00');
      await tap('m:d:2026-11-02');
      expect(edited().text).toContain('5:30 PM · Fluvir · 1.0 mL · by Dad\n   ⚠️ Given sooner than the plan allows. Fluvir was given at 3:00 PM.');
      expect(edited().text.match(/⚠️/g)).toHaveLength(1);
      await setLanguage(dad, 'km');
      await tap('m:d:2026-11-02');
      expect(edited().text).toContain('⚠️ បានឲ្យឆាប់ជាងផែនការអនុញ្ញាត។');
    });

    it('opens one day, with a button for each dose in the order given', async () => {
      await firstDay();
      clock('2026-11-03', '07:00');
      await tap('m:d:2026-11-02');
      expect(edited().text).toContain('Yesterday · Nov 2 · 5 doses');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(['12:40 PM · Pediacetamol', '3:00 PM · Fluvir', '5:00 PM · Pediaprofen', '5:00 PM · Pediarius', '9:00 PM · Pediacetamol', '← Back']);
      await tap('m:d:2026-10-01');
      expect(edited().text).toContain('No doses on that day.');
    });

    it('says when nothing has been written down', async () => {
      await tap('m:h');
      expect(edited().text).toContain('No doses have been written down yet.');
    });

    it('shows one dose in full and offers to change or remove it', async () => {
      await firstDay();
      clock('2026-11-03', '07:00');
      await tap('m:v:Fluvir-2026-11-02-15:00');
      const { text, buttons } = edited();
      expect(text).toContain('💊 Fluvir');
      expect(text).toContain('When: Yesterday · Nov 2 · 3:00 PM');
      expect(text).toContain('For: Sok Vichea');
      expect(text).toContain('Amount: 1.0 mL');
      expect(text).toContain('By: Dad');
      expect(buttons.flat().map((b) => b.text)).toEqual(['🕒 Change time', '💊 Change amount', '📝 Note', '🗑 Remove', '← Back']);
    });

    it('changes the time of a dose, keeping its day, and warns when that breaks a rule without refusing', async () => {
      await firstDay();
      clock('2026-11-03', '07:00');
      await tap('m:xt:Pediaprofen-2026-11-02-17:00');
      expect(last()?.text).toContain('Send the new time');
      await say(DAD_CHAT, 'nonsense');
      expect(last()?.text).toContain('I could not read that time');
      await say(DAD_CHAT, '9:30 PM'); // half an hour after the 9 PM paracetamol: the 3-hour rule
      expect(last()?.text).toContain('✅ Saved.');
      expect(last()?.text).toContain('⚠️ Pediacetamol was given at 9:00 PM; keep 3 h between them.');
      const moved = (await loadDoses(getDb(), ['c1'])).find((l) => l.id === 'Pediaprofen-2026-11-02-17:00');
      expect(moved).toMatchObject({ givenAt: pp('2026-11-02', '21:30').toISOString(), day: '2026-11-02' });
    });

    it('moves a dose to another day when the day is typed, and refuses a time that has not come', async () => {
      await firstDay();
      clock('2026-11-03', '07:00');
      await tap('m:xt:Fluvir-2026-11-02-15:00');
      await say(DAD_CHAT, '3 Nov 9 PM');
      expect(last()?.text).toContain('That time has not come yet');
      await say(DAD_CHAT, '3 Nov 6:30 AM');
      expect((await loadDoses(getDb(), ['c1'])).find((l) => l.id === 'Fluvir-2026-11-02-15:00')).toMatchObject({
        day: '2026-11-03',
        givenAt: pp('2026-11-03', '06:30').toISOString(),
      });
    });

    it('changes and clears the amount and the note', async () => {
      await firstDay();
      await tap('m:xa:Fluvir-2026-11-02-15:00');
      await say(DAD_CHAT, '1.5 mL');
      expect((await loadDoses(getDb(), ['c1'])).find((l) => l.id === 'Fluvir-2026-11-02-15:00')?.dose).toBe('1.5 mL');
      await tap('m:xn:Fluvir-2026-11-02-15:00');
      await say(DAD_CHAT, 'with milk');
      expect((await loadDoses(getDb(), ['c1'])).find((l) => l.id === 'Fluvir-2026-11-02-15:00')?.note).toBe('with milk');
      expect(last()?.text).toContain('Note: with milk');
      await tap('m:xa:Fluvir-2026-11-02-15:00');
      await say(DAD_CHAT, '-');
      expect((await loadDoses(getDb(), ['c1'])).find((l) => l.id === 'Fluvir-2026-11-02-15:00')?.dose).toBeNull();
    });

    it('removes a dose only after asking, and the day shows one fewer', async () => {
      await firstDay();
      await tap('m:xr:Pediacetamol-2026-11-02-12:40');
      expect(edited().text).toContain('Remove Pediacetamol at Nov 2, 12:40 PM?');
      expect(await loadAllDoses(getDb())).toHaveLength(5);
      await tap(editedData('✖ Keep it'));
      expect(edited().text).toContain('💊 Pediacetamol');
      await tap('m:xr:Pediacetamol-2026-11-02-12:40');
      await tap(editedData('🗑 Remove it'));
      expect(await loadAllDoses(getDb())).toHaveLength(4);
      expect(last()?.text).toBe('🗑 Removed.');
      await tap('m:v:Pediacetamol-2026-11-02-12:40');
      expect(edited().text).toBe('That dose is no longer there.');
    });

    it('is in Khmer for a Khmer account', async () => {
      await firstDay();
      await setLanguage(dad, 'km');
      clock('2026-11-03', '07:00');
      await tap('m:h');
      expect(edited().text).toContain('📅 ប្រវត្តិការឲ្យថ្នាំ');
      expect(edited().text).toContain('ម្សិលមិញ');
      expect(edited().text).toContain('5 លើក');
      expect(edited().text).toContain('ដោយ Dad');
      await tap('m:v:Fluvir-2026-11-02-15:00');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(['🕒 ប្តូរម៉ោង', '💊 ប្តូរបរិមាណ', '📝 ចំណាំ', '🗑 លុប', '← ត្រឡប់ក្រោយ']);
    });
  });

  describe('a dose that was given earlier', () => {
    it('asks when and how much, and writes it down with the usual amount', async () => {
      clock('2026-11-03', '00:55');
      await say(DAD_CHAT, '/medicine');
      await tap(sentData('🕒'));
      expect(last()?.text).toContain('When was Fluvir given?');
      await say(DAD_CHAT, '6 PM'); // not yet today, so yesterday evening
      expect(last()?.text).toContain('How much Fluvir was given?');
      await tap(sentData(/^Usual:/));
      const [written] = await loadDoses(getDb(), ['c1']);
      expect(written).toMatchObject({ drugId: 'fluvir', day: '2026-11-02', givenAt: pp('2026-11-02', '18:00').toISOString(), dose: '1.0 mL', by: 'Dad' });
      expect(out.some((o) => o.text?.includes('✅ Fluvir written down for Yesterday, 6:00 PM (1.0 mL)'))).toBe(true);
    });

    it('takes a typed amount, and "Just now" for the time', async () => {
      clock('2026-11-03', '10:00');
      await tap('m:l:c1:2');
      await tap(sentData('Just now'));
      await say(DAD_CHAT, '2 mL');
      const [written] = await loadDoses(getDb(), ['c1']);
      expect(written).toMatchObject({ drugId: 'pediaprofen', dose: '2 mL', givenAt: pp('2026-11-03', '10:00').toISOString() });
      expect(out.some((o) => o.text?.includes('Next Pediaprofen: not before 4:00 PM.'))).toBe(true);
    });

    it('fills in the plan amount when none is given, and none for "as directed"', async () => {
      clock('2026-11-03', '10:00');
      await tap('m:l:c1:2');
      await say(DAD_CHAT, '9:30');
      await tap(sentData('No amount'));
      expect((await loadDoses(getDb(), ['c1']))[0].dose).toBe('2.5 mL');
      await tap('m:l:c1:3');
      await say(DAD_CHAT, '8:00');
      expect(labels()).toEqual(['No amount', '✖ Cancel']);
      await tap(sentData('No amount'));
      expect((await loadDoses(getDb(), ['c1'])).find((l) => l.drugId === 'pediacetamol')?.dose).toBeUndefined();
    });

    it('offers the amount given last for a medicine that is only "as directed", and writes it down', async () => {
      clock('2026-11-03', '10:00');
      await tap('m:l:c1:3');
      await say(DAD_CHAT, '8:00');
      await say(DAD_CHAT, '2.5ml');
      await tap('m:l:c1:3');
      await say(DAD_CHAT, 'yesterday 6 PM');
      expect(labels()).toEqual(['Usual: 2.5 mL', 'No amount', '✖ Cancel']);
      await tap(sentData('Usual: 2.5 mL'));
      const written = (await loadDoses(getDb(), ['c1'])).filter((l) => l.drugId === 'pediacetamol');
      expect(written.map((l) => l.dose)).toEqual(['2.5 mL', '2.5 mL']);
    });

    it('says when it is too soon and writes it down only after "Write it down anyway"', async () => {
      await firstDay();
      clock('2026-11-03', '10:00');
      await tap('m:l:c1:2');
      await say(DAD_CHAT, 'yesterday 6 PM'); // one hour after the 5 PM ibuprofen
      await tap(sentData('No amount'));
      expect(last()?.text).toContain('⚠️ Too soon to give Pediaprofen.');
      expect((await loadDoses(getDb(), ['c1'])).filter((l) => l.drugId === 'pediaprofen')).toHaveLength(1);
      await tap(sentData('Write it down anyway'));
      expect((await loadDoses(getDb(), ['c1'])).filter((l) => l.drugId === 'pediaprofen')).toHaveLength(2);
    });

    it('refuses a time that has not come, and can be cancelled', async () => {
      clock('2026-11-03', '10:00');
      await tap('m:l:c1:0');
      await say(DAD_CHAT, 'today 11:30 PM');
      expect(last()?.text).toContain('That time has not come yet');
      await tap(sentData('✖ Cancel'));
      expect(edited().text).toBe('Cancelled. Nothing was changed.');
      await say(DAD_CHAT, '9:00');
      expect(await loadDoses(getDb(), ['c1'])).toHaveLength(0);
    });

    it('does not answer an old question', async () => {
      await tap('m:l:c1:0');
      await tap('m:k:zzzzzz:now');
      expect(last()?.text).toBe('That question is old. Start again from /medicine.');
    });
  });

  describe('managing a plan', () => {
    it('shows the plan with every way to change it, and the rules between medicines', async () => {
      await firstDay();
      clock('2026-11-03', '07:00');
      await tap('m:c');
      const { text, buttons } = edited();
      expect(text).toContain('⚙️ Sok Vichea · Influenza A — current');
      expect(text).toContain('Prescribed 2026-11-02');
      expect(text).toContain('🌡 Not linked to an illness');
      expect(text).toContain('• Fluvir (1.0 mL) — 7:30 AM, 7:30 PM · 5 days');
      expect(text).toContain('• Pediaprofen (2.5 mL) — when needed · 3 days');
      expect(text).toContain('⏱ Pediaprofen and Pediacetamol: at least 3 h apart');
      expect(buttons.flat().map((b) => b.text)).toEqual([
        '✏️ Fluvir',
        '✏️ Pediarius',
        '✏️ Pediaprofen',
        '✏️ Pediacetamol',
        '🌡 Illness',
        '⏱ Gaps',
        '⏹ Stop the plan',
        '🗑 Delete the plan',
        '← Back',
      ]);
    });

    it('stops a plan (its reminders stop), and resumes it', async () => {
      await firstDay();
      clock('2026-11-03', '07:40');
      await tap('m:cs:c1');
      expect(edited().text).toContain('⏹ Stopped.');
      expect((await courseNow())?.stopped).toBe(true);
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:40'))).toEqual([]);
      await say(DAD_CHAT, '/medicine');
      expect(last()?.text).toContain('No medicine plan is current right now.');
      await tap('m:cr:c1');
      expect(edited().text).toContain('▶️ The plan is current again.');
      expect((await courseNow())?.stopped).toBeNull();
      expect(await remindMedicine(getDb(), pp('2026-11-03', '07:40'))).toEqual(['med:c1:fluvir:2026-11-03:07:30:due']);
    });

    it('deletes a plan and its doses, only after asking', async () => {
      await firstDay();
      await tap('m:cd:c1');
      expect(edited().text).toContain('Delete the whole plan for Sok Vichea and its 5 written-down doses?');
      await tap(editedData('✖ Keep it'));
      expect(await courseNow()).toBeDefined();
      await tap('m:cd:c1');
      await tap(editedData('🗑 Delete it'));
      expect(await courseNow()).toBeUndefined();
      expect(await loadAllDoses(getDb())).toHaveLength(0);
      expect(last()?.text).toBe('No medicine plan yet. Tap ➕ Add prescription, or paste the prescription here.');
    });

    it('links the plan to an illness in Health, adds one from the diagnosis, or unlinks', async () => {
      await upsert(getDb(), 'health', {
        id: 'flu-a',
        type: 'Illness',
        title: 'Flu A',
        date: '2026-11-02',
        status: 'Active',
        memberId: 'vichea',
        medications: [],
      });
      await tap('m:ci:c1');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(['Not linked to an illness', 'Flu A · 2026-11-02', '➕ Add "Influenza A" to Health', '← Back']);
      await tap(editedData('Flu A · 2026-11-02'));
      expect(edited().text).toContain('🌡 Linked to Flu A.');
      expect(edited().text).toContain('🌡 Illness: Flu A');
      expect((await courseNow())?.illnessId).toBe('flu-a');
      // the plan on /medicine says which illness it is for
      clock('2026-11-03', '07:00');
      await say(DAD_CHAT, '/medicine');
      expect(last()?.text).toContain('💊 Sok Vichea · Influenza A (day 2) · 🌡 Flu A');

      await tap('m:ci:c1');
      await tap(editedData('➕ Add "Influenza A" to Health'));
      expect(edited().text).toContain('🌡 Added "Influenza A" to Health and linked it.');
      const added = (await getDb().query(`SELECT id, title, type, status, date, memberid FROM health_records WHERE title = 'Influenza A'`))[0];
      expect(added).toMatchObject({ type: 'Illness', status: 'Active', date: '2026-11-02', memberid: 'vichea' });
      expect((await courseNow())?.illnessId).toBe(added.id);

      await tap('m:ci:c1');
      await tap(editedData('Not linked to an illness'));
      expect(edited().text).toContain('🌡 No longer linked to an illness.');
      expect((await courseNow())?.illnessId).toBeNull();
    });

    it('changes the dose, the times, the days and the hours between doses of a medicine', async () => {
      await tap('m:e:c1:0');
      expect(edited().text).toContain('💊 Fluvir (Oseltamivir)');
      expect(edited().text).toContain('Times: 7:30 AM, 7:30 PM');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(['✏️ Dose', '🕒 Times', '📆 Days', '⏱ Hours between doses', '🗑 Remove medicine', '← Back']);

      await tap('m:ed:c1:0');
      await say(DAD_CHAT, '1.5 mL');
      expect(last()?.text).toContain('✅ Fluvir changed.');
      expect((await courseNow())?.drugs[0].dose).toBe('1.5 mL');

      await tap('m:et:c1:0');
      await say(DAD_CHAT, 'soon');
      expect(last()?.text).toContain('I could not read those times');
      await say(DAD_CHAT, '8:00 PM, 08:00');
      expect((await courseNow())?.drugs[0].times).toEqual(['08:00', '20:00']);

      await tap('m:ey:c1:0');
      await say(DAD_CHAT, 'many');
      expect(last()?.text).toContain('whole number of days');
      await say(DAD_CHAT, '7');
      expect((await courseNow())?.drugs[0].days).toBe(7);

      await tap('m:eg:c1:0');
      await say(DAD_CHAT, '8');
      expect((await courseNow())?.drugs[0].minGapHours).toBe(8);
      expect(last()?.text).toContain('At least 8 h between doses');
      await tap('m:eg:c1:0');
      await say(DAD_CHAT, '-');
      expect((await courseNow())?.drugs[0].minGapHours).toBeNull();
    });

    it('takes a medicine off with its doses and its rules, but never the last one', async () => {
      await firstDay();
      await tap('m:er:c1:3');
      expect(edited().text).toContain('Remove Pediacetamol from the plan and its 2 written-down doses?');
      await tap(editedData('🗑 Delete it'));
      expect(edited().text).toContain('🗑 Pediacetamol removed from the plan.');
      const now = await courseNow();
      expect(now?.drugs.map((d) => d.name)).toEqual(['Fluvir', 'Pediarius', 'Pediaprofen']);
      expect(now?.gaps).toEqual([]);
      expect((await loadAllDoses(getDb())).some((l) => l.drugId === 'pediacetamol')).toBe(false);

      await expect(
        (async () => {
          const only = { ...(now as MedCourse), drugs: [(now as MedCourse).drugs[0]], gaps: [] };
          await call({ method: 'PUT', url: '/api/records/medCourse/c1', cookie: dad, body: only });
          await tap('m:er:c1:0');
          return edited().text;
        })(),
      ).resolves.toContain('A plan needs at least one medicine.');
    });

    it('changes and removes the rules about the hours between two medicines, and adds one', async () => {
      await tap('m:q:c1');
      expect(edited().text).toContain('⏱ Time between two different medicines');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(['Pediaprofen ↔ Pediacetamol · 3 h', '➕ Add a rule', '← Back']);
      await tap('m:qe:c1:0');
      expect(last()?.text).toContain('The fewest hours between Pediaprofen and Pediacetamol?');
      await say(DAD_CHAT, 'x');
      expect(last()?.text).toContain('Send a number of hours');
      await say(DAD_CHAT, '4');
      expect((await courseNow())?.gaps).toEqual([{ a: 'pediaprofen', b: 'pediacetamol', hours: 4 }]);
      expect(last()?.text).toContain('✅ Pediaprofen and Pediacetamol: at least 4 h apart.');
      await tap('m:qe:c1:0');
      await say(DAD_CHAT, '0');
      expect((await courseNow())?.gaps).toEqual([]);
      expect(last()?.text).toContain('The rule for Pediaprofen and Pediacetamol is removed.');
      expect(last()?.text).toContain('No rules yet');

      await tap('m:qa:c1');
      expect(edited().text).toBe('First medicine:');
      await tap(editedData('Fluvir'));
      expect(edited().text).toBe('Second medicine:');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(['Pediarius', 'Pediaprofen', 'Pediacetamol', '✖ Cancel']);
      await tap(editedData('Pediaprofen'));
      expect(edited().text).toContain('The fewest hours between Fluvir and Pediaprofen?');
      await say(DAD_CHAT, '2');
      expect((await courseNow())?.gaps).toEqual([{ a: 'fluvir', b: 'pediaprofen', hours: 2 }]);
    });

    it('is in Khmer for a Khmer account', async () => {
      await setLanguage(dad, 'km');
      await tap('m:c');
      expect(edited().text).toContain('កំពុងប្រើ');
      expect(edited().text).toContain('វេជ្ជបញ្ជាថ្ងៃ 2026-11-02');
      expect(
        edited()
          .buttons.flat()
          .map((b) => b.text),
      ).toEqual(expect.arrayContaining(['🌡 ជំងឺ', '⏱ ចន្លោះពេល', '⏹ បញ្ឈប់ផែនការ', '🗑 លុបផែនការ', '← ត្រឡប់ក្រោយ']));
      await tap('m:cd:c1');
      expect(edited().text).toContain('លុបផែនការទាំងមូលរបស់ Sok Vichea');
    });
  });

  describe('adding a prescription', () => {
    beforeEach(async () => {
      await call({ method: 'DELETE', url: '/api/records/medCourse/c1', cookie: dad });
      out.length = 0;
    });

    it('reads a pasted summary, shows it for checking, and saves the plan, the illness and the doses already given', async () => {
      clock('2026-11-03', '07:00');
      await say(DAD_CHAT, '/medicine');
      await tap(sentData('➕ Add prescription'));
      expect(edited().text).toContain('Paste the prescription here');
      await say(DAD_CHAT, `Patient & Prescription Summary Data\n${SUMMARY}${RULES}${LOG}`);
      const review = last()?.text ?? '';
      expect(review).toContain('📝 Check this prescription');
      expect(review).toContain('For: Sok Vichea');
      expect(review).toContain('Illness: Influenza A');
      expect(review).toContain('🌡 Will be added to Health as an illness: Influenza A');
      expect(review).toContain('First day: 2026-11-02');
      expect(review).toContain('• Fluvir — 1.0 mL · 7:30 AM, 7:30 PM · 5 days');
      expect(review).toContain('• Pediaprofen — 2.5 mL · when needed · 3 days');
      expect(review).toContain('⏱ Pediaprofen and Pediacetamol: at least 3 h apart');
      expect(review).toContain('Doses already given in the text: 3');
      expect(labels()).toEqual(['✅ Save the plan', '✖ Cancel']);
      expect(await loadCourses(getDb())).toHaveLength(0);

      await tap(sentData('✅ Save the plan'));
      const [saved] = await loadCourses(getDb());
      expect(saved).toMatchObject({ memberId: 'vichea', diagnosis: 'Influenza A', prescribedOn: '2026-11-02', startOn: '2026-11-02' });
      expect(saved.drugs.map((d) => d.name)).toEqual(['Fluvir', 'Pediarius', 'Pediaprofen', 'Pediacetamol']);
      const illness = (await getDb().query(`SELECT id, title, memberid FROM health_records WHERE type = 'Illness'`))[0];
      expect(illness).toMatchObject({ title: 'Influenza A', memberid: 'vichea' });
      expect(saved.illnessId).toBe(illness.id);
      const doses = await loadDoses(getDb(), [saved.id]);
      expect(doses.map((d) => [d.drugId, d.dose, d.by]).sort()).toEqual([
        ['fluvir', '1.0 mL', 'Dad'],
        ['pediaprofen', '2.5 mL', 'Dad'],
        ['pediarius', '2.0 mL', 'Dad'],
      ]);
      expect(edited().text).toContain('✅ Saved the plan for Sok Vichea: 4 medicines, 3 doses written down.');
      expect(edited().text).toContain('🌡 Added "Influenza A" to Health and linked it.');
      // the plan is shown at once, ready to give from
      expect(last()?.text).toContain('💊 Sok Vichea · Influenza A (day 2) · 🌡 Influenza A');
    });

    it('links to the illness already in Health instead of adding another', async () => {
      await upsert(getDb(), 'health', {
        id: 'flu-a',
        type: 'Illness',
        title: 'Flu A',
        date: '2026-11-02',
        status: 'Active',
        memberId: 'vichea',
        medications: [],
      });
      await say(DAD_CHAT, `${SUMMARY}${RULES}`);
      expect(last()?.text).toContain('🌡 Will be linked to Flu A (2026-11-02) in Health');
      await tap(sentData('✅ Save the plan'));
      expect((await loadCourses(getDb()))[0].illnessId).toBe('flu-a');
      expect((await getDb().query(`SELECT id FROM health_records WHERE type = 'Illness'`)).length).toBe(1);
    });

    it('takes a pasted summary on its own, without pressing Add, and needs no AI for it', async () => {
      await say(DAD_CHAT, `${SUMMARY}${RULES}`);
      expect(last()?.text).toContain('📝 Check this prescription');
      expect(labels()).toEqual(['✅ Save the plan', '✖ Cancel']);
    });

    it('asks whom it is for when the name does not match, and a dose the prescription does not say', async () => {
      await getDb().query(
        `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('mia', 'Mia (Sister)', 'Child', '', '', 'Full', '')`,
      );
      const text = JSON.stringify({
        patient: { name: 'Someone Else', prescription_date: '2026-11-02', diagnosis: 'Cough' },
        medications: [{ name: 'COFERB', frequency: 'Twice daily', total_days: 5, type: 'Scheduled' }],
      });
      await say(DAD_CHAT, `${text}\n(this is a prescription summary that has to be long enough to be taken as one)`);
      expect(last()?.text).toBe('Who is it for?');
      expect(labels()).toEqual(expect.arrayContaining(['Mia', 'Sok Vichea', '✖ Cancel']));
      await tap(sentData('Mia'));
      expect(last()?.text).toContain('does not say how much Coferb to give each time');
      await say(DAD_CHAT, '5 mL');
      const review = last()?.text ?? '';
      expect(review).toContain('For: Mia');
      expect(review).toContain('• Coferb — 5 mL · 7:30 AM, 7:30 PM · 5 days');
      // the dose has been answered, so it is no longer something to check
      expect(review).not.toContain('the dose is not written');
      await tap(sentData('✅ Save the plan'));
      expect((await loadCourses(getDb()))[0]).toMatchObject({ memberId: 'mia', drugs: [expect.objectContaining({ name: 'Coferb', dose: '5 mL' })] });
    });

    it('warns when the same prescription is already saved, but still lets it be saved', async () => {
      await say(DAD_CHAT, `${SUMMARY}${RULES}`);
      await tap(sentData('✅ Save the plan'));
      out.length = 0;
      await say(DAD_CHAT, `${SUMMARY}${RULES}`);
      expect(last()?.text).toContain('A plan for the same medicines from 2026-11-02 is already saved. Saving adds a second one.');
    });

    it('says what is needed to read a photo or free words when there is no AI, and can be cancelled', async () => {
      await tap('m:a');
      await say(DAD_CHAT, 'Fluvir one ml twice a day for five days');
      expect(last()?.text).toContain('needs GEMINI_API_KEY');
      await say(DAD_CHAT, '');
      await tap(sentData('✖ Cancel'));
      expect(edited().text).toBe('Cancelled. Nothing was changed.');
      expect(await loadCourses(getDb())).toHaveLength(0);
    });

    it('reads a .txt file sent while it waits for the prescription', async () => {
      await tap('m:a');
      const original = globalThis.fetch;
      globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'docs/rx.txt' } });
        if (url.includes('/file/bot')) return new Response(`${SUMMARY}${RULES}`);
        return original(input, init);
      }) as typeof fetch;
      try {
        const { webhook } = await import('./fakeTelegram');
        await webhook({
          update_id: 990001,
          message: {
            message_id: 5,
            date: 0,
            chat: { id: DAD_CHAT, type: 'private', first_name: 'Tester' },
            document: { file_id: 'F1', file_name: 'rx.txt', mime_type: 'text/plain', file_size: 900 },
          },
        });
      } finally {
        globalThis.fetch = original;
      }
      expect(last()?.text).toContain('📝 Check this prescription');
    });

    it('is in Khmer for a Khmer account', async () => {
      await setLanguage(dad, 'km');
      await say(DAD_CHAT, `${SUMMARY}${RULES}${LOG}`);
      const review = last()?.text ?? '';
      expect(review).toContain('📝 សូមពិនិត្យវេជ្ជបញ្ជានេះ');
      expect(review).toContain('សម្រាប់៖ Sok Vichea');
      expect(review).toContain('🌡 នឹងបន្ថែមទៅសុខភាពជាជំងឺ៖ Influenza A');
      expect(review).toContain('ការឲ្យថ្នាំដែលមានក្នុងអត្ថបទរួចហើយ៖ 3 លើក');
      expect(labels()).toEqual(['✅ រក្សាទុកផែនការ', '✖ បោះបង់']);
    });
  });

  describe('the menu', () => {
    it('has a 💊 Medicine key that opens the plan, in either language', async () => {
      await say(DAD_CHAT, '💊 Medicine');
      expect(last()?.text).toContain('💊 Sok Vichea · Influenza A');
      await say(DAD_CHAT, '💊 ថ្នាំ');
      expect(last()?.text).toContain('💊 Sok Vichea · Influenza A');
    });

    it('is not for a typed answer to leave the screen stuck: a command starts afresh', async () => {
      await tap('m:l:c1:0');
      await say(DAD_CHAT, '/medicine');
      await say(DAD_CHAT, '7 AM');
      expect(await loadDoses(getDb(), ['c1'])).toHaveLength(0);
    });
  });
});
