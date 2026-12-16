import { describe, expect, it } from 'vitest';
import {
  assigneeFor,
  type Chore,
  choreHealth,
  choreProblem,
  dueDate,
  fallsOn,
  isDueOn,
  isoWeekday,
  isValidRecurrence,
  minutesOf,
  nextDue,
  type Recurrence,
} from '../shared/chores';
import { phnomPenhMinutes } from '../shared/dates';

const chore = (recurrence: Recurrence, over: Partial<Chore> = {}): Chore => ({
  id: 'c1',
  title: 'Bin collection',
  kind: 'chore',
  recurrence,
  time: '07:00',
  startDate: '2026-10-01',
  assignees: [],
  rotate: false,
  remindBefore: 0,
  active: true,
  ...over,
});

describe('weekdays', () => {
  it('numbers Monday 1 to Sunday 7', () => {
    expect(isoWeekday('2026-10-12')).toBe(1); // a Monday
    expect(isoWeekday('2026-10-18')).toBe(7); // a Sunday
    expect(isoWeekday('2026-10-16')).toBe(5);
  });
});

describe('calendar schedules', () => {
  it('daily falls every day from the start date, and not before or after the end', () => {
    const c = chore({ type: 'daily' }, { startDate: '2026-10-05', endDate: '2026-10-07' });
    expect(['2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'].map((d) => fallsOn(c, d))).toEqual([false, true, true, true, false]);
  });

  it('weekly falls on the chosen weekdays only', () => {
    const c = chore({ type: 'weekly', days: [2, 5] }); // Tuesday and Friday
    const days = Array.from({ length: 7 }, (_, i) => `2026-10-${String(12 + i).padStart(2, '0')}`);
    expect(days.filter((d) => fallsOn(c, d))).toEqual(['2026-10-13', '2026-10-16']);
  });

  it('monthly falls on its day, and the 31st falls on the last day of a shorter month', () => {
    const c = chore({ type: 'monthly', day: 31 }, { startDate: '2026-01-01' });
    expect(fallsOn(c, '2026-10-31')).toBe(true);
    expect(fallsOn(c, '2026-11-30')).toBe(true);
    expect(fallsOn(c, '2026-11-29')).toBe(false);
    expect(fallsOn(c, '2028-02-29')).toBe(true); // a leap year
    expect(fallsOn(c, '2027-02-28')).toBe(true);
  });

  it('every N days or weeks counts from the start date', () => {
    const everyTen = chore({ type: 'every', every: 10, unit: 'days' }, { startDate: '2026-10-01' });
    expect(['2026-10-01', '2026-10-11', '2026-10-21', '2026-10-10', '2026-09-21'].map((d) => fallsOn(everyTen, d))).toEqual([true, true, true, false, false]);
    const fortnight = chore({ type: 'every', every: 2, unit: 'weeks' }, { startDate: '2026-10-05' });
    expect(['2026-10-05', '2026-10-12', '2026-10-19'].map((d) => fallsOn(fortnight, d))).toEqual([true, false, true]);
  });

  it('every N months keeps the day of the start date (clamped in a short month)', () => {
    const quarterly = chore({ type: 'every', every: 3, unit: 'months' }, { startDate: '2026-01-31' });
    expect(fallsOn(quarterly, '2026-01-31')).toBe(true);
    expect(fallsOn(quarterly, '2026-04-30')).toBe(true); // April has 30 days
    expect(fallsOn(quarterly, '2026-07-31')).toBe(true);
    expect(fallsOn(quarterly, '2026-02-28')).toBe(false);
    expect(fallsOn(quarterly, '2026-05-31')).toBe(false);
  });

  it('finds the next day it is due, from today or later', () => {
    const c = chore({ type: 'weekly', days: [2, 5] });
    expect(nextDue(c, '2026-10-13')).toBe('2026-10-13'); // today counts
    expect(nextDue(c, '2026-10-14')).toBe('2026-10-16');
    expect(nextDue(c, '2026-10-17')).toBe('2026-10-20');
    expect(nextDue(chore({ type: 'daily' }, { active: false }), '2026-10-13')).toBeNull();
    expect(nextDue(chore({ type: 'daily' }, { endDate: '2026-10-10' }), '2026-10-13')).toBeNull();
    expect(nextDue(chore({ type: 'daily' }, { startDate: '2026-12-01' }), '2026-10-13')).toBe('2026-12-01');
  });
});

describe('after done schedules', () => {
  const water = (lastDoneOn: string | null, over: Partial<Chore> = {}) =>
    chore({ type: 'afterDone', every: 7, unit: 'days' }, { title: 'Drinking water', kind: 'supply', startDate: '2026-10-01', lastDoneOn, ...over });

  it('counts from the last time it was done, so a late delivery moves the next one', () => {
    expect(dueDate(water('2026-10-10'))).toBe('2026-10-17');
    expect(dueDate(water('2026-10-14'))).toBe('2026-10-21');
  });

  it('is due from the start date until it is first done', () => {
    expect(dueDate(water(null))).toBe('2026-10-01');
    expect(isDueOn(water(null), '2026-10-05')).toBe(true);
  });

  it('is due on its day and every day after until done, never before', () => {
    const c = water('2026-10-10');
    expect([isDueOn(c, '2026-10-16'), isDueOn(c, '2026-10-17'), isDueOn(c, '2026-10-20')]).toEqual([false, true, true]);
    expect(nextDue(c, '2026-10-12')).toBe('2026-10-17');
    expect(nextDue(c, '2026-10-20')).toBe('2026-10-20'); // overdue: today
  });

  it('steps in weeks and months', () => {
    expect(dueDate(chore({ type: 'afterDone', every: 2, unit: 'weeks' }, { lastDoneOn: '2026-10-01' }))).toBe('2026-10-15');
    expect(dueDate(chore({ type: 'afterDone', every: 3, unit: 'months' }, { lastDoneOn: '2026-10-31' }))).toBe('2027-01-31');
    expect(dueDate(chore({ type: 'afterDone', every: 1, unit: 'months' }, { startDate: '2026-01-01', lastDoneOn: '2026-01-31' }))).toBe('2026-02-28');
    // Never before the start date.
    expect(dueDate(chore({ type: 'afterDone', every: 1, unit: 'days' }, { startDate: '2026-10-20', lastDoneOn: '2026-10-01' }))).toBe('2026-10-20');
  });

  it('has no due day once it has ended, and calendar schedules have none of this kind', () => {
    expect(dueDate(water('2026-10-10', { endDate: '2026-10-12' }))).toBeNull();
    expect(dueDate(chore({ type: 'daily' }))).toBeNull();
  });
});

describe('who is asked', () => {
  it('asks nobody in particular when no one is listed, the first when not taking turns, and each in turn when rotating', () => {
    expect(assigneeFor({ assignees: [], rotate: true }, 3)).toBeNull();
    expect([0, 1, 2].map((i) => assigneeFor({ assignees: ['dad', 'mom'], rotate: false }, i))).toEqual(['dad', 'dad', 'dad']);
    expect([0, 1, 2, 3].map((i) => assigneeFor({ assignees: ['dad', 'mom'], rotate: true }, i))).toEqual(['dad', 'mom', 'dad', 'mom']);
  });
});

describe('validation', () => {
  it('accepts sensible schedules and refuses nonsense', () => {
    expect(isValidRecurrence({ type: 'weekly', days: [1, 3, 5] })).toBe(true);
    expect(isValidRecurrence({ type: 'weekly', days: [] })).toBe(false);
    expect(isValidRecurrence({ type: 'weekly', days: [0] })).toBe(false);
    expect(isValidRecurrence({ type: 'weekly', days: [8] })).toBe(false);
    expect(isValidRecurrence({ type: 'monthly', day: 0 })).toBe(false);
    expect(isValidRecurrence({ type: 'monthly', day: 32 })).toBe(false);
    expect(isValidRecurrence({ type: 'every', every: 0, unit: 'days' })).toBe(false);
    expect(isValidRecurrence({ type: 'every', every: 400, unit: 'days' })).toBe(false);
    expect(isValidRecurrence({ type: 'afterDone', every: 1.5, unit: 'days' })).toBe(false);
  });

  it('names what is wrong with a chore', () => {
    expect(choreProblem(chore({ type: 'daily' }))).toBeNull();
    expect(choreProblem(chore({ type: 'daily' }, { title: '  ' }))).toMatch(/name/);
    expect(choreProblem(chore({ type: 'daily' }, { time: '7am' }))).toMatch(/HH:MM/);
    expect(choreProblem(chore({ type: 'daily' }, { time: '24:00' }))).toMatch(/HH:MM/);
    expect(choreProblem(chore({ type: 'daily' }, { startDate: '2026-02-30' }))).toMatch(/start date/);
    expect(choreProblem(chore({ type: 'daily' }, { endDate: '2026-09-01' }))).toMatch(/end date/);
    expect(choreProblem(chore({ type: 'weekly', days: [] }))).toMatch(/schedule/);
    expect(choreProblem(chore({ type: 'daily' }, { remindBefore: 40 }))).toMatch(/heads-up/);
  });

  it('reads times', () => {
    expect(minutesOf('07:30')).toBe(450);
    // 2026-10-16 00:30 UTC is 07:30 in Phnom Penh.
    expect(phnomPenhMinutes(new Date('2026-10-16T00:30:00Z'))).toBe(450);
    expect(phnomPenhMinutes(new Date('2026-10-16T17:30:00Z'))).toBe(30); // 00:30 the next day
  });
});

describe('how the household is doing', () => {
  const run = (dueDate: string, status: 'open' | 'done' | 'skipped') => ({ dueDate, status });
  const today = '2026-10-16';

  it('counts the last 30 days: how many were done, what is open, and what is late', () => {
    const health = choreHealth(
      [
        run('2026-10-16', 'open'), // today, still open
        run('2026-10-15', 'open'), // late
        run('2026-10-14', 'done'),
        run('2026-10-13', 'done'),
        run('2026-10-12', 'skipped'),
        run('2026-09-17', 'done'), // 29 days ago: counts
        run('2026-09-16', 'done'), // 30 days ago: too old
      ],
      today,
    );
    expect(health).toEqual({ done: 3, total: 6, open: 2, overdue: 1, percent: 50 });
  });

  it('has no percentage before anything fell due', () => {
    expect(choreHealth([], today)).toEqual({ done: 0, total: 0, open: 0, overdue: 0, percent: null });
  });

  it('does not count a run that falls in the future', () => {
    expect(choreHealth([run('2026-10-20', 'open')], today).total).toBe(0);
  });
});
