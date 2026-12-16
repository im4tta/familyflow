import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import { renderNotification } from '../shared/notifCopy';
import { connectChat, installFakeTelegram, login, out, resetFakeTelegram, setLanguage } from './fakeTelegram';
import { memoryDb } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const DAD_CHAT = 111;

describe('reminders for bills the family pays every month', () => {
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
    // Three months of the electricity bill, paid around the 12th, and a lunch that is not a bill.
    const db = getDb();
    for (const [id, date, amount] of [
      ['e1', '2026-07-12', 36],
      ['e2', '2026-08-11', 40],
      ['e3', '2026-09-13', 38],
    ] as const)
      await db.query(`INSERT INTO expenses (id, title, amount, category, date, issubscription) VALUES ($1, 'Electricity bill', $2, 'Electricity', $3, FALSE)`, [
        id,
        amount,
        date,
      ]);
    await db.query(`INSERT INTO expenses (id, title, amount, category, date, issubscription) VALUES ('lunch', 'Lunch', 4, 'Food', '2026-09-12', FALSE)`);
  });

  const usual = async () =>
    (await getDb().query(`SELECT kind, params, dedupe_key FROM notifications WHERE kind IN ('usualSoon', 'usualLate') ORDER BY id`)) as {
      kind: string;
      params: { title: string; day: number; amount: string };
      dedupe_key: string;
    }[];
  const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh

  it('says nothing while the usual day is far off', async () => {
    await runReminders(getDb(), at('2026-10-05'));
    expect(await usual()).toEqual([]);
  });

  it('tells the parents two days before the usual day, once, however often the job runs', async () => {
    const first = await runReminders(getDb(), at('2026-10-10'));
    await runReminders(getDb(), at('2026-10-10'));
    await runReminders(getDb(), at('2026-10-11'));
    const sent = await usual();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'usualSoon', params: { title: 'Electricity bill', day: 12, amount: '$38.00' } });
    expect(first.keys.filter((k: string) => k.startsWith('usual:'))).toHaveLength(1);
    expect(renderNotification('en', 'usualSoon', sent[0].params).body).toBe(
      'Electricity bill: usually paid around day 12 of the month (about $38.00). Nothing recorded this month yet.',
    );
  });

  it('is sent to the parents’ Telegram as well, in their language', async () => {
    await runReminders(getDb(), at('2026-10-10'));
    expect(out.some((o) => o.chatId === DAD_CHAT && o.method === 'sendMessage' && /usually paid around day 12/.test(o.text ?? ''))).toBe(true);
    await setLanguage(dad, 'km');
    out.length = 0;
    await runReminders(getDb(), at('2026-10-19'));
    expect(out.some((o) => o.chatId === DAD_CHAT && /ជាធម្មតាបង់ត្រឹមថ្ងៃទី 12/.test(o.text ?? ''))).toBe(true);
  });

  it('asks once more when the usual day is well past and nothing is recorded', async () => {
    await runReminders(getDb(), at('2026-10-10'));
    await runReminders(getDb(), at('2026-10-16'));
    await runReminders(getDb(), at('2026-10-20'));
    expect((await usual()).map((n) => n.kind)).toEqual(['usualSoon', 'usualLate']);
  });

  it('makes up a missed day: the job did not run until the bill was already late', async () => {
    await runReminders(getDb(), at('2026-10-18'));
    expect((await usual()).map((n) => n.kind)).toEqual(['usualLate']);
  });

  it('says nothing once the bill has been recorded this month, and starts again next month', async () => {
    await getDb().query(
      `INSERT INTO expenses (id, title, amount, category, date, issubscription) VALUES ('e4', 'Electricity', 39, 'Electricity', '2026-10-09', FALSE)`,
    );
    await runReminders(getDb(), at('2026-10-10'));
    await runReminders(getDb(), at('2026-10-20'));
    expect(await usual()).toEqual([]);
    await runReminders(getDb(), at('2026-11-10'));
    expect((await usual()).map((n) => n.kind)).toEqual(['usualSoon']);
  });

  it('does not guess at something that is not a regular bill', async () => {
    await getDb().query(`DELETE FROM expenses WHERE id = 'e1'`);
    await runReminders(getDb(), at('2026-10-10'));
    expect(await usual()).toEqual([]);
  });
});
