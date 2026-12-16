import { describe, expect, it } from 'vitest';
import { daysLeft, documentReminder, documentStatus, sortDocuments } from '../shared/documents';
import { goalProgress, looksDone, sortGoals } from '../shared/goals';
import { leadReminder } from '../shared/leadTimes';
import { documentSchema, type FamilyDocument, type Goal, goalSchema } from '../shared/records';

const doc = (over: Partial<FamilyDocument> = {}): FamilyDocument => ({ id: 'd', title: 'Passport', category: 'identity', ...over });
const goal = (over: Partial<Goal> = {}): Goal => ({ id: 'g', title: 'Trip', category: 'travel', status: 'active', ...over });
const today = '2026-10-20';

describe('reminders at lead times', () => {
  it('sends the nearest lead time reached, once each, and never after the date', () => {
    const at = (day: string) => leadReminder('2026-11-20', [30, 7, 0], day);
    expect(at('2026-10-20')).toBeNull(); // 31 days ahead: the 30-day lead is not reached yet
    expect(at('2026-10-21')).toEqual({ stage: 'r30', days: 30 });
    expect(at('2026-11-14')).toEqual({ stage: 'r7', days: 6 });
    expect(at('2026-11-20')).toEqual({ stage: 'r0', days: 0 });
    expect(at('2026-11-21')).toBeNull();
    expect(leadReminder('2026-11-20', [], '2026-11-19')).toBeNull();
  });
});

describe('documents and their expiry', () => {
  it('says whether a document is valid, expiring soon, expired, or never expires', () => {
    expect(documentStatus(doc({ expiry: '2026-10-19' }), today)).toBe('expired');
    expect(documentStatus(doc({ expiry: '2026-10-20' }), today)).toBe('soon');
    expect(documentStatus(doc({ expiry: '2027-01-18' }), today)).toBe('soon');
    expect(documentStatus(doc({ expiry: '2027-01-19' }), today)).toBe('valid');
    expect(documentStatus(doc(), today)).toBe('noExpiry');
    expect(daysLeft(doc({ expiry: '2026-10-25' }), today)).toBe(5);
    expect(daysLeft(doc({ expiry: '2026-10-15' }), today)).toBe(-5);
    expect(daysLeft(doc(), today)).toBeNull();
  });

  it('lists expired first, then soonest to expire, then those with no expiry', () => {
    const list = [
      doc({ id: 'a', title: 'Insurance' }),
      doc({ id: 'b', title: 'Visa', expiry: '2027-03-01' }),
      doc({ id: 'c', title: 'ID', expiry: '2026-01-01' }),
      doc({ id: 'd', title: 'Car', expiry: '2026-12-01' }),
    ];
    expect(sortDocuments(list).map((d) => d.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('reminds at the default lead times when no reminder date is set', () => {
    const at = (day: string) => documentReminder(doc({ expiry: '2026-11-20' }), day);
    expect(at('2026-10-20')).toBeNull();
    expect(at('2026-10-21')).toMatchObject({ stage: 'r30', days: 30, expired: false });
    expect(at('2026-11-13')).toMatchObject({ stage: 'r7', days: 7 });
    expect(at('2026-11-20')).toMatchObject({ stage: 'r0', days: 0 });
  });

  it('reminds at the chosen date and on the day when one is set', () => {
    const d = doc({ expiry: '2026-11-20', reminderDate: '2026-11-01' });
    expect(documentReminder(d, '2026-10-31')).toBeNull();
    expect(documentReminder(d, '2026-11-01')).toMatchObject({ stage: 'r19', days: 19 });
    expect(documentReminder(d, '2026-11-15')).toMatchObject({ stage: 'r19' });
    expect(documentReminder(d, '2026-11-20')).toMatchObject({ stage: 'r0' });
  });

  it('mentions an expired document once for a month, and not one that never expires', () => {
    expect(documentReminder(doc({ expiry: '2026-10-10' }), today)).toEqual({ stage: 'expired', days: 10, expired: true });
    expect(documentReminder(doc({ expiry: '2026-08-01' }), today)).toBeNull();
    expect(documentReminder(doc(), today)).toBeNull();
  });

  it('refuses a reminder after the expiry', () => {
    expect(documentSchema.safeParse(doc({ expiry: '2026-11-20', reminderDate: '2026-11-21' })).success).toBe(false);
    expect(documentSchema.safeParse(doc({ expiry: '2026-11-20', reminderDate: '2026-11-01' })).success).toBe(true);
  });
});

describe('goals and how far along they are', () => {
  it('follows the steps first', () => {
    const g = goal({
      steps: [
        { id: '1', title: 'Book', done: true },
        { id: '2', title: 'Pack', done: false },
        { id: '3', title: 'Go', done: false },
      ],
      progress: 90,
      savingsGoalId: 's',
    });
    expect(goalProgress(g, { savings: { balance: 50, target: 100 } })).toEqual({ percent: 33, source: 'steps', done: 1, total: 3 });
  });

  it('then the savings goal it follows', () => {
    expect(goalProgress(goal({ savingsGoalId: 's' }), { savings: { balance: 250, target: 1000 } })).toEqual({ percent: 25, source: 'savings' });
    expect(goalProgress(goal({ savingsGoalId: 's' }), { savings: { balance: 5000, target: 1000 } }).percent).toBe(100);
    // a savings goal with no target, or one that is gone, cannot give a percentage
    expect(goalProgress(goal({ savingsGoalId: 's', progress: 40 }), { savings: { balance: 5, target: null } })).toEqual({ percent: 40, source: 'manual' });
    expect(goalProgress(goal({ savingsGoalId: 's', progress: 40 }), { savings: null })).toEqual({ percent: 40, source: 'manual' });
  });

  it('then the loan it follows, then the figure entered by hand', () => {
    expect(goalProgress(goal({ loanId: 'house-loan' }), { loanProgress: 12.4 })).toEqual({ percent: 12, source: 'loan' });
    expect(goalProgress(goal({ progress: 65 }))).toEqual({ percent: 65, source: 'manual' });
    expect(goalProgress(goal())).toEqual({ percent: 0, source: 'manual' });
    expect(goalProgress(goal({ status: 'done' }))).toEqual({ percent: 100, source: 'manual' });
  });

  it('offers to finish a goal that reached 100% and is still active', () => {
    expect(looksDone(goal(), { percent: 100, source: 'manual' })).toBe(true);
    expect(looksDone(goal(), { percent: 99, source: 'manual' })).toBe(false);
    expect(looksDone(goal({ status: 'done' }), { percent: 100, source: 'manual' })).toBe(false);
  });

  it('lists active goals by target date, then paused, then done', () => {
    const list = [
      goal({ id: 'a', title: 'A', status: 'done' }),
      goal({ id: 'b', title: 'B', targetDate: '2027-05-01' }),
      goal({ id: 'c', title: 'C' }),
      goal({ id: 'd', title: 'D', targetDate: '2026-12-01' }),
      goal({ id: 'e', title: 'E', status: 'paused' }),
    ];
    expect(sortGoals(list).map((g) => g.id)).toEqual(['d', 'b', 'c', 'e', 'a']);
  });

  it('accepts a goal about a child and refuses unknown kinds', () => {
    expect(goalSchema.safeParse(goal({ childId: 'son', steps: [{ id: '1', title: 'x', done: false }] })).success).toBe(true);
    expect(goalSchema.safeParse({ ...goal(), category: 'rocket' }).success).toBe(false);
    expect(goalSchema.safeParse({ ...goal(), progress: 120 }).success).toBe(false);
  });
});
