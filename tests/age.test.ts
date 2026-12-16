import { describe, expect, it } from 'vitest';
import { ageOn, formatAge } from '../shared/age';
import { translations } from '../shared/translations';

const en = (key: string) => (translations.en as Record<string, string>)[key] ?? key;

describe('age', () => {
  it('counts whole calendar years, months and days', () => {
    expect(ageOn('2024-04-10', '2026-10-13')).toEqual({ years: 2, months: 6, days: 3, totalMonths: 30 });
    expect(ageOn('2024-04-10', '2026-04-10')).toMatchObject({ years: 2, months: 0, days: 0 });
    expect(ageOn('2024-04-10', '2026-04-09')).toMatchObject({ years: 1, months: 11 });
  });

  it('copes with months of different lengths', () => {
    // Born on the 31st: on 28 February the month is not complete yet.
    expect(ageOn('2026-01-31', '2026-02-28')).toMatchObject({ totalMonths: 0 });
    expect(ageOn('2026-01-31', '2026-03-31')).toMatchObject({ totalMonths: 2, days: 0 });
    // A leap-day baby.
    expect(ageOn('2024-02-29', '2025-02-28')).toMatchObject({ years: 0, months: 11 });
    expect(ageOn('2024-02-29', '2028-02-29')).toMatchObject({ years: 4, months: 0, days: 0 });
  });

  it('has no age before the birth or without a date', () => {
    expect(ageOn('2027-01-01', '2026-10-13')).toBeNull();
    expect(ageOn(undefined, '2026-10-13')).toBeNull();
    expect(ageOn('', '2026-10-13')).toBeNull();
    expect(ageOn('not a date', '2026-10-13')).toBeNull();
  });

  it('reads well in a short space', () => {
    expect(formatAge(ageOn('2024-04-10', '2026-10-13')!, en)).toBe('2 yr 6 mo');
    expect(formatAge(ageOn('2024-04-10', '2026-04-10')!, en)).toBe('2 yr');
    expect(formatAge(ageOn('2026-05-01', '2026-10-13')!, en)).toBe('5 mo');
    expect(formatAge(ageOn('2026-10-01', '2026-10-13')!, en)).toBe('< 1 Month');
    expect(formatAge(ageOn('1986-07-02', '2026-10-13')!, en)).toBe('40 yr');
  });
});
