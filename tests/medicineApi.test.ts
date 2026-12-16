import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { giveDose, loadCourses, loadDoses, resolveDrug } from '../api/_lib/medicine';
import { type DoseLog, instantAt, type MedCourse } from '../shared/medicine';
import { parsePrescriptionText } from '../shared/medicineParse';
import { call, installFakeTelegram, login, resetFakeTelegram } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const SUMMARY = JSON.stringify({
  patient: { name: 'SOK VICHEA', age: '1Y 6M', gender: 'Male', diagnosis: 'Influenza A', prescription_date: '2026-11-02' },
  medications: [
    { name: 'FLUVIR (Oseltamivir)', dose: '1.0 mL', frequency: 'Twice daily (every 12 hours)', total_days: 5, type: 'Scheduled Antiviral' },
    {
      name: 'PEDIAPROFEN (Ibuprofen)',
      dose: '2.5 mL',
      frequency: 'Every 6 to 8 hours as needed (Max 3 doses/day)',
      total_days: 3,
      min_interval_same_drug: '6 hours',
      type: 'As-needed Fever Reducer',
    },
    {
      name: 'PEDIACETAMOL (Paracetamol)',
      dose: 'As directed',
      frequency: 'Every 4 to 6 hours as needed',
      total_days: 3,
      min_interval_same_drug: '4 to 6 hours',
      type: 'As-needed',
    },
  ],
});
const RULES = '\nBetween alternating Pediaprofen and Pediacetamol: Minimum 3 hours apart.\n';

const pp = (day: string, time: string) => instantAt(day, time);

describe('medicine courses', () => {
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
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    dad = await login('Kosal', 'correct-horse-1');
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth) VALUES ('vichea', 'Sok Vichea (Baby)', 'Child', '', '', 'Full', '', '2025-05-02')`,
    );
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('sophea', 'Sophea', 'Child', '', '', 'Full', '')`,
    );
  });

  const put = (collection: string, body: { id: string } & Record<string, unknown>, cookie = dad) =>
    call({ method: 'PUT', url: `/api/records/${collection}/${body.id}`, cookie, body });
  const parse = (body: object, cookie = dad) => call({ method: 'POST', url: '/api/medicine/parse', cookie, body });

  /** The course the pasted summary makes, saved for Vichea. */
  const saveCourse = async (): Promise<MedCourse> => {
    const draft = parsePrescriptionText(SUMMARY + RULES, '2026-11-02');
    if (!draft) throw new Error('the summary should parse');
    const course: MedCourse = {
      id: 'c1',
      memberId: 'vichea',
      patientName: draft.patient.name,
      diagnosis: draft.diagnosis,
      prescribedOn: '2026-11-02',
      startOn: '2026-11-02',
      drugs: draft.drugs,
      gaps: draft.gaps,
    };
    expect((await put('medCourse', course)).status).toBe(200);
    return course;
  };

  describe('the records', () => {
    it('keeps a course and its doses, and refuses nonsense', async () => {
      const course = await saveCourse();
      const dose: DoseLog = {
        id: 'd1',
        memberId: 'vichea',
        courseId: 'c1',
        drugId: course.drugs[0].id,
        givenAt: '2026-11-02T08:00:00.000Z',
        day: '2026-11-02',
      };
      expect((await put('doseLog', dose)).status).toBe(200);
      const got = (await call({ url: '/api/records?c=medCourse,doseLog', cookie: dad })).body;
      expect(got.medCourse).toMatchObject([{ id: 'c1', memberId: 'vichea', diagnosis: 'Influenza A' }]);
      expect(got.doseLog).toMatchObject([{ id: 'd1', day: '2026-11-02' }]);
      // a dose on the wrong day, a course for nobody, a gap between drugs that are not in it
      expect((await put('doseLog', { ...dose, id: 'd2', day: '2026-11-05' })).status).toBe(400);
      expect((await put('medCourse', { ...course, id: 'c2', memberId: 'nobody' })).status).toBe(400);
      expect((await put('medCourse', { ...course, id: 'c3', gaps: [{ a: 'x', b: 'y', hours: 3 }] })).status).toBe(400);
    });

    it('is for parents: a signed-out visitor is refused', async () => {
      expect((await call({ url: '/api/records?c=medCourse' })).status).toBe(401);
    });
  });

  describe('reading a prescription', () => {
    it('reads a pasted summary without the AI and says who it seems to be for', async () => {
      const r = await parse({ text: SUMMARY + RULES });
      expect(r.status).toBe(200);
      expect(r.body.source).toBe('paste');
      expect(r.body.memberId).toBe('vichea');
      expect(r.body.draft.drugs.map((d: { name: string }) => d.name)).toEqual(['Fluvir', 'Pediaprofen', 'Pediacetamol']);
      expect(r.body.draft.gaps).toHaveLength(1);
      expect(r.body.draft.warnings).toEqual([]);
    });

    it('needs the AI for anything that is not a pasted summary, and says so when none is set up', async () => {
      const r = await parse({ text: 'Fluvir 1 mL twice a day for 5 days' });
      expect(r.status).toBe(503);
      expect(r.body.code).toBe('no_ai');
    });

    it('asks for something to read, and checks a photo is what it says it is', async () => {
      expect((await parse({})).status).toBe(400);
      const fake = Buffer.from('not a photo at all').toString('base64');
      const r = await parse({ images: [{ mediaType: 'image/jpeg', data: fake }] });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('bad_media');
    });

    it('is for parents', async () => {
      expect((await call({ method: 'POST', url: '/api/medicine/parse', body: { text: SUMMARY } })).status).toBe(401);
    });
  });

  describe('giving a dose from the bot or the assistant', () => {
    it('logs a dose against the planned time it answers, and remembers who gave it', async () => {
      await saveCourse();
      const fluvir = (await loadCourses(getDb()))[0].drugs[0];
      const r = await giveDose(getDb(), { courseId: 'c1', drugId: fluvir.id, by: 'Kosal', at: pp('2026-11-03', '07:40') });
      expect(r.status).toBe('logged');
      const [log] = await loadDoses(getDb(), ['c1']);
      expect(log).toMatchObject({ drugId: fluvir.id, by: 'Kosal', slot: '07:30', day: '2026-11-03', givenAt: '2026-11-03T00:40:00.000Z' });
    });

    it('refuses a dose that is too soon, says when it may be given, and logs it only when told to', async () => {
      const course = await saveCourse();
      const [, profen, paracetamol] = course.drugs;
      expect((await giveDose(getDb(), { courseId: 'c1', drugId: profen.id, by: 'Kosal', at: pp('2026-11-02', '17:00') })).status).toBe('logged');
      // 4 hours later: the same drug needs 6
      const tooSoon = await giveDose(getDb(), { courseId: 'c1', drugId: profen.id, by: 'Kosal', at: pp('2026-11-02', '21:00') });
      expect(tooSoon).toMatchObject({ status: 'blocked', okFrom: pp('2026-11-02', '23:00') });
      // the other fever reducer is only 1 hour after it: 3 hours apart is the rule
      const pair = await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-02', '18:00') });
      expect(pair).toMatchObject({ status: 'blocked', okFrom: pp('2026-11-02', '20:00') });
      expect((await loadDoses(getDb(), ['c1'])).length).toBe(1);

      const forced = await giveDose(getDb(), { courseId: 'c1', drugId: profen.id, by: 'Kosal', at: pp('2026-11-02', '21:00'), force: true });
      expect(forced.status).toBe('logged');
      if (forced.status === 'logged') expect(forced.overridden.map((b) => b.kind)).toEqual(['gap']);
      expect((await loadDoses(getDb(), ['c1'])).length).toBe(2);
    });

    it('writes the amount down with the dose: the plan’s own, or the one said, and none when the plan has no amount', async () => {
      const course = await saveCourse();
      const [fluvir, profen, paracetamol] = course.drugs;
      await giveDose(getDb(), { courseId: 'c1', drugId: fluvir.id, by: 'Kosal', at: pp('2026-11-03', '07:40') });
      await giveDose(getDb(), { courseId: 'c1', drugId: profen.id, by: 'Kosal', at: pp('2026-11-03', '08:00'), dose: ' 2.4 mL ' });
      // "as directed" is not an amount: nothing is made up
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-03', '12:00') });
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-03', '17:00'), dose: '2.5 mL' });
      const logs = await loadDoses(getDb(), ['c1']);
      expect(logs.map((l) => [l.drugId, l.dose ?? null])).toEqual([
        ['fluvir', '1.0 mL'],
        ['pediaprofen', '2.4 mL'],
        ['pediacetamol', null],
        ['pediacetamol', '2.5 mL'],
      ]);
    });

    it('repeats the amount given before when the plan only says "as directed"', async () => {
      const course = await saveCourse();
      const paracetamol = course.drugs[2];
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-03', '08:00') });
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-03', '13:00'), dose: '2.5ml' });
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-03', '18:00') });
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-03', '23:00'), dose: '3 mL' });
      await giveDose(getDb(), { courseId: 'c1', drugId: paracetamol.id, by: 'Kosal', at: pp('2026-11-04', '04:00') });
      const logs = await loadDoses(getDb(), ['c1']);
      expect(logs.map((l) => l.dose ?? null)).toEqual([null, '2.5 mL', '2.5 mL', '3 mL', '3 mL']);
    });

    it('checks home medicine against the same medicine given under another illness or brand, as the app does', async () => {
      const home = (id: string, illnessId: string, drugId: string, name: string): MedCourse => ({
        id,
        memberId: 'vichea',
        prescribedOn: '2026-11-03',
        startOn: '2026-11-03',
        drugs: [{ id: drugId, name, dose: '5 mL', kind: 'asNeeded', times: [], minGapHours: 4, maxPerDay: 4, days: 3 }],
        gaps: [],
        illnessId,
        home: true,
      });
      expect((await put('medCourse', home('cold', 'i-cold', 'para', 'Paracetamol'))).status).toBe(200);
      expect((await put('medCourse', home('fever', 'i-fever', 'pana', 'Panadol'))).status).toBe(200);
      expect((await giveDose(getDb(), { courseId: 'cold', drugId: 'para', by: 'Kosal', at: pp('2026-11-03', '08:00') })).status).toBe('logged');
      const r = await giveDose(getDb(), { courseId: 'fever', drugId: 'pana', by: 'Kosal', at: pp('2026-11-03', '09:00') });
      expect(r.status).toBe('blocked');
      if (r.status === 'blocked') expect(r.okFrom?.toISOString()).toBe(pp('2026-11-03', '12:00').toISOString());
    });

    it('can mark a planned dose as skipped, which is never refused and does not count', async () => {
      const course = await saveCourse();
      const fluvir = course.drugs[0];
      await giveDose(getDb(), { courseId: 'c1', drugId: fluvir.id, by: 'Kosal', at: pp('2026-11-03', '07:40') });
      const skip = await giveDose(getDb(), { courseId: 'c1', drugId: fluvir.id, by: 'Kosal', at: pp('2026-11-03', '19:40'), skipped: true });
      expect(skip.status).toBe('logged');
      const logs = await loadDoses(getDb(), ['c1']);
      expect(logs.map((l) => [l.slot, !!l.skipped])).toEqual([
        ['07:30', false],
        ['19:30', true],
      ]);
    });

    it('does not know a course or drug that is not there', async () => {
      await saveCourse();
      expect((await giveDose(getDb(), { courseId: 'nope', drugId: 'x', by: 'Kosal' })).status).toBe('unknown');
      expect((await giveDose(getDb(), { courseId: 'c1', drugId: 'nope', by: 'Kosal' })).status).toBe('unknown');
    });

    it('finds the drug a name means, narrowed by the person when two children take the same one', async () => {
      const course = await saveCourse();
      await put('medCourse', { ...course, id: 'c2', memberId: 'sophea' });
      expect((await resolveDrug(getDb(), 'fluvir')).map((r) => r.course.id).sort()).toEqual(['c1', 'c2']);
      expect((await resolveDrug(getDb(), 'fluvir', 'Sophea')).map((r) => r.course.id)).toEqual(['c2']);
      expect((await resolveDrug(getDb(), 'fluvir', 'vichea')).map((r) => r.course.id)).toEqual(['c1']);
      expect(await resolveDrug(getDb(), 'aspirin')).toEqual([]);
    });
  });
});
