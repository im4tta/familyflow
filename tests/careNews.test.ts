import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { giveByName } from '../api/_lib/illness';
import { loadAllDoses, removeDose } from '../api/_lib/medicine';
import { signGive } from '../api/_lib/pushAction';
import { instantAt } from '../shared/medicine';
import { call, connectChat, installFakeTelegram, login, out, resetFakeTelegram, say, setLanguage, tap as tapButton } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD = 111;
const MOM = 222;

describe('the other parent hears about a dose or a fever, and an allergy holds a medicine back', () => {
  let uninstall = () => {};
  let dad = '';
  let mom = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Chanthy (Mom)', role: 'User', password: 'correct-horse-2' },
    ]);
    uninstall = installFakeTelegram();
  });
  afterAll(() => uninstall());
  afterEach(() => vi.useRealTimers());
  const at = (day: string, time: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(instantAt(day, time));
  };
  const to = (chat: number) => out.filter((o) => o.method === 'sendMessage' && o.chatId === chat).map((o) => o.text ?? '');

  beforeEach(async () => {
    resetFakeTelegram();
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'correct-horse-2');
    await connectChat(dad, DAD);
    await connectChat(mom, MOM);
    await setLanguage(dad, 'en');
    await setLanguage(mom, 'en');
    await getDb().query(`DELETE FROM caregivers`);
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth, allergies) VALUES ('son', 'Vichea (Son)', 'Child', '', '', 'Full', '', '2025-05-20', 'Penicillin')`,
    );
    await getDb().query(
      `INSERT INTO growth_records (id, date, agemonths, heightcm, weightkg, headcircumferencecm, child_id) VALUES ('g', '2026-11-20', 18, 82, 13, 47, 'son')`,
    );
    out.length = 0;
  });

  it('a dose Dad gives from Telegram is told to Mom, not to Dad', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, '38.6');
    await say(DAD, 'paracetamol 2 mL');
    expect(to(MOM)).toContain('🔔 Medicine\n💊 Dad gave Vichea Paracetamol 2 mL at 8:00 AM. No need to give it again.');
    expect(to(MOM)).toContain('🔔 Medicine\n🌡 Dad: Vichea 38.6 °C at 8:00 AM.');
    expect(to(DAD).some((x) => x.includes('Dad gave'))).toBe(false);
  });

  it('a pasted log is not news', async () => {
    at('2026-11-30', '08:30');
    await say(
      DAD,
      JSON.stringify({
        logs: [{ date: '2026-11-30', time: '08:20', temperature_c: 38.4, medication: 'Paracetamol', dose: '2.0 mL', symptoms: ['fever'] }],
      }),
    );
    const save = out.flatMap((o) => o.buttons?.flat() ?? []).find((b) => b.text.startsWith('💾 Save'));
    expect(save).toBeTruthy();
    out.length = 0;
    await tapButton(save?.callback_data as string);
    expect((await getDb().query(`SELECT 1 FROM family_records WHERE collection = 'doseLog'`)).length).toBe(1);
    expect(to(MOM)).toEqual([]);
  });

  it('the one who writes it down is never told, whatever name is on the record', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, 'paracetamol 2 mL');
    const course = (
      await getDb().query<{ id: string; data: { drugs: { id: string }[] } }>(`SELECT id, data FROM family_records WHERE collection = 'medCourse'`)
    )[0];
    out.length = 0;
    at('2026-11-30', '12:30');
    await call({
      method: 'PUT',
      url: '/api/records/doseLog/x',
      cookie: mom,
      body: {
        id: 'x',
        memberId: 'son',
        courseId: course.id,
        drugId: course.data.drugs[0].id,
        givenAt: new Date().toISOString(),
        day: '2026-11-30',
        dose: '2 mL',
        by: 'Mommy',
      },
    });
    expect(to(MOM)).toEqual([]);
    expect(to(DAD)).toHaveLength(1);
  });

  it('not at night, and not for a dose written down hours later', async () => {
    at('2026-11-30', '23:30');
    await say(DAD, 'paracetamol 2 mL');
    expect(to(MOM).some((x) => x.includes('gave'))).toBe(false);
    at('2026-11-30', '15:00');
    await say(DAD, 'paracetamol 2 mL at 8am');
    expect(to(MOM).some((x) => x.includes('gave'))).toBe(false);
  });

  it('a dose Mom writes down in the app is told to Dad', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, 'paracetamol 2 mL');
    const course = (
      await getDb().query<{ id: string; data: { drugs: { id: string }[] } }>(`SELECT id, data FROM family_records WHERE collection = 'medCourse'`)
    )[0];
    out.length = 0;
    at('2026-11-30', '12:30');
    const log = {
      id: 'app-dose',
      memberId: 'son',
      courseId: course.id,
      drugId: course.data.drugs[0].id,
      givenAt: instantAt('2026-11-30', '12:30').toISOString(),
      day: '2026-11-30',
      dose: '2 mL',
      by: 'Chanthy (Mom)',
    };
    expect((await call({ method: 'PUT', url: '/api/records/doseLog/app-dose', body: log, cookie: mom })).status).toBe(200);
    expect(to(DAD)).toContain('🔔 Medicine\n💊 Chanthy gave Vichea Paracetamol 2 mL at 12:30 PM. No need to give it again.');
    expect(to(MOM)).toEqual([]);
    // Saved again (an edit): not told twice.
    out.length = 0;
    await call({ method: 'PUT', url: '/api/records/doseLog/app-dose', body: { ...log, dose: '2.5 mL' }, cookie: mom });
    expect(to(DAD)).toEqual([]);
    // Undone: Dad is told it was not given after all.
    expect((await call({ method: 'DELETE', url: '/api/records/doseLog/app-dose', cookie: mom })).status).toBe(200);
    expect(to(DAD)).toEqual(['🔔 Medicine\n↩️ Chanthy undid Paracetamol 2.5 mL at 12:30 PM: it was NOT given to Vichea.']);
    expect(to(MOM)).toEqual([]);
  });

  it('a medicine on the allergy list is held back until Give anyway', async () => {
    at('2026-11-30', '08:00');
    const give = (force: boolean) =>
      giveByName(getDb(), { memberId: 'son', name: 'Amoxicillin', amount: '5 mL', at: new Date(), by: 'Dad', force, illnessTitle: 'Cough' });
    const held = await give(false);
    expect(held).toMatchObject({ status: 'blocked', allergy: 'Penicillin' });
    expect((await getDb().query(`SELECT 1 FROM family_records WHERE collection = 'doseLog'`)).length).toBe(0);
    expect((await give(true)).status).toBe('logged');
    // A brand is checked by its ingredient: Calpol is paracetamol.
    await getDb().query(`UPDATE caregivers SET allergies = 'Allergies: paracetamol (rash)' WHERE id = 'son'`);
    expect(await giveByName(getDb(), { memberId: 'son', name: 'Calpol', amount: '5 mL', at: new Date(), by: 'Dad', illnessTitle: 'Fever' })).toMatchObject({
      status: 'blocked',
      allergy: 'paracetamol (rash)',
    });
  });

  it('a dose removed from Telegram tells the other parent it was not given, named after who removed it', async () => {
    at('2026-11-30', '08:00');
    await say(DAD, 'paracetamol 2 mL');
    const [dose] = await loadAllDoses(getDb());
    out.length = 0;
    // Mom takes it back (from the app) though Dad gave it.
    await call({ method: 'DELETE', url: `/api/records/doseLog/${dose.id}`, cookie: mom });
    expect(to(DAD)).toEqual(['🔔 Medicine\n↩️ Chanthy undid Paracetamol 2 mL at 8:00 AM: it was NOT given to Vichea.']);
    // From the bot too (removeDose is what the bot's Remove calls).
    at('2026-11-30', '13:00');
    await say(DAD, 'paracetamol 2 mL');
    const [third] = await loadAllDoses(getDb());
    out.length = 0;
    await removeDose(getDb(), third.id, 'Kosal');
    expect(to(MOM)).toEqual(['🔔 Medicine\n↩️ Dad undid Paracetamol 2 mL at 1:00 PM: it was NOT given to Vichea.']);
  });

  it('the notification’s Given button does not write down a medicine on the allergy list', async () => {
    at('2026-11-30', '08:00');
    await giveByName(getDb(), { memberId: 'son', name: 'Amoxicillin', amount: '5 mL', at: new Date(), by: 'Dad', force: true, illnessTitle: 'Cough' });
    const course = (
      await getDb().query<{ id: string; data: { drugs: { id: string }[] } }>(`SELECT id, data FROM family_records WHERE collection = 'medCourse'`)
    )[0];
    at('2026-11-30', '20:00');
    const r = await call({
      method: 'POST',
      url: '/api/push/give',
      body: { token: signGive({ courseId: course.id, drugId: course.data.drugs[0].id, slot: null, username: 'Kosal' }) },
    });
    expect(r.body).toMatchObject({ ok: false, body: 'On the allergy list (Penicillin). Open the app and check with a doctor.' });
    expect(await loadAllDoses(getDb())).toHaveLength(1);
  });
});
