import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { forgetMissingModels } from '../api/_lib/gemini';
import { loadDoses, saveDose } from '../api/_lib/medicine';
import { doseLogFor, instantAt, type MedCourse } from '../shared/medicine';
import { parsePrescriptionText } from '../shared/medicineParse';
import { call, installFakeTelegram, login, resetFakeTelegram } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

type Turn = { text: string } | { call: { name: string; args: Record<string, unknown> } };
let script: Turn[] = [];
type Part = { text?: string; functionResponse?: { response: unknown } };
let sent: { system: string; contents: { role: string; parts: Part[] }[] }[] = [];

const SUMMARY = JSON.stringify({
  patient: { name: 'Sok Vichea', prescription_date: '2026-11-02' },
  medications: [
    { name: 'FLUVIR (Oseltamivir)', dose: '1.0 mL', frequency: 'Twice daily (every 12 hours)', total_days: 5, type: 'Scheduled' },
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

const pp = (day: string, time: string) => instantAt(day, time);

describe('the assistant and medicine', () => {
  let uninstall = () => {};
  let dad = '';
  let course: MedCourse;
  const ask = (text: string) => call({ method: 'POST', url: '/api/ask', cookie: dad, body: { text } });
  const clock = (day: string, time: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(pp(day, time));
  };
  /** What a tool answered, as the AI saw it. */
  const answer = (turn: number): Record<string, any> => {
    const response = sent[turn].contents.at(-1)?.parts[0].functionResponse?.response as { result: Record<string, any> } | undefined;
    if (!response) throw new Error('The AI was not sent a tool answer');
    return response.result;
  };

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
    const fake = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith('https://generativelanguage.googleapis.com/')) return fake(input, init);
      const body = JSON.parse(String(init?.body));
      sent.push({ system: body.systemInstruction.parts[0].text, contents: body.contents });
      const turn = script.shift();
      if (!turn) throw new Error('The AI was asked more than the test expected');
      const parts = 'text' in turn ? [{ text: turn.text }] : [{ functionCall: turn.call }];
      return Response.json({ candidates: [{ content: { parts }, finishReason: 'STOP' }] });
    }) as typeof fetch;
  });
  afterAll(() => uninstall());
  afterEach(() => vi.useRealTimers());

  beforeEach(async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    delete process.env.ANTHROPIC_API_KEY;
    forgetMissingModels();
    script = [];
    sent = [];
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive) VALUES ('vichea', 'Sok Vichea (Baby)', 'Child', '', '', 'Full', '')`,
    );
    const draft = parsePrescriptionText(`${SUMMARY}\nBetween alternating Pediaprofen and Pediacetamol: Minimum 3 hours apart.\n`, '2026-11-02');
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
  });

  const given = (name: string, day: string, time: string) =>
    saveDose(
      getDb(),
      doseLogFor(course, course.drugs.find((d) => d.name === name) ?? course.drugs[0], pp(day, time), { id: `${name}-${time}`, by: 'Dad' }),
      'Kosal',
    );

  it('is told about medicine and what it must not do', async () => {
    script = [{ text: 'ok' }];
    await ask('hi');
    expect(sent[0].system).toContain('give_medicine');
    expect(sent[0].system).toContain('never suggest, change or work out a dose');
  });

  it('writes down a dose that was just given, against the planned time, and says where the medicine stands', async () => {
    clock('2026-11-03', '07:40');
    script = [{ call: { name: 'give_medicine', args: { medicine: 'fluvir' } } }, { text: 'Fluvir written down.' }];
    const r = await ask('I just gave Vichea his Fluvir');
    expect(r.status).toBe(200);
    const result = answer(1);
    expect(result).toMatchObject({ logged: true, medicine: 'Fluvir', for: 'Sok Vichea', at: '7:40 AM', skipped: false });
    expect(result.now).toMatchObject({ givenSoFar: 1, dosesInTotal: 10, finished: false });
    const [log] = await loadDoses(getDb(), ['c1']);
    expect(log).toMatchObject({ drugId: 'fluvir', slot: '07:30', by: 'Dad', givenAt: '2026-11-03T00:40:00.000Z' });
  });

  it('writes down how much was given when the person says, and the plan’s amount when they do not', async () => {
    clock('2026-11-03', '07:40');
    script = [{ call: { name: 'give_medicine', args: { medicine: 'fluvir' } } }, { text: 'ok' }];
    await ask('gave fluvir');
    script = [{ call: { name: 'give_medicine', args: { medicine: 'pediacetamol', amount: '2.5 ml' } } }, { text: 'ok' }];
    await ask('gave paracetamol 2.5 ml');
    const logs = (await loadDoses(getDb(), ['c1'])).sort((a, b) => a.drugId.localeCompare(b.drugId));
    expect(logs.map((l) => [l.drugId, l.dose ?? null])).toEqual([
      ['fluvir', '1.0 mL'],
      ['pediacetamol', '2.5 mL'], // the unit is written one way (said as "2.5 ml")
    ]);
  });

  it('takes a time said by the person ("at 5pm") and does not write down a dose that is too soon, until it is confirmed', async () => {
    await given('Pediaprofen', '2026-11-03', '17:00');
    await given('Pediacetamol', '2026-11-03', '21:00');
    clock('2026-11-03', '22:00');
    script = [
      { call: { name: 'give_medicine', args: { medicine: 'Pediaprofen' } } },
      { text: 'It is too soon: it may be given from midnight. Did you give it anyway?' },
    ];
    expect((await ask('gave the ibuprofen')).status).toBe(200);
    const refused = answer(1);
    expect(refused).toMatchObject({ logged: false });
    expect(refused.why).toEqual([
      'Pediaprofen was last given at 5:00 PM; wait until 11:00 PM',
      'Pediacetamol was given at 9:00 PM; keep 3 hours between the two; wait until Nov 4, 12:00 AM',
    ]);
    expect(await loadDoses(getDb(), ['c1'])).toHaveLength(2);

    // the person says it really was given
    script = [{ call: { name: 'give_medicine', args: { medicine: 'Pediaprofen', give_anyway: true, time: '21:30' } } }, { text: 'Written down.' }];
    sent = [];
    expect((await ask('yes it was given at 9:30')).status).toBe(200);
    expect(answer(1)).toMatchObject({ logged: true, at: '9:30 PM' });
    expect(answer(1).givenAlthoughTooSoon).toHaveLength(2);
    expect(await loadDoses(getDb(), ['c1'])).toHaveLength(3);
  });

  it('answers "when can he have the next one": where each medicine stands', async () => {
    await given('Pediaprofen', '2026-11-03', '17:00');
    await given('Pediacetamol', '2026-11-03', '21:00');
    clock('2026-11-03', '22:00');
    script = [{ call: { name: 'medicine_status', args: { person: 'Vichea' } } }, { text: 'Ibuprofen from midnight.' }];
    await ask('when can he have the next ibuprofen?');
    const [plan] = answer(1) as unknown as { person: string; diagnosis: string; day: number; medicines: Record<string, unknown>[] }[];
    expect(plan).toMatchObject({ person: 'Sok Vichea', diagnosis: 'Influenza A', day: 2 });
    expect(plan.medicines.find((m) => m.name === 'Pediaprofen')).toMatchObject({
      kind: 'only when needed',
      givenInLast24Hours: 1,
      mostIn24Hours: 3,
      lastGiven: '5:00 PM',
      mayBeGivenFrom: 'Nov 4, 12:00 AM',
    });
    expect(plan.medicines.find((m) => m.name === 'Fluvir')).toMatchObject({ kind: 'at set times', givenSoFar: 0, dosesInTotal: 10, mayBeGivenFrom: 'now' });
  });

  it('lists the doses of a day, with the time, medicine, amount and who gave it, and the latest days when no day is asked', async () => {
    await given('Pediacetamol', '2026-11-02', '12:40');
    await given('Fluvir', '2026-11-02', '15:00');
    await given('Pediaprofen', '2026-11-03', '02:00');
    clock('2026-11-03', '07:00');
    script = [{ call: { name: 'medicine_history', args: { date: '2026-11-02' } } }, { text: 'Two doses.' }];
    await ask('show the medicine records for 2 November');
    const [day] = answer(1) as unknown as { day: string; doses: Record<string, unknown>[] }[];
    expect(day.day).toBe('2026-11-02');
    expect(day.doses.map((d) => [d.time, d.medicine])).toEqual([
      ['12:40 PM', 'Pediacetamol'],
      ['3:00 PM', 'Fluvir'],
    ]);
    expect(day.doses[0]).toMatchObject({ for: 'Sok Vichea' });

    script = [{ call: { name: 'medicine_history', args: {} } }, { text: 'Two days.' }];
    sent = [];
    await ask('what has he had lately?');
    expect((answer(1) as unknown as { day: string }[]).map((d) => d.day)).toEqual(['2026-11-03', '2026-11-02']);

    script = [{ call: { name: 'medicine_history', args: { date: '2026-10-01' } } }, { text: 'Nothing.' }];
    sent = [];
    await ask('records for 1 October');
    expect(answer(1)).toEqual({ note: 'No doses have been written down for that.' });
  });

  it('says so when it does not know the medicine, or there is no plan', async () => {
    script = [{ call: { name: 'give_medicine', args: { medicine: 'aspirin' } } }, { text: 'I do not have that.' }];
    await ask('gave aspirin');
    expect(answer(1).error).toContain('No current medicine plan has "aspirin"');
    await call({ method: 'DELETE', url: '/api/records/medCourse/c1', cookie: dad });
    script = [{ call: { name: 'medicine_status', args: {} } }, { text: 'There is none.' }];
    sent = [];
    await ask('what medicine is he on?');
    expect(answer(1)).toEqual({ note: 'There is no current medicine plan.' });
  });
});
