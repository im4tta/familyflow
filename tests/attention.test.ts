import { describe, expect, it } from 'vitest';
import { attention } from '../shared/attention';
import { buildSchedule, type Loan, paymentFor } from '../shared/loans';
import type { Assignment, FamilyDocument, Goal, SchoolEvent } from '../shared/records';

const today = '2026-10-20';
const names = new Map([
  ['son', 'Vichea'],
  ['mum', 'Chanthy'],
]);
const loan = (over: Partial<Loan> = {}): Loan => ({
  id: 'car',
  kind: 'car',
  name: 'Car loan',
  currency: 'USD',
  principal: 12000,
  annualRate: 8,
  termMonths: 48,
  startDate: '2026-10-25',
  fees: [],
  remindDays: [3, 0],
  ...over,
});
const work = (id: string, dueDate: string, over: Partial<Assignment> = {}): Assignment => ({
  id,
  childId: 'son',
  title: id,
  dueDate,
  status: 'not_started',
  priority: 'normal',
  ...over,
});
const event = (id: string, date: string): SchoolEvent => ({ id, childId: 'son', kind: 'exam', title: id, date, remindDays: [] });
const doc = (id: string, expiry?: string, over: Partial<FamilyDocument> = {}): FamilyDocument => ({ id, title: id, category: 'identity', expiry, ...over });
const goal = (id: string, targetDate?: string, over: Partial<Goal> = {}): Goal => ({
  id,
  title: id,
  category: 'family',
  status: 'active',
  targetDate,
  ...over,
});

describe('what needs attention', () => {
  it('has nothing to say when nothing is due', () => {
    expect(attention({}, today)).toEqual([]);
    expect(
      attention(
        {
          loans: [loan({ startDate: '2027-03-01' })],
          assignments: [work('far', '2026-12-01')],
          documents: [doc('later', '2027-06-01'), doc('none')],
          goals: [goal('x', '2027-01-01')],
        },
        today,
      ),
    ).toEqual([]);
  });

  it('puts the late first, then today, then soon, each by date', () => {
    const items = attention(
      {
        loans: [loan()],
        payments: [],
        assignments: [work('late-hw', '2026-10-18'), work('today-hw', '2026-10-20'), work('tomorrow-hw', '2026-10-21'), work('later-hw', '2026-10-25')],
        events: [event('exam', '2026-10-22'), event('past', '2026-10-01')],
        documents: [doc('expired', '2026-10-10'), doc('soon', '2026-11-10')],
        goals: [goal('g', '2026-10-30')],
        names,
      },
      today,
    );
    expect(items.map((i) => `${i.severity}:${i.id}`)).toEqual([
      'late:expired',
      'late:late-hw',
      'today:today-hw',
      'soon:tomorrow-hw',
      'soon:exam',
      'soon:car',
      'soon:g',
      'soon:soon',
    ]);
    expect(items.find((i) => i.id === 'late-hw')).toMatchObject({ kind: 'homeworkLate', who: 'Vichea', days: -2, area: 'Education' });
    expect(items.find((i) => i.id === 'car')).toMatchObject({ kind: 'loanDue', days: 5, area: 'Loans' });
  });

  it('shows one line per loan with how many instalments are behind', () => {
    const plan = buildSchedule({ principal: 12000, annualRate: 8, termMonths: 48, startDate: '2026-07-25', currency: 'USD' });
    const items = attention({ loans: [loan({ startDate: '2026-07-25' })], payments: [paymentFor(plan[0], 'car')] }, today);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'loanLate', severity: 'late', count: 2, date: '2026-08-25' });
  });

  it('leaves out finished homework, closed loans, finished goals and what is too old to mention', () => {
    const items = attention(
      {
        loans: [loan({ closedOn: '2026-09-01', startDate: '2026-07-25' })],
        assignments: [work('done', '2026-10-20', { status: 'completed' }), work('sent', '2026-10-20', { status: 'submitted' }), work('ancient', '2026-08-01')],
        documents: [doc('ancient-doc', '2026-06-01')],
        goals: [goal('finished', '2026-10-21', { status: 'done' }), goal('paused', '2026-10-21', { status: 'paused' }), goal('ancient-goal', '2026-08-01')],
      },
      today,
    );
    expect(items).toEqual([]);
  });

  it('names whose document it is', () => {
    const [item] = attention({ documents: [doc('passport', '2026-11-01', { memberId: 'mum' })], names }, today);
    expect(item).toMatchObject({ kind: 'documentExpiring', who: 'Chanthy', days: 12 });
  });
});
