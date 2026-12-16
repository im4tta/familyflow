import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { instantAt } from '../shared/medicine';
import { connectChat, installFakeTelegram, login, out, resetFakeTelegram, say, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD = 111;

describe("the family's week on Monday", () => {
  let uninstall = () => {};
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
    const dad = await login('Kosal', 'correct-horse-1');
    await connectChat(dad, DAD);
    await setLanguage(dad, 'en');
    await getDb().query(`DELETE FROM caregivers`);
    await getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth) VALUES ('son', 'Vichea (Son)', 'Child', '', '', 'Full', '', '2025-05-20')`,
    );
    await getDb().query(
      `INSERT INTO growth_records (id, date, agemonths, heightcm, weightkg, headcircumferencecm, child_id) VALUES ('g', '2026-11-28', 18, 82, 13, 47, 'son')`,
    );
    out.length = 0;
  });

  it('money, health with the doses given, and what is coming, once, in the parents’ chats', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(instantAt('2026-12-02', '08:00'));
    await say(DAD, '38.4');
    await say(DAD, 'paracetamol 2 mL');
    await getDb().query(
      `INSERT INTO health_records (id, type, title, date, status, memberid) VALUES ('visit', 'Checkup', 'Pediatrician check', '2026-12-09', 'Scheduled', 'son')`,
    );
    vi.useRealTimers();
    out.length = 0;
    const monday = instantAt('2026-12-07', '08:00');
    await runReminders(getDb(), monday);
    await runReminders(getDb(), monday);
    const weekly = out.filter((o) => o.method === 'sendMessage' && o.text?.startsWith('🗓'));
    expect(weekly).toHaveLength(1);
    const text = weekly[0].text ?? '';
    expect(text).toMatch(/^🗓 The family's week \(from 30\/11\)/);
    expect(text).toContain('🩺 Health');
    expect(text).toContain('💊 1 dose given, 🌡 1 temperature taken last week');
    expect(text).toContain('🩺 9/12 Pediatrician check');
  });
});
