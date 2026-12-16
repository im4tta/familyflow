import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { renderNotification } from '../shared/notifCopy';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const login = async (username: string, password: string) =>
  String((await call({ method: 'POST', url: '/api/auth/login', body: { username, password } })).headers['set-cookie']).split(';')[0];

const wedding = (over: Record<string, unknown> = {}) => ({
  id: 'wed',
  kind: 'wedding',
  title: 'Wedding anniversary',
  date: '2018-12-08',
  yearly: true,
  remindDays: [14, 7, 1, 0],
  ...over,
});

describe('family dates', () => {
  let dad = '';
  let mom = '';
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
    process.env.FAMILY_USERS = JSON.stringify([
      { username: 'Kosal', name: 'Dad', role: 'Admin', password: 'correct-horse-1' },
      { username: 'Chanthy', name: 'Mom', role: 'User', password: 'battery-staple-2' },
    ]);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
    dad = await login('Kosal', 'correct-horse-1');
    mom = await login('Chanthy', 'battery-staple-2');
  });

  const put = (cookie: string, body: unknown, id = (body as { id: string }).id) => call({ method: 'PUT', url: `/api/dates/${id}`, cookie, body });
  const inbox = async (cookie: string) =>
    ((await call({ url: '/api/notifications', cookie })).body.notifications as { kind: string; params: any; url: string }[]).filter(
      (n) => n.kind === 'birthday' || n.kind === 'familyDate',
    );
  const bornOn = (id: string, name: string, dob: string) =>
    getDb().query(`INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth) VALUES ($1,$2,'Parent','','','Full','',$3)`, [
      id,
      name,
      dob,
    ]);

  it('saves, lists, edits and deletes a date; both parents see it', async () => {
    expect((await put(dad, wedding())).status).toBe(200);
    expect((await call({ url: '/api/dates', cookie: mom })).body.dates).toMatchObject([
      { id: 'wed', kind: 'wedding', date: '2018-12-08', remindDays: [14, 7, 1, 0] },
    ]);

    const edited = await put(mom, wedding({ title: 'Our wedding day', remindDays: [1, 30, 7, 7] }));
    expect(edited.body.dates).toMatchObject([{ title: 'Our wedding day', remindDays: [30, 7, 1] }]);

    const gone = await call({ method: 'DELETE', url: '/api/dates/wed', cookie: dad });
    expect(gone.body.dates).toEqual([]);
  });

  it('refuses impossible dates, empty titles, absurd lead times and strangers', async () => {
    expect((await put(dad, wedding({ date: '2026-02-30' }))).status).toBe(400);
    expect((await put(dad, wedding({ date: 'banana' }))).status).toBe(400);
    expect((await put(dad, wedding({ title: '   ' }))).status).toBe(400);
    expect((await put(dad, wedding({ kind: 'party' }))).status).toBe(400);
    expect((await put(dad, wedding({ remindDays: [400] }))).status).toBe(400);
    expect((await put(dad, wedding({ remindDays: [-1] }))).status).toBe(400);
    expect((await put(dad, wedding(), 'other-id')).status).toBe(400); // id must match the URL
    expect((await call({ url: '/api/dates' })).status).toBe(401);
    expect((await call({ method: 'PUT', url: '/api/dates/wed', body: wedding() })).status).toBe(401);
  });

  it('keeps the family’s birthday reminder days, with a sensible default', async () => {
    expect((await call({ url: '/api/dates', cookie: dad })).body.birthdayRemindDays).toEqual([7, 1, 0]);
    const saved = await call({ method: 'PUT', url: '/api/dates-settings', cookie: mom, body: { birthdayRemindDays: [2, 14, 0] } });
    expect(saved.body.birthdayRemindDays).toEqual([14, 2, 0]);
    expect((await call({ url: '/api/dates', cookie: dad })).body.birthdayRemindDays).toEqual([14, 2, 0]);
    expect((await call({ method: 'PUT', url: '/api/dates-settings', cookie: dad, body: { birthdayRemindDays: [99] } })).status).toBe(400);
  });

  it('reminds everyone about a birthday a week before, the day before and on the day, once each', async () => {
    await bornOn('p1', 'Chanthy (Mom)', '1990-10-20');
    const at = (day: string) => new Date(`${day}T01:00:00Z`); // 08:00 in Phnom Penh
    await runReminders(getDb(), at('2026-10-12')); // 8 days before: too early
    expect(await inbox(dad)).toEqual([]);

    await runReminders(getDb(), at('2026-10-13'));
    await runReminders(getDb(), at('2026-10-13')); // the cron may run twice
    expect(await inbox(dad)).toHaveLength(1);
    expect((await inbox(dad))[0]).toMatchObject({ kind: 'birthday', url: '/dates', params: { name: 'Chanthy', days: 7, years: 36 } });

    await runReminders(getDb(), at('2026-10-14')); // 6 days: same stage, nothing new
    await runReminders(getDb(), at('2026-10-19'));
    await runReminders(getDb(), at('2026-10-20'));
    expect((await inbox(mom)).map((n) => n.params.days).sort()).toEqual([0, 1, 7]);
  });

  it('catches up a reminder the cron missed, but only once', async () => {
    await put(dad, wedding({ date: '2018-10-20', remindDays: [14, 7, 0] }));
    await runReminders(getDb(), new Date('2026-10-16T01:00:00Z')); // 4 days out; the 7-day day was missed
    await runReminders(getDb(), new Date('2026-10-17T01:00:00Z'));
    const list = await inbox(dad);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'familyDate', params: { title: 'Wedding anniversary', days: 4, years: 8, dateKind: 'wedding' } });
  });

  it('does nothing for a one-off date in the past and for dates further away than any lead time', async () => {
    await put(dad, wedding({ id: 'past', yearly: false, date: '2025-05-05' }));
    await put(dad, wedding({ id: 'far', date: '2018-12-08' }));
    await runReminders(getDb(), new Date('2026-10-13T01:00:00Z'));
    expect(await inbox(dad)).toEqual([]);
  });

  it('writes the reminder in each person’s language', () => {
    const p = { name: 'Chanthy', title: 'Chanthy', days: 7, years: 36, module: 'Dates' as const };
    expect(renderNotification('en', 'birthday', p)).toEqual({ title: 'Family dates', body: "Chanthy's birthday is in 7 days (turning 36)" });
    expect(renderNotification('en', 'birthday', { ...p, days: 0 }).body).toBe("Today is Chanthy's birthday 🎂 Turning 36!");
    expect(renderNotification('en', 'familyDate', { title: 'Wedding anniversary', days: 1, years: 8, module: 'Dates' }).body).toBe(
      'Wedding anniversary (8 years) is tomorrow',
    );
    expect(renderNotification('en', 'familyDate', { title: 'Wedding anniversary', days: 0, years: 1, module: 'Dates' }).body).toBe(
      'Today: Wedding anniversary (1 year) 💞',
    );
    expect(renderNotification('km', 'birthday', p).body).toContain('Chanthy');
    expect(renderNotification('km', 'birthday', p).body).toContain('36');
    expect(renderNotification('km', 'birthday', p).title).toBe('ថ្ងៃសំខាន់ៗរបស់គ្រួសារ');
  });
});
