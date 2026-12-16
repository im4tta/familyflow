import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { healthBrief, morningPush } from '../api/_lib/healthBrief';
import { currentIllnesses, loadSymptoms } from '../api/_lib/illness';
import { remindAfterIllness, remindIllness } from '../api/_lib/illnessReminders';
import { giveDose, loadAllDoses, loadCourses } from '../api/_lib/medicine';
import { signGive } from '../api/_lib/pushAction';
import { instantAt } from '../shared/medicine';
import { renderNotification } from '../shared/notifCopy';
import { button, call, connectChat, installFakeTelegram, labels, last, login, out, resetFakeTelegram, say, setLanguage, tap } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD = 111;
const pp = (day: string, time: string) => instantAt(day, time);

describe('being ill, from Telegram', () => {
  let uninstall = () => {};
  let dad = '';

  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([{ username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' }]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());
  afterEach(() => vi.useRealTimers());

  const child = (id: string, name: string, dob = '2025-05-20') =>
    getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth) VALUES ($1, $2, 'Child', '', '', 'Full', '', $3)`,
      [id, name, dob],
    );
  const weigh = (childId: string, kg: number, date = '2026-11-20') =>
    getDb().query(`INSERT INTO growth_records (id, date, agemonths, heightcm, weightkg, headcircumferencecm, child_id) VALUES ($1, $2, 18, 82, $3, 47, $4)`, [
      `g-${childId}-${date}`,
      date,
      kg,
      childId,
    ]);
  const at = (day: string, time: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(pp(day, time));
  };
  const text = () => last()?.text ?? '';
  const isPdf = (bytes: unknown) =>
    !!bytes &&
    Buffer.from(bytes as Uint8Array)
      .subarray(0, 5)
      .toString('latin1') === '%PDF-';

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD);
    await setLanguage(dad, 'en');
    // Only the people of these tests (the database starts with a sample family).
    await getDb().query(`DELETE FROM caregivers`);
    await child('son', 'Vichea (Son)');
    await weigh('son', 13);
    out.length = 0;
  });

  it('/sick says no one is sick, and a temperature typed in starts an illness', async () => {
    await say(DAD, '/sick');
    expect(text()).toMatch(/No one is sick/);

    at('2026-11-30', '08:00');
    await say(DAD, '38.2 runny nose, cough');
    expect(text()).toMatch(/^🌡 Vichea 38\.2 °C · Fever, Cough, Runny nose at 8:00 AM, written down on “Fever”/);
    expect(text()).toMatch(/Started an illness in Health: “Fever”/);
    const [illness] = await currentIllnesses(getDb(), 'son');
    expect(illness).toMatchObject({ title: 'Fever', date: '2026-11-30', status: 'Active' });
    expect((await loadSymptoms(getDb(), 'son')).map((s) => [s.celsius, s.symptoms, s.illnessId])).toEqual([
      [38.2, ['fever', 'cough', 'runnyNose'], illness.id],
    ]);
  });

  it('gives a medicine by name with the dose guide, holds the next one back until it is safe, and Give anyway writes it down', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, 'temp 38.4');
    await say(DAD, 'paracetamol 2 mL');
    expect(text()).toMatch(/^✅ Paracetamol 2 mL given to Vichea at 8:00 AM\.\nNext dose from 12:00 PM\./);
    const course = (await loadCourses(getDb())).find((c) => c.home);
    expect(course?.drugs[0]).toMatchObject({ name: 'Paracetamol', minGapHours: 4, maxPerDay: 4 });

    at('2026-11-30', '10:00');
    await say(DAD, 'Paracetamol 2 mL');
    expect(text()).toMatch(/^⏸️ Not written down yet: Paracetamol\n• Paracetamol was given at 8:00 AM/);
    expect(labels()).toEqual(['⚠️ Give anyway', '✖️ Cancel']);
    await tap(button('⚠️ Give anyway'));
    expect(text()).toMatch(/^✅ Paracetamol 2 mL given to Vichea at 10:00 AM/);
    expect(await loadAllDoses(getDb())).toHaveLength(2);
  });

  it('holds back more than one dose should be for his weight', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.5');
    // 13 kg: at most 195 mg a dose. 400 mg is too much.
    await say(DAD, 'paracetamol 400 mg');
    expect(text()).toMatch(/That is 400 mg, more than one dose should be for this weight \(195 mg\)/);
    expect(await loadAllDoses(getDb())).toHaveLength(0);
  });

  it('/sick shows the temperature, when the next dose is safe and the guide, and Better now closes it', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.2 cough');
    await say(DAD, 'paracetamol 2 mL');
    at('2026-11-30', '09:30');
    await say(DAD, '/sick');
    expect(text()).toMatch(
      /^🤒 Vichea · Fever · day 1 \(since Nov 30\)\n🌡 38\.2 °C at 8:00 AM \(fever\)\n💊 Paracetamol 2 mL · next from 12:00 PM \(in 2 h 30 min\) · 1 of 4 in 24 h/,
    );
    expect(text()).toMatch(/guide for 13 kg: 130–195 mg/);
    expect(labels()).toEqual(['💊 Give Paracetamol', '🌡 Temperature', '✅ Better now', '📄 For the doctor']);
    await tap(button('📄 For the doctor'));
    // The summary to read or forward, then the same as a PDF.
    const summary = out.filter((o) => o.method === 'sendMessage').at(-1)?.text ?? '';
    expect(summary).toMatch(/^🩺 Illness summary for the doctor\n\nPatient: Vichea, 18 months, 13 kg\nIllness: Fever, since Mon, Nov 30 \(day 1\)/);
    expect(summary).toMatch(/• Highest: 38\.2 °C/);
    expect(summary).toMatch(/• Paracetamol/);
    expect(out.at(-1)?.method).toBe('sendDocument');
    expect(isPdf(out.at(-1)?.doc)).toBe(true);
    await say(DAD, '/sick');

    await tap(button('🌡 Temperature'));
    expect(text()).toMatch(/What is Vichea's temperature/);
    await say(DAD, '37.6');
    expect(text()).toMatch(/^🌡 Vichea 37\.6 °C at 9:30 AM/);

    await say(DAD, '/sick');
    await tap(button('✅ Better now'));
    expect(text()).toMatch(/“Fever” is marked as recovered/);
    expect(await currentIllnesses(getDb(), 'son')).toEqual([]);
    expect((await loadCourses(getDb())).find((c) => c.home)?.stopped).toBe(true);
  });

  it('gives the summary for the doctor as a PDF to download, or sent to the Telegram chat', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.6 cough');
    await say(DAD, 'paracetamol 2 mL');
    const [illness] = await currentIllnesses(getDb(), 'son');
    const file = await call({ url: `/api/report/illness?id=${illness.id}&lang=km`, cookie: dad });
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(String(file.headers['content-disposition'])).toContain(`filename*=UTF-8''Fever-Vichea-2026-11-30.pdf`);
    expect(isPdf(file.body)).toBe(true);
    expect((await call({ url: '/api/report/illness?id=nope', cookie: dad })).status).toBe(404);
    expect((await call({ url: `/api/report/illness?id=${illness.id}` })).status).toBe(401);

    out.length = 0;
    const sent = await call({ method: 'POST', url: '/api/report/illness/telegram', body: { id: illness.id, lang: 'en' }, cookie: dad });
    expect(sent.status).toBe(200);
    expect(out.map((o) => o.method)).toEqual(['sendDocument']);
    expect(isPdf(out[0].doc)).toBe(true);
  });

  it('a pasted illness log is shown to check and saved on Save, and the same log again adds nothing', async () => {
    at('2026-11-30', '16:00');
    const log = JSON.stringify({
      logs: [
        { date: '2026-11-30', time: '01:30', temperature_c: 38.4, medication: 'Pediacetamol (Paracetamol)', dose: '2.0 mL', symptoms: ['fever', 'cough'] },
        { date: '2026-11-30', time: '08:00', temperature_c: 38.2, medication: 'Pediacetamol (Paracetamol)', dose: '2.0 mL', symptoms: ['fever'] },
      ],
      dosing_status: { precautions: 'Avoid Ibuprofen until dengue is ruled out.' },
    });
    await say(DAD, log);
    expect(text()).toMatch(/^📋 Pasted log for Vichea: 4 entries to add\.\nA new illness: Fever/);
    expect(text()).toMatch(/Added to the illness notes: Avoid Ibuprofen until dengue is ruled out\./);
    expect(labels()).toEqual(['💾 Save 4', '✖️ Cancel']);
    await tap(button('💾 Save 4'));
    expect(text()).toBe('✅ Saved 4 entries on “Fever”.');
    expect(await loadAllDoses(getDb())).toHaveLength(2);
    expect(await loadSymptoms(getDb(), 'son')).toHaveLength(2);

    await say(DAD, log);
    expect(text()).toMatch(/^Everything in this log is already saved\./);
  });

  it('asks whose it is when there are two children, and spending stays spending', async () => {
    await child('daughter', 'Sophea (Daughter)');
    at('2026-11-30', '08:00');
    await say(DAD, '38.9');
    expect(text()).toBe('Who is it for?');
    expect(labels()).toEqual(['Sophea', 'Vichea']);
    await tap(button('Sophea'));
    expect(text()).toMatch(/^🌡 Sophea 38\.9 °C/);
    // A name in the message says whose it is.
    await say(DAD, 'Vichea 38.1 cough');
    expect(text()).toMatch(/^🌡 Vichea 38\.1 °C/);

    await say(DAD, 'lunch 38.5');
    expect(text()).not.toMatch(/🌡/);
  });

  it('says when the fever medicine may be given again, with a Give button, once', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.6');
    await say(DAD, 'paracetamol 2 mL');
    at('2026-11-30', '11:30');
    await say(DAD, '38.3');
    out.length = 0;
    expect(await remindIllness(getDb(), pp('2026-11-30', '11:45'))).toEqual([]);
    const sent = await remindIllness(getDb(), pp('2026-11-30', '12:05'));
    expect(sent).toHaveLength(1);
    expect(text()).toMatch(/^💊 Vichea: Paracetamol may be given again now/);
    expect(labels()).toEqual(['💊 Give Paracetamol']);
    expect(await remindIllness(getDb(), pp('2026-11-30', '12:20'))).toEqual([]);
  });

  it('asks about a fever reading with no medicine written down, logs it at the reading time on Yes, and checks the day in the evening', async () => {
    at('2026-11-30', '01:30');
    await say(DAD, '38.4');
    await say(DAD, 'paracetamol 2 mL');
    at('2026-11-30', '08:00');
    await say(DAD, '38.2 runny nose');
    out.length = 0;
    expect((await remindIllness(getDb(), pp('2026-11-30', '09:20'))).filter((k) => k.startsWith('ill:miss:'))).toEqual([]);
    const asked = await remindIllness(getDb(), pp('2026-11-30', '09:35'));
    expect(asked.filter((k) => k.startsWith('ill:miss:'))).toHaveLength(1);
    const question = out.filter((o) => o.method === 'sendMessage').find((o) => o.text?.startsWith('❓'));
    expect(question?.text).toBe('❓ Vichea: 38.2 °C at 8:00 AM. Was medicine given? Nothing is written down near it.');
    expect(question?.buttons?.flat().map((b) => b.text)).toEqual(['💊 Yes: Paracetamol 2 mL', '🕐 Yes, at another time', '✖️ No medicine']);
    at('2026-11-30', '09:40');
    await tap(question?.buttons?.[0][0].callback_data as string);
    expect(text()).toMatch(/^✅ Paracetamol 2 mL given to Vichea at 8:00 AM\./);
    expect((await loadAllDoses(getDb())).map((d) => d.givenAt).sort()).toEqual([
      pp('2026-11-30', '01:30').toISOString(),
      pp('2026-11-30', '08:00').toISOString(),
    ]);
    // Answered: not asked again.
    expect((await remindIllness(getDb(), pp('2026-11-30', '10:00'))).filter((k) => k.startsWith('ill:miss:'))).toEqual([]);

    // A reading answered "no" is not asked about again either.
    at('2026-11-30', '14:00');
    await say(DAD, '38.0');
    out.length = 0;
    await remindIllness(getDb(), pp('2026-11-30', '15:40'));
    const second = out.filter((o) => o.method === 'sendMessage').find((o) => o.text?.startsWith('❓'));
    await tap(second?.buttons?.flat().find((b) => b.text === '✖️ No medicine')?.callback_data as string);
    expect(text()).toBe('OK: no medicine for the 38.0 °C at 2:00 PM.');
    expect((await remindIllness(getDb(), pp('2026-11-30', '16:00'))).filter((k) => k.startsWith('ill:miss:'))).toEqual([]);

    // The evening check lists the day.
    out.length = 0;
    const evening = await remindIllness(getDb(), pp('2026-11-30', '20:15'));
    expect(evening).toContain(`ill:review:${(await currentIllnesses(getDb(), 'son'))[0].id}:2026-11-30`);
    const review = out.filter((o) => o.method === 'sendMessage').find((o) => o.text?.startsWith('📝'));
    expect(review?.text).toMatch(
      /^📝 Vichea: today’s log for “Fever”\. Anything missing\?\n🌡 Highest today: 38\.4 °C at 1:30 AM\n\n💊 1:30 AM Paracetamol 2 mL\n💊 8:00 AM Paracetamol 2 mL\n🌡 1:30 AM 38\.4 °C/,
    );
    expect(review?.buttons?.flat().map((b) => b.text)).toEqual(['✅ All correct', '💊 Add a dose', '🌡 Temperature']);
  });

  it('says to call the doctor for a very high temperature, and for a fever on 3 days', async () => {
    at('2026-11-30', '09:00');
    await say(DAD, '40.2');
    out.length = 0;
    const sent = await remindIllness(getDb(), pp('2026-11-30', '09:10'));
    expect(sent.some((k) => k.startsWith('ill:doctor:high:'))).toBe(true);
    expect(out.find((o) => o.text?.startsWith('🚨'))?.text).toMatch(/^🚨 Vichea: 40\.2 °C at 9:00 AM\. A temperature this high should be seen by a doctor now/);
    // Once.
    expect((await remindIllness(getDb(), pp('2026-11-30', '09:20'))).filter((k) => k.startsWith('ill:doctor:high:'))).toEqual([]);

    at('2026-12-01', '09:00');
    await say(DAD, '38.3');
    expect((await remindIllness(getDb(), pp('2026-12-01', '09:10'))).filter((k) => k.startsWith('ill:doctor:days:'))).toEqual([]);
    at('2026-12-02', '09:00');
    await say(DAD, '38.5');
    expect((await remindIllness(getDb(), pp('2026-12-02', '09:10'))).filter((k) => k.startsWith('ill:doctor:days:'))).toHaveLength(1);
  });

  it('the evening check lists a planned dose that was not given', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.2 cough');
    const [illness] = await currentIllnesses(getDb(), 'son');
    await getDb().query(`INSERT INTO family_records (collection, id, data) VALUES ('medCourse', 'salb', $1::jsonb)`, [
      JSON.stringify({
        id: 'salb',
        memberId: 'son',
        patientName: null,
        diagnosis: 'Bronchitis',
        prescribedOn: '2026-11-30',
        startOn: '2026-11-30',
        prescriber: null,
        notes: null,
        drugs: [
          {
            id: 'd1',
            name: 'Salbutamol',
            generic: null,
            strength: '2 mg/5 mL',
            dose: '2.5 mL',
            kind: 'scheduled',
            times: ['08:45', '20:45'],
            everyHours: null,
            minGapHours: null,
            maxPerDay: null,
            days: 5,
            instructions: null,
            useWhen: null,
            withFood: null,
          },
        ],
        gaps: [],
        stopped: null,
        illnessId: illness.id,
      }),
    ]);
    // The morning dose was given; the evening one was not.
    await giveDose(getDb(), { courseId: 'salb', drugId: 'd1', by: 'Mom', at: pp('2026-11-30', '08:45') });
    out.length = 0;
    await remindIllness(getDb(), pp('2026-11-30', '21:10'));
    const review = out.filter((o) => o.method === 'sendMessage').find((o) => o.text?.startsWith('📝'));
    expect(review?.text).toContain('⚠️ Not given: Salbutamol at 8:45 PM');
    expect(review?.text).not.toContain('Not given: Salbutamol at 8:45 AM');
  });

  it('a medicine notification’s Given button writes the dose down for the person it was sent to, under the spacing rules', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.4');
    await say(DAD, 'paracetamol 2 mL');
    const course = (await loadCourses(getDb())).find((c) => c.home);
    const token = signGive({ courseId: course?.id as string, drugId: course?.drugs[0].id as string, slot: null, username: 'Kosal' });
    at('2026-11-30', '10:00');
    const soon = await call({ method: 'POST', url: '/api/push/give', body: { token } });
    expect(soon.body).toMatchObject({ ok: false, title: '⚠️ Not written down' });
    at('2026-11-30', '12:30');
    const ok = await call({
      method: 'POST',
      url: '/api/push/give',
      body: { token: signGive({ courseId: course?.id as string, drugId: course?.drugs[0].id as string, slot: null, username: 'Kosal' }) },
    });
    expect(ok.body).toMatchObject({ ok: true, title: '✅ Written down', body: 'Paracetamol 2 mL given at 12:30 PM (Dad).' });
    expect(await loadAllDoses(getDb())).toHaveLength(2);
    expect((await call({ method: 'POST', url: '/api/push/give', body: { token: `${token.split('.')[0]}.forged` } })).status).toBe(403);
  });

  it('once better, asks to weigh a child weighed a month ago or more, with overdue vaccines', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.4');
    const [illness] = await currentIllnesses(getDb(), 'son');
    await getDb().query(`UPDATE health_records SET status = 'Recovered', enddate = '2026-12-20' WHERE id = $1`, [illness.id]);
    // Weighed on Nov 20: 30 days before Dec 20.
    const sent = await remindAfterIllness(getDb(), pp('2026-12-20', '09:00'));
    expect(sent).toEqual([`ill:weigh:${illness.id}`]);
    expect(await remindAfterIllness(getDb(), pp('2026-12-20', '10:00'))).toEqual([]);
    const note = (
      await getDb().query<{ params: { name: string; amount: string; days: number } }>(`SELECT params FROM notifications WHERE kind = 'weighAgain'`)
    )[0];
    expect(note.params).toMatchObject({ name: 'Vichea', amount: '13 kg', days: 30 });
  });

  it('does not say better while another illness is going on, and asks for a first weight when there is none', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.4');
    const [first] = await currentIllnesses(getDb(), 'son');
    await getDb().query(`UPDATE health_records SET status = 'Recovered', enddate = '2026-12-20' WHERE id = $1`, [first.id]);
    await getDb().query(`DELETE FROM growth_records`);
    at('2026-12-20', '08:00');
    await say(DAD, '38.9');
    expect(await remindAfterIllness(getDb(), pp('2026-12-20', '09:00'))).toEqual([]);
    const [second] = await currentIllnesses(getDb(), 'son');
    await getDb().query(`UPDATE health_records SET status = 'Recovered', enddate = '2026-12-20' WHERE id = $1`, [second.id]);
    expect(await remindAfterIllness(getDb(), pp('2026-12-20', '10:00'))).toHaveLength(2);
    expect(renderNotification('en', 'weighAgain', { name: 'Vichea', amount: '', days: 0 }).body).toBe(
      'Vichea is better. No weight is written down yet: weigh Vichea so the medicine dose guide can work.',
    );
  });

  it('does not ask to weigh a child weighed lately', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.4');
    const [illness] = await currentIllnesses(getDb(), 'son');
    await getDb().query(`UPDATE health_records SET status = 'Recovered', enddate = '2026-12-01' WHERE id = $1`, [illness.id]);
    expect(await remindAfterIllness(getDb(), pp('2026-12-01', '09:00'))).toEqual([]);
  });

  it('the morning message says who is ill, how they are and when the next dose is safe, and who is due to be weighed', async () => {
    at('2026-11-30', '07:00');
    await say(DAD, '38.4');
    await say(DAD, 'paracetamol 2 mL');
    const brief = await healthBrief(getDb(), pp('2026-11-30', '08:00'));
    expect(brief.lines('en')).toEqual(['🤒 Vichea: Fever, day 1 · last 38.4 °C at 7:00 AM · Paracetamol from 11:00 AM']);
    // Weighed on Nov 20: due again a month later.
    const later = await healthBrief(getDb(), pp('2027-01-05', '08:00'));
    expect(later.lines('en')).toContain('📏 Vichea: last weighed 46 days ago. Time to weigh and measure.');

    // The morning push: from 6:30, once a day, to every parent.
    expect(await morningPush(getDb(), pp('2026-11-30', '06:00'))).toBeNull();
    expect(await morningPush(getDb(), pp('2026-11-30', '07:05'))).toBe('brief:2026-11-30');
    expect(await morningPush(getDb(), pp('2026-11-30', '09:00'))).toBeNull();
    const [row] = await getDb().query(`SELECT kind, params, url FROM notifications WHERE dedupe_key = 'brief:2026-11-30'`);
    expect(row).toMatchObject({ kind: 'morningBrief', url: '/health', params: { name: 'Vichea', title: 'Fever', days: 1 } });
  });

  it('/sick says which illness this is lately', async () => {
    await getDb().query(
      `INSERT INTO health_records (id, type, title, date, enddate, status, memberid, medications) VALUES ('flu', 'Illness', 'Flu A', '2026-11-02', '2026-11-07', 'Recovered', 'son', '[]'::jsonb)`,
    );
    at('2026-11-30', '08:00');
    await say(DAD, '38.5');
    await say(DAD, '/sick');
    expect(text()).toMatch(/🔁 Illness 2 in the last 3 months\. Before: Flu A \(Nov 2\)/);
  });
});
