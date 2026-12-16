import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { renderNotification } from '../shared/notifCopy';
import { estimate, type TripPlan } from '../shared/tripPlan';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const login = async (username: string, password: string) =>
  String((await call({ method: 'POST', url: '/api/auth/login', body: { username, password } })).headers['set-cookie']).split(';')[0];

describe('the Italy trip plan', () => {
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

  const get = (cookie = dad) => call({ url: '/api/trip-plan', cookie });
  const put = (cookie: string, plan: unknown, rev: number) => call({ method: 'PUT', url: '/api/trip-plan', cookie, body: { plan, rev } });
  const born = (id: string, name: string, role: string, dob: string) =>
    getDb().query(
      `INSERT INTO caregivers (id, name, role, phone, email, accesslevel, lastactive, dateofbirth) VALUES ($1,$2,$3,'','','Full','',$4)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, dateofbirth = EXCLUDED.dateofbirth`,
      [id, name, role, dob],
    );

  it('starts from the family profile without saving anything', async () => {
    await born('c1', 'Kosal (Dad)', 'Parent', '1988-01-01');
    await born('c2', 'Chanthy (Mom)', 'Parent', '1990-05-05');
    await born('c3', 'Vichea (Son)', 'Child', '2024-04-10');
    const first = await get();
    expect(first.status).toBe(200);
    expect(first.body.rev).toBe(0);
    expect(first.body.plan.travellers.map((t: { name: string }) => t.name).sort()).toEqual(['Chanthy', 'Kosal', 'Vichea']);
    expect(first.body.plan.cities.map((c: { name: string }) => c.name)).toEqual(['Rome', 'Florence', 'Venice']);
    expect((await getDb().query(`SELECT 1 FROM trip_plans`)).length).toBe(0);
  });

  it('requires a signed-in family member', async () => {
    expect((await call({ url: '/api/trip-plan' })).status).toBe(401);
    expect((await call({ method: 'PUT', url: '/api/trip-plan', body: {} })).status).toBe(401);
  });

  it('saves the first version, then each change as the next revision, and both parents see it', async () => {
    const { plan } = (await get()).body;
    const saved = await put(dad, { ...plan, title: 'Italy 2030', startMonth: 5 }, 0);
    expect(saved.status).toBe(200);
    expect(saved.body.rev).toBe(1);
    const again = await put(mom, { ...saved.body.plan, scenarioAge: 9 }, 1);
    expect(again.body.rev).toBe(2);
    const seen = (await get(dad)).body;
    expect(seen).toMatchObject({ rev: 2, plan: { title: 'Italy 2030', startMonth: 5, scenarioAge: 9 } });
  });

  it('refuses an edit made on an old copy and hands back the latest, so nothing is silently lost', async () => {
    const { plan } = (await get()).body;
    await put(dad, plan, 0); // rev 1
    await put(dad, { ...plan, title: 'Dad was here' }, 1); // rev 2
    const stale = await put(mom, { ...plan, title: 'Mom was here' }, 1);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'conflict', rev: 2, plan: { title: 'Dad was here' } });
    // Starting over from nothing while a plan exists is a conflict too.
    expect((await put(mom, plan, 0)).status).toBe(409);
    expect((await get()).body.plan.title).toBe('Dad was here');
  });

  it('refuses nonsense: negative money, impossible months, unknown people, a missing revision', async () => {
    const { plan } = (await get()).body;
    const bad = (over: object) => put(dad, { ...plan, ...over }, 0);
    expect((await bad({ assumptions: { ...plan.assumptions, flightAdultEur: -5 } })).status).toBe(400);
    expect((await bad({ assumptions: { ...plan.assumptions, usdPerEur: 0 } })).status).toBe(400);
    expect((await bad({ startMonth: 13 })).status).toBe(400);
    expect((await bad({ cities: [] })).status).toBe(400);
    expect((await bad({ childId: 'nobody' })).status).toBe(400);
    expect((await bad({ docs: [{ id: 'd', kind: 'passport', label: 'x', travellerId: 'nobody', status: 'todo' }] })).status).toBe(400);
    expect((await bad({ savingsGoalId: 'no-such-goal' })).status).toBe(400);
    expect((await call({ method: 'PUT', url: '/api/trip-plan', cookie: dad, body: { plan } })).status).toBe(400);
    expect((await call({ method: 'PUT', url: '/api/trip-plan', cookie: dad, body: { plan: { ...plan, id: 'other' }, rev: 0 } })).status).toBe(400);
  });

  describe('reminders for the checklist', () => {
    const inbox = async (cookie: string) =>
      ((await call({ url: '/api/notifications', cookie })).body.notifications as { kind: string; params: any; url: string }[]).filter(
        (n) => n.kind === 'tripTask',
      );

    /** A saved plan for a child born 2024-04-10 going in April 2030, with one task due on a chosen day. */
    const savePlanWith = async (dueOn: string, over: Partial<TripPlan['tasks'][number]> = {}) => {
      await born('c3', 'Vichea (Son)', 'Child', '2024-04-10');
      const { plan } = (await get()).body as { plan: TripPlan };
      const departure = estimate(plan, '2026-10-13', () => '2024-04-10').departure;
      const offsetDays = Math.round((Date.parse(departure) - Date.parse(dueOn)) / 86_400_000);
      const task = { id: 'tk1', key: 'tripTaskVfsBooking', title: '', offsetDays, done: false, ...over };
      await put(dad, { ...plan, scenarioAge: 6, startMonth: 4, tasks: [task] }, 0);
      return { departure, task };
    };

    it('tells both parents a week before a task is due and on the day, once each', async () => {
      await savePlanWith('2026-10-20');
      await runReminders(getDb(), new Date('2026-10-12T01:00:00Z')); // 8 days before
      expect(await inbox(dad)).toEqual([]);
      await runReminders(getDb(), new Date('2026-10-13T01:00:00Z'));
      await runReminders(getDb(), new Date('2026-10-13T01:00:00Z'));
      await runReminders(getDb(), new Date('2026-10-19T01:00:00Z'));
      await runReminders(getDb(), new Date('2026-10-20T01:00:00Z'));
      const list = await inbox(mom);
      expect(list.map((n) => n.params.days).sort((a, b) => a - b)).toEqual([0, 7]);
      expect(list[0]).toMatchObject({ url: '/trip', params: { titleKey: 'tripTaskVfsBooking', module: 'Planning' } });
    });

    it('says nothing about a task that is done, or once the trip has started', async () => {
      await savePlanWith('2026-10-20', { done: true });
      await runReminders(getDb(), new Date('2026-10-13T01:00:00Z'));
      expect(await inbox(dad)).toEqual([]);

      setDb(await memoryDb());
      dad = await login('Kosal', 'correct-horse-1');
      await savePlanWith('2030-04-10');
      await runReminders(getDb(), new Date('2031-01-01T01:00:00Z'));
      expect(await inbox(dad)).toEqual([]);
    });

    it('writes the built-in task names in each person’s language, and the family’s own words when they changed one', () => {
      const params = { title: '', titleKey: 'tripTaskVfsBooking', days: 7, module: 'Planning' as const };
      expect(renderNotification('en', 'tripTask', params).body).toMatch(/^Trip plan: .+ is due in 7 days$/);
      expect(renderNotification('km', 'tripTask', params).body).toContain('ក្នុង 7 ថ្ងៃ');
      expect(renderNotification('en', 'tripTask', { title: 'Buy gelato', days: 0, module: 'Planning' }).body).toBe('Trip plan: Buy gelato is due today');
    });
  });
});
