import { describe, expect, it } from 'vitest';
import { toISODate } from '../shared/dates';
import { eventsOn, type FamilyEvent, familyEventSchema, nextOccurrence, occurrencesIn, onDay } from '../shared/events';
import { occurrenceAt } from '../shared/frequency';

const event = (patch: Partial<FamilyEvent> = {}): FamilyEvent => ({ id: 'e1', title: 'Swimming', date: '2026-10-05', remindDays: [1, 0], ...patch });
const dates = (e: Partial<FamilyEvent>, from: string, to: string) => occurrencesIn(event(e), from, to).map((o) => o.date);

describe('counting from the start', () => {
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const nth = (start: string, freq: string, ks: number[]) => ks.map((k) => toISODate(occurrenceAt(day(start), freq, k)));

  it('keeps a monthly date on the 31st on the 31st of every month that has one, instead of sliding down after February', () => {
    expect(nth('2026-01-31', 'Monthly', [0, 1, 2, 3, 4])).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    expect(nth('2027-12-31', 'Monthly', [2])).toEqual(['2028-02-29']);
  });

  it('steps by weeks, days, years and any number of them', () => {
    expect(nth('2026-10-05', 'Weekly', [0, 1, 5])).toEqual(['2026-10-05', '2026-10-12', '2026-11-09']);
    expect(nth('2026-10-05', 'Every:10:day', [3])).toEqual(['2026-11-04']);
    expect(nth('2026-10-05', 'Every:6:month', [0, 1, 2])).toEqual(['2026-10-05', '2027-04-05', '2027-10-05']);
    expect(nth('2024-02-29', 'Yearly', [1, 2, 4])).toEqual(['2025-02-28', '2026-02-28', '2028-02-29']);
    expect(nth('2026-10-05', 'Every:2:year', [1])).toEqual(['2028-10-05']);
  });
});

describe('events that repeat', () => {
  it('happen once when they do not repeat, as before', () => {
    expect(dates({}, '2026-10-01', '2026-12-31')).toEqual(['2026-10-05']);
    expect(dates({ repeat: '' }, '2026-10-01', '2026-12-31')).toEqual(['2026-10-05']);
    expect(dates({ repeat: null }, '2026-10-06', '2026-12-31')).toEqual([]);
    expect(onDay(event({ endDate: '2026-10-07' }), '2026-10-06')).toBe(true);
  });

  it('come round every week, month or year, and any period of their own', () => {
    expect(dates({ repeat: 'Weekly' }, '2026-10-01', '2026-11-01')).toEqual(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']);
    expect(dates({ repeat: 'Monthly', date: '2026-01-31' }, '2026-01-01', '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
    ]);
    expect(dates({ repeat: 'Yearly', date: '2020-03-08' }, '2026-01-01', '2028-12-31')).toEqual(['2026-03-08', '2027-03-08', '2028-03-08']);
    expect(dates({ repeat: 'Every:6:month' }, '2026-01-01', '2028-01-01')).toEqual(['2026-10-05', '2027-04-05', '2027-10-05']);
    expect(dates({ repeat: 'Every:10:day' }, '2026-10-01', '2026-11-10')).toEqual(['2026-10-05', '2026-10-15', '2026-10-25', '2026-11-04']);
  });

  it('are found in a range far from where they started, without counting every week in between', () => {
    expect(dates({ repeat: 'Weekly', date: '2020-01-06' }, '2026-10-01', '2026-10-31')).toEqual(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']);
    expect(dates({ repeat: 'Every:1:day', date: '2015-01-01' }, '2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    expect(dates({ repeat: 'Weekly' }, '2026-01-01', '2026-10-04')).toEqual([]);
  });

  it('stop after the last day they repeat', () => {
    expect(dates({ repeat: 'Weekly', repeatUntil: '2026-10-19' }, '2026-10-01', '2026-12-31')).toEqual(['2026-10-05', '2026-10-12', '2026-10-19']);
    expect(dates({ repeat: 'Weekly', repeatUntil: '2026-10-18' }, '2026-10-01', '2026-12-31')).toEqual(['2026-10-05', '2026-10-12']);
    expect(dates({ repeat: 'Weekly', repeatUntil: '' }, '2026-12-01', '2026-12-07')).toEqual(['2026-12-07']);
  });

  it('keep their length every time, so a weekend away that repeats monthly is two days every month', () => {
    const away = event({ date: '2026-10-10', endDate: '2026-10-11', repeat: 'Monthly' });
    expect(occurrencesIn(away, '2026-11-01', '2026-12-31')).toEqual([
      { date: '2026-11-10', endDate: '2026-11-11' },
      { date: '2026-12-10', endDate: '2026-12-11' },
    ]);
    // the range may start in the middle of one
    expect(occurrencesIn(away, '2026-11-11', '2026-11-11')).toEqual([{ date: '2026-11-10', endDate: '2026-11-11' }]);
    expect([9, 10, 11, 12].map((d) => onDay(away, `2026-12-${String(d).padStart(2, '0')}`))).toEqual([false, true, true, false]);
  });

  it('are on a day when it is one of their days, and sort with the day’s other events', () => {
    const list = [
      event({ id: 'a', title: 'Gran visits' }),
      event({ id: 'b', repeat: 'Weekly', time: '16:00' }),
      event({ id: 'c', title: 'Plumber', time: '09:00', date: '2026-10-19' }),
    ];
    expect(eventsOn(list, '2026-10-19').map((e) => e.title)).toEqual(['Plumber', 'Swimming']);
    expect(eventsOn(list, '2026-10-20')).toEqual([]);
  });

  it('have a next time: today’s if it is not over, the following one if it is, none once they have stopped', () => {
    const swim = event({ repeat: 'Weekly' });
    expect(nextOccurrence(swim, '2026-10-05')).toEqual({ date: '2026-10-05', endDate: '2026-10-05' });
    expect(nextOccurrence(swim, '2026-10-06')).toEqual({ date: '2026-10-12', endDate: '2026-10-12' });
    expect(nextOccurrence(event({ repeat: 'Weekly', repeatUntil: '2026-10-12' }), '2026-10-13')).toBeNull();
    expect(nextOccurrence(event({ repeat: 'Every:10:year' }), '2026-10-06')).toEqual({ date: '2036-10-05', endDate: '2036-10-05' });
    expect(nextOccurrence(event(), '2026-10-06')).toBeNull();
    expect(nextOccurrence(event({ endDate: '2026-10-07' }), '2026-10-06')).toEqual({ date: '2026-10-05', endDate: '2026-10-07' });
  });

  it('are checked: a real period, ending after the start, and not longer than the time before it comes round', () => {
    const ok = (patch: Partial<FamilyEvent>) => familyEventSchema.safeParse(event(patch)).success;
    expect(ok({ repeat: 'Weekly' })).toBe(true);
    expect(ok({ repeat: 'Every:6:month', repeatUntil: '2027-10-05' })).toBe(true);
    expect(ok({ repeat: '', repeatUntil: '' })).toBe(true);
    expect(ok({ repeat: 'Every:0:week' })).toBe(false);
    expect(ok({ repeat: 'Monthly', repeatUntil: '2026-10-04' })).toBe(false);
    expect(ok({ repeat: 'Weekly', endDate: '2026-10-11' })).toBe(true);
    expect(ok({ repeat: 'Weekly', endDate: '2026-10-12' })).toBe(false);
    expect(ok({ endDate: '2026-12-31' })).toBe(true);
  });
});
