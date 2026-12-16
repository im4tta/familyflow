import { describe, expect, it } from 'vitest';
import { similarCaregivers, similarExpenses, similarGrowth, similarHealthRecords, similarMilestones, similarTrips } from '../shared/duplicates';
import { refillStats } from '../shared/gas';
import type { Caregiver, Expense } from '../shared/types';

const expense = (id: string, over: Partial<Expense> = {}): Expense => ({
  id,
  title: 'Coffee',
  amount: 3.5,
  category: 'Food',
  date: '2026-10-07',
  isSubscription: false,
  ...over,
});

describe('warning before saving something already there', () => {
  it('flags the same spending typed twice on one day', () => {
    const saved = [expense('a')];
    expect(similarExpenses(expense('new'), saved).map((e) => e.id)).toEqual(['a']);
    // A different name in the same category still counts; a different amount, day or category does not.
    expect(similarExpenses(expense('new', { title: 'Latte' }), saved)).toHaveLength(1);
    expect(similarExpenses(expense('new', { amount: 4 }), saved)).toHaveLength(0);
    expect(similarExpenses(expense('new', { date: '2026-10-06' }), saved)).toHaveLength(0);
    expect(similarExpenses(expense('new', { category: 'Shopping', title: 'Socks' }), saved)).toHaveLength(0);
    // Editing a record never warns about itself.
    expect(similarExpenses(expense('a'), saved)).toHaveLength(0);
  });

  it('flags a refill typed in after the bank line was imported, in riel', () => {
    const bank = expense('stmt-1', {
      title: 'Kampuchea Tela',
      amount: 21.73,
      category: 'Gas',
      date: '2026-10-06',
      source: 'statement',
      ref: '100FT1',
      details: 'PURCHASE AT KAMPUCHEA TELA ORIGINAL AMOUNT 88,000.00 KHR REF# 100FT1',
    });
    const typed = expense('new', { title: 'Gas', amount: 22, currency: 'KHR', category: 'Gas', date: '2026-10-07', liters: 25 });
    expect(similarExpenses(typed, [bank]).map((e) => e.id)).toEqual(['stmt-1']);
  });

  it('checks subscriptions by name', () => {
    const netflix = expense('n', { title: 'Netflix', isSubscription: true, amount: 15.49 });
    expect(similarExpenses(expense('new', { title: 'netflix', isSubscription: true, amount: 9.99 }), [netflix])).toHaveLength(1);
    // A renewal on the same day as a typed payment is a plain expense check, not a subscription one.
    expect(similarExpenses(expense('new', { title: 'Netflix', amount: 15.49 }), [netflix])).toHaveLength(0);
  });

  it('checks health records, growth, milestones, trips and people', () => {
    const visit = { id: 'v', type: 'Visit' as const, title: 'Check-up', date: '2026-10-07', status: 'Scheduled' as const };
    expect(similarHealthRecords({ ...visit, id: 'x', title: 'check up' }, [visit])).toHaveLength(1);
    expect(similarHealthRecords({ ...visit, id: 'x', date: '2026-10-08' }, [visit])).toHaveLength(0);
    expect(similarHealthRecords({ ...visit, id: 'x', type: 'Vaccine' }, [visit])).toHaveLength(0);

    const g = { id: 'g', date: '2026-10-07', ageMonths: 20, heightCm: 86, weightKg: 12, headCircumferenceCm: 0 };
    expect(similarGrowth({ ...g, id: 'h' }, [g])).toHaveLength(1);
    expect(similarGrowth({ ...g, id: 'h', date: '2026-10-08' }, [g])).toHaveLength(0);

    const m = { id: 'm', title: 'Walks alone', category: 'Physical' as const, ageMonth: 14, completed: true };
    expect(similarMilestones({ ...m, id: 'n', title: 'walks  alone!' }, [m])).toHaveLength(1);

    const trip = { id: 't', title: 'Kep weekend', location: 'Kep', startDate: '2026-11-01', endDate: '2026-11-02', status: 'Planning' as const, todos: [] };
    expect(similarTrips({ ...trip, id: 'u', title: 'Kep' }, [trip])).toHaveLength(0); // "Kep" is too short to count as contained
    expect(similarTrips({ ...trip, id: 'u', title: 'kep weekend' }, [trip])).toHaveLength(1);

    const person = { id: 'p', name: 'Chanthy', role: 'Parent', phone: '', email: '', accessLevel: 'Full', lastActive: '' } as Caregiver;
    expect(similarCaregivers({ ...person, id: 'q', name: ' chanthy ' }, [person])).toHaveLength(1);
  });
});

describe('gas refill rhythm', () => {
  const refill = (id: string, date: string, amount: number, liters?: number): Expense => expense(id, { category: 'Gas', title: 'Gas', date, amount, liters });

  it('measures the days between refills and expects the next one', () => {
    const gas = [
      refill('a', '2026-09-01', 20, 25),
      refill('b', '2026-09-11', 22, 25),
      refill('b2', '2026-09-11', 3.5), // a second payment the same day is the same refill
      refill('c', '2026-09-23', 21, 24),
      refill('d', '2026-10-03', 22, 25),
    ];
    const stats = refillStats(gas, '2026-10-07');
    expect(stats.sincePrevious.get('a')).toBeUndefined();
    expect(stats.sincePrevious.get('b')).toBe(10);
    expect(stats.sincePrevious.get('b2')).toBe(10);
    expect(stats.sincePrevious.get('c')).toBe(12);
    expect(stats.sincePrevious.get('d')).toBe(10);
    expect(stats.typicalDays).toBe(10);
    expect(stats.nextRefill).toBe('2026-10-13');
    expect(stats.daysSinceLast).toBe(4);
    // $20 lasted 10 days, $25.50 lasted 12, $21 lasted 10: $66.50 over 32 days.
    expect(stats.costPerDay).toBeCloseTo(66.5 / 32);
    expect(stats.litersPerDay).toBeCloseTo((25 + 25 + 24) / 32);
  });

  it('says nothing about rhythm with one refill, and ignores other categories and future dates', () => {
    const stats = refillStats([refill('a', '2026-10-01', 20), expense('x', { date: '2026-09-01' }), refill('f', '2026-12-01', 20)], '2026-10-07');
    expect(stats.typicalDays).toBeUndefined();
    expect(stats.daysSinceLast).toBe(6);
  });
});
