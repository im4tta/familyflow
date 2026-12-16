import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { monthSpending } from '../api/_lib/budget';
import { getDb, setDb } from '../api/_lib/db';
import { runReminders } from '../api/_lib/reminders';
import handler from '../api/index';
import { addDays, phnomPenhDate, toISODate } from '../shared/dates';
import { type Captured, memoryDb, mkReq, mkRes } from './helpers';

vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async () => {} } }));

const call = async (o: { method?: string; url: string; body?: unknown; cookie?: string }): Promise<Captured> => {
  const { res, out } = mkRes();
  await handler(mkReq(o), res);
  return out;
};
const login = async (username: string, password: string) =>
  String((await call({ method: 'POST', url: '/api/auth/login', body: { username, password } })).headers['set-cookie']).split(';')[0];

const settings = (monthlyBudget: number) => ({
  font: 'sans',
  density: 'comfortable',
  accentColor: 'rust',
  glassIntensity: 'high',
  cornerRadius: 'large',
  appStyle: 'glass',
  language: 'en',
  monthlyBudget,
  liveBackground: 'none',
});
const expense = (id: string, amount: number, date: string, category = 'Food') => ({ id, title: id, amount, category, date, isSubscription: false });

describe('spending alerts', () => {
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

  const alerts = async (cookie: string, kind: string) =>
    ((await call({ url: '/api/notifications', cookie })).body.notifications as { kind: string; params: any }[]).filter((n) => n.kind === kind);

  it('warns the family once at 80% and once at 100% of the monthly budget', async () => {
    const today = toISODate(phnomPenhDate());
    await call({ method: 'PUT', url: '/api/settings', cookie: dad, body: settings(100) });
    await call({ method: 'PUT', url: '/api/data/expenses/a', cookie: dad, body: expense('a', 50, today) });
    expect(await alerts(mom, 'budgetWarning')).toEqual([]);

    await call({ method: 'PUT', url: '/api/data/expenses/b', cookie: dad, body: expense('b', 35, today) });
    expect(await alerts(mom, 'budgetWarning')).toMatchObject([{ params: { percent: 85, amount: '$85.00', total: '$100.00' } }]);

    await call({ method: 'PUT', url: '/api/data/expenses/c', cookie: dad, body: expense('c', 3, today) });
    expect(await alerts(mom, 'budgetWarning')).toHaveLength(1);

    await call({ method: 'PUT', url: '/api/data/expenses/d', cookie: dad, body: expense('d', 20, today) });
    const warnings = await alerts(dad, 'budgetWarning');
    expect(warnings.map((w) => w.params.percent)).toEqual([108, 85]);
  });

  it('counts what the app shows as spent: not the master row of a subscription, not payments dated in the future', async () => {
    const today = toISODate(phnomPenhDate());
    await call({ method: 'PUT', url: '/api/settings', cookie: dad, body: settings(100) });
    const insert = (id: string, amount: number, date: string, subscription: boolean) =>
      getDb().query(`INSERT INTO expenses (id, title, amount, category, date, issubscription) VALUES ($1, $1, $2, 'Bills', $3, $4)`, [
        id,
        amount,
        date,
        subscription,
      ]);
    await insert('master', 90, today, true);
    await insert('later', 500, addDays(today, 40), false);

    await call({ method: 'PUT', url: '/api/data/expenses/a', cookie: dad, body: expense('a', 10, today) });
    expect(await alerts(mom, 'budgetWarning')).toEqual([]);
    expect((await monthSpending(getDb())).total).toBe(10);

    await call({ method: 'PUT', url: '/api/data/expenses/b', cookie: dad, body: expense('b', 75, today) });
    expect(await alerts(mom, 'budgetWarning')).toMatchObject([{ params: { percent: 85, amount: '$85.00' } }]);
  });

  it('says nothing when no budget is set', async () => {
    await call({ method: 'PUT', url: '/api/data/expenses/a', cookie: dad, body: expense('a', 5000, toISODate(phnomPenhDate())) });
    expect(await alerts(mom, 'budgetWarning')).toEqual([]);
  });

  it('sends last week’s summary on Monday morning only', async () => {
    // Monday 5 October 2026, 08:00 in Phnom Penh.
    const monday = new Date('2026-10-05T01:00:00Z');
    await call({ method: 'PUT', url: '/api/data/expenses/w1', cookie: dad, body: expense('w1', 30, '2026-09-28', 'Food') });
    await call({ method: 'PUT', url: '/api/data/expenses/w2', cookie: dad, body: expense('w2', 12.5, '2026-10-04', 'Gas') });
    await call({ method: 'PUT', url: '/api/data/expenses/old', cookie: dad, body: expense('old', 99, '2026-09-27', 'Toys') });

    await runReminders(getDb(), new Date('2026-10-06T01:00:00Z')); // a Tuesday: nothing
    expect(await alerts(mom, 'weeklySummary')).toEqual([]);

    await runReminders(getDb(), monday);
    await runReminders(getDb(), monday);
    expect(await alerts(mom, 'weeklySummary')).toMatchObject([{ params: { amount: '$42.50', category: 'Food', total: '$12.50' } }]);
  });
});
