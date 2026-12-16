import { describe, expect, it } from 'vitest';
import {
  cleanRemindDays,
  countdownTo,
  DEFAULT_REMIND_DAYS,
  type FamilyDate,
  inYear,
  nextOccurrence,
  occurrencesInMonth,
  ordinal,
  reminderStage,
  upcomingOccurrences,
} from '../shared/familyDates';

const wedding = (over: Partial<FamilyDate> = {}): FamilyDate => ({
  id: 'w',
  kind: 'wedding',
  title: 'Wedding anniversary',
  date: '2018-12-08',
  yearly: true,
  remindDays: [14, 7, 1, 0],
  ...over,
});

describe('the next time a date comes round', () => {
  it('is today when today is the day, later this year, or next year once it has passed', () => {
    expect(nextOccurrence('2018-12-08', '2026-12-08')).toBe('2026-12-08');
    expect(nextOccurrence('2018-12-08', '2026-10-13')).toBe('2026-12-08');
    expect(nextOccurrence('2018-03-03', '2026-10-13')).toBe('2027-03-03');
    expect(nextOccurrence('2018-03-03', '2026-03-04')).toBe('2027-03-03');
  });

  it('keeps a 29 February baby on 28 February in a year without one', () => {
    expect(inYear('2024-02-29', 2027)).toBe('2027-02-28');
    expect(inYear('2024-02-29', 2028)).toBe('2028-02-29');
    expect(nextOccurrence('2024-02-29', '2027-01-10')).toBe('2027-02-28');
    expect(nextOccurrence('2024-02-29', '2027-03-01')).toBe('2028-02-29');
  });

  it('handles one-off dates and rejects impossible ones', () => {
    expect(nextOccurrence('2027-05-01', '2026-10-13', false)).toBe('2027-05-01');
    expect(nextOccurrence('2026-05-01', '2026-10-13', false)).toBeNull();
    expect(nextOccurrence('2026-02-30', '2026-10-13')).toBeNull();
  });
});

describe('upcoming dates', () => {
  const today = '2026-10-13';
  const birthdays = [
    { memberId: 'c1', name: 'Vichea (Son)', dateOfBirth: '2024-04-10' },
    { memberId: 'p1', name: 'Chanthy (Mom)', dateOfBirth: '1990-10-20' },
    { memberId: 'p2', name: 'Kosal (Dad)', dateOfBirth: '1988-10-13' },
    { memberId: 'x', name: 'Not born yet', dateOfBirth: '2027-01-01' },
  ];

  it('lists birthdays and saved dates together, soonest first, with the age or anniversary number', () => {
    const list = upcomingOccurrences({ today, birthdays, dates: [wedding()] });
    expect(list.map((o) => [o.title, o.days, o.years])).toEqual([
      ['Kosal', 0, 38],
      ['Chanthy', 7, 36],
      ['Wedding anniversary', 56, 8],
      ['Vichea', 179, 3],
    ]);
    expect(list[0]).toMatchObject({ id: 'member:p2', kind: 'birthday', source: 'member', date: '2026-10-13' });
    expect(list[2]).toMatchObject({ id: 'w', kind: 'wedding', source: 'saved', date: '2026-12-08' });
  });

  it('has no "years" for the first year or a one-off, and honours a one-off in the past', () => {
    const list = upcomingOccurrences({
      today,
      birthdays: [],
      dates: [
        wedding({ id: 'new', date: '2026-12-01' }),
        wedding({ id: 'once', yearly: false, date: '2026-11-11' }),
        wedding({ id: 'gone', yearly: false, date: '2025-01-01' }),
      ],
    });
    expect(list.map((o) => [o.id, o.years])).toEqual([
      ['once', undefined],
      ['new', undefined],
    ]);
  });

  it('can be limited to a horizon', () => {
    expect(upcomingOccurrences({ today, birthdays, dates: [wedding()], horizonDays: 10 }).map((o) => o.title)).toEqual(['Kosal', 'Chanthy']);
  });

  it('uses the family reminder days for birthdays and cleans a messy list', () => {
    const [o] = upcomingOccurrences({ today, birthdays: [birthdays[1]], dates: [], birthdayRemindDays: [1, 7, 7, -2, 3.5, 200, 0] });
    expect(o.remindDays).toEqual([7, 1, 0]);
    expect(cleanRemindDays([])).toEqual([]);
    expect(DEFAULT_REMIND_DAYS.birthday).toEqual([7, 1, 0]);
  });
});

describe('which reminder is due today', () => {
  const days = [7, 1, 0];
  it('answers the nearest lead time that has been reached', () => {
    expect(reminderStage(30, days)).toBeNull();
    expect(reminderStage(8, days)).toBeNull();
    expect(reminderStage(7, days)).toBe(7);
    expect(reminderStage(5, days)).toBe(7); // a missed day is caught up, and only once (same key)
    expect(reminderStage(2, days)).toBe(7);
    expect(reminderStage(1, days)).toBe(1);
    expect(reminderStage(0, days)).toBe(0);
    expect(reminderStage(-1, days)).toBeNull();
    expect(reminderStage(3, [])).toBeNull();
  });
});

describe('the live countdown', () => {
  // Midnight at the start of 2026-12-08 in Phnom Penh is 17:00 UTC on 7 December.
  const start = Date.parse('2026-12-07T17:00:00Z');
  it('counts down in days, hours, minutes and seconds', () => {
    const c = countdownTo('2026-12-08', start - (2 * 86_400_000 + 3 * 3_600_000 + 4 * 60_000 + 5_000));
    expect(c).toMatchObject({ days: 2, hours: 3, minutes: 4, seconds: 5, isToday: false });
  });

  it('is the day itself from midnight to midnight Phnom Penh time, and never negative', () => {
    expect(countdownTo('2026-12-08', start)).toMatchObject({ days: 0, hours: 0, minutes: 0, seconds: 0, isToday: true, ms: 0 });
    expect(countdownTo('2026-12-08', start + 20 * 3_600_000).isToday).toBe(true);
    expect(countdownTo('2026-12-08', start + 25 * 3_600_000)).toMatchObject({ isToday: false, ms: 0 });
  });
});

describe('ordinals', () => {
  it('reads like English', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 40, 101, 111].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '40th',
      '101st',
      '111th',
    ]);
  });
});

describe('a month of the calendar', () => {
  const birthdays = [
    { memberId: 'c1', name: 'Vichea (Son)', dateOfBirth: '2024-04-10' },
    { memberId: 'p1', name: 'Chanthy (Mom)', dateOfBirth: '1990-10-20' },
    { memberId: 'leap', name: 'Leap', dateOfBirth: '2024-02-29' },
  ];

  it('shows birthdays and saved dates of that month in any year, with the age', () => {
    expect(occurrencesInMonth(2026, 10, birthdays, [wedding({ id: 'o', date: '2015-10-03' })]).map((o) => [o.date, o.title, o.years])).toEqual([
      ['2026-10-03', 'Wedding anniversary', 11],
      ['2026-10-20', 'Chanthy', 36],
    ]);
    expect(occurrencesInMonth(2030, 4, birthdays, []).map((o) => [o.date, o.years])).toEqual([['2030-04-10', 6]]);
  });

  it('does not show a date before it began, and has no count in the first year', () => {
    expect(occurrencesInMonth(2023, 4, birthdays, [])).toEqual([]);
    expect(occurrencesInMonth(2024, 4, birthdays, [])[0]).toMatchObject({ date: '2024-04-10', years: undefined });
  });

  it('puts a 29 February on the 28th in other years, and a one-off only in its own month', () => {
    expect(occurrencesInMonth(2027, 2, birthdays, []).map((o) => o.date)).toEqual(['2027-02-28']);
    expect(occurrencesInMonth(2028, 2, birthdays, []).map((o) => o.date)).toEqual(['2028-02-29']);
    const once = wedding({ id: 'once', yearly: false, date: '2027-05-01' });
    expect(occurrencesInMonth(2027, 5, [], [once])).toHaveLength(1);
    expect(occurrencesInMonth(2028, 5, [], [once])).toHaveLength(0);
  });
});
