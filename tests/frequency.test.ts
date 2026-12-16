import { describe, expect, it } from 'vitest';
import { getNextBillingDate } from '../shared/constants';
import { toISODate } from '../shared/dates';
import {
  addCycle,
  cycleDays,
  FREQUENCY_PRESETS,
  frequencyLabel,
  frequencyValue,
  isFrequency,
  MAX_EVERY,
  monthlyShare,
  normalizeFrequency,
  parseFrequency,
} from '../shared/frequency';
import { expenseSchema } from '../shared/schemas';
import { translations } from '../shared/translations';

const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const next = (start: string, freq: string | undefined, today: string) => toISODate(getNextBillingDate(start, freq, day(today)));

describe('billing periods', () => {
  it('keeps the old names for the three presets and writes anything else as Every:<n>:<unit>', () => {
    expect(frequencyValue({ every: 1, unit: 'week' })).toBe('Weekly');
    expect(frequencyValue({ every: 1, unit: 'month' })).toBe('Monthly');
    expect(frequencyValue({ every: 1, unit: 'year' })).toBe('Yearly');
    expect(frequencyValue({ every: 6, unit: 'month' })).toBe('Every:6:month');
    expect(frequencyValue({ every: 1, unit: 'day' })).toBe('Every:1:day');
    expect(FREQUENCY_PRESETS.every(isFrequency)).toBe(true);
  });

  it('reads stored values back, and treats blank or unknown ones as monthly like before', () => {
    expect(parseFrequency('Weekly')).toEqual({ every: 1, unit: 'week' });
    expect(parseFrequency('Every:6:month')).toEqual({ every: 6, unit: 'month' });
    for (const odd of [undefined, null, '', 'Fortnightly', 'Every:0:month', 'Every:9999:day']) expect(parseFrequency(odd)).toEqual({ every: 1, unit: 'month' });
  });

  it('only accepts whole periods within each unit’s limit', () => {
    expect(isFrequency(`Every:${MAX_EVERY.month}:month`)).toBe(true);
    expect(isFrequency(`Every:${MAX_EVERY.month + 1}:month`)).toBe(false);
    expect(isFrequency(`Every:${MAX_EVERY.year + 1}:year`)).toBe(false);
    for (const bad of ['Every:0:day', 'Every:1.5:week', 'Every:-2:month', 'Every:2:hour', 'every:2:month', 'Quarterly', ''])
      expect(isFrequency(bad), bad).toBe(false);
  });

  it('understands what a person or the assistant types', () => {
    expect(normalizeFrequency('6 months')).toBe('Every:6:month');
    expect(normalizeFrequency('Every 6 months')).toBe('Every:6:month');
    expect(normalizeFrequency('every:6:month')).toBe('Every:6:month');
    expect(normalizeFrequency('half-yearly')).toBe('Every:6:month');
    expect(normalizeFrequency('quarterly')).toBe('Every:3:month');
    expect(normalizeFrequency('2 weeks')).toBe('Every:2:week');
    expect(normalizeFrequency('1 month')).toBe('Monthly');
    expect(normalizeFrequency(' MONTHLY ')).toBe('Monthly');
    expect(normalizeFrequency('annual')).toBe('Yearly');
    for (const nope of [undefined, '', 'whenever', '0 months', '500 days', 'every other tuesday'])
      expect(normalizeFrequency(nope), String(nope)).toBeUndefined();
  });

  it('steps a period at a time, stopping at the end of a short month', () => {
    const step = (from: string, freq: string) => toISODate(addCycle(day(from), freq));
    expect(step('2026-04-02', 'Every:6:month')).toBe('2026-10-02');
    expect(step('2026-10-02', 'Every:6:month')).toBe('2027-04-02');
    expect(step('2026-08-31', 'Every:6:month')).toBe('2027-02-28');
    expect(step('2026-01-31', 'Monthly')).toBe('2026-02-28');
    expect(step('2026-04-02', 'Weekly')).toBe('2026-04-09');
    expect(step('2026-04-02', 'Every:2:week')).toBe('2026-04-16');
    expect(step('2026-04-02', 'Every:10:day')).toBe('2026-04-12');
    expect(step('2026-04-02', 'Yearly')).toBe('2027-04-02');
    expect(step('2026-04-02', 'Every:2:year')).toBe('2028-04-02');
  });

  it('finds the next renewal on or after today', () => {
    // Paid 6 months of WiFi on 2 April: it renews 2 October, then 2 April.
    expect(next('2026-04-02', 'Every:6:month', '2026-10-01')).toBe('2026-10-02');
    expect(next('2026-04-02', 'Every:6:month', '2026-10-02')).toBe('2026-10-02');
    expect(next('2026-04-02', 'Every:6:month', '2026-10-03')).toBe('2027-04-02');
    expect(next('2026-04-02', 'Every:6:month', '2026-03-01')).toBe('2026-04-02');
    expect(next('2026-09-20', 'Every:10:day', '2026-10-27')).toBe('2026-10-30');
    // Old values behave as before.
    expect(next('2026-09-02', 'Monthly', '2026-10-27')).toBe('2026-11-02');
    expect(next('2026-09-02', 'Weekly', '2026-10-27')).toBe('2026-10-28');
    expect(next('2024-10-02', 'Yearly', '2026-10-27')).toBe('2027-10-02');
    expect(next('2026-09-02', undefined, '2026-10-27')).toBe('2026-11-02');
  });

  it('still finds the next day of a daily subscription that began years ago', () => {
    expect(next('2020-01-01', 'Every:1:day', '2026-10-27')).toBe('2026-10-27');
    expect(next('2020-01-01', 'Every:7:day', '2026-10-27')).toBe('2026-10-28'); // 1 Jan 2020 was a Wednesday, and so is 28 Oct 2026
  });

  it('sizes the renewal bar and the monthly cost by the period', () => {
    expect(cycleDays('Weekly')).toBe(7);
    expect(cycleDays('Monthly')).toBe(30);
    expect(cycleDays('Yearly')).toBe(365);
    expect(cycleDays('Every:6:month')).toBe(183);
    expect(cycleDays('Every:10:day')).toBe(10);
    expect(monthlyShare('Monthly')).toBe(1);
    expect(monthlyShare('Yearly')).toBeCloseTo(1 / 12);
    expect(monthlyShare('Weekly')).toBe(4.34);
    // $60 paid for 6 months is $10 a month.
    expect(60 * monthlyShare('Every:6:month')).toBeCloseTo(10);
    expect(30 * monthlyShare('Every:2:week')).toBeCloseTo(30 * 2.17);
  });

  it('is accepted by the expense schema, and bad periods are not', () => {
    const base = { id: 'w', title: 'WiFi', amount: 60, category: 'Subscription', date: '2026-04-02', isSubscription: true };
    for (const frequency of ['Weekly', 'Monthly', 'Yearly', 'Every:6:month', 'Every:45:day', null, undefined])
      expect(expenseSchema.safeParse({ ...base, frequency }).success, String(frequency)).toBe(true);
    for (const frequency of ['Every:0:month', 'Every:61:month', 'sometimes', 'Every:6:months'])
      expect(expenseSchema.safeParse({ ...base, frequency }).success, frequency).toBe(false);
  });
});

describe('billing period names', () => {
  it('reads naturally in both languages', () => {
    const en = (k: string) => translations.en[k as keyof typeof translations.en] as string;
    const km = (k: string) => translations.km[k as keyof typeof translations.km] as string;
    expect(frequencyLabel('Weekly', en)).toBe('Weekly');
    expect(frequencyLabel('Monthly', en)).toBe('Monthly');
    expect(frequencyLabel(undefined, en)).toBe('Monthly');
    expect(frequencyLabel('Every:6:month', en)).toBe('Every 6 months');
    expect(frequencyLabel('Every:2:week', en)).toBe('Every 2 weeks');
    expect(frequencyLabel('Every:1:day', en)).toBe('Daily');
    expect(frequencyLabel('Every:6:month', km)).toBe('រៀងរាល់ 6 ខែ');
    expect(frequencyLabel('Every:3:year', km)).toBe('រៀងរាល់ 3 ឆ្នាំ');
  });
});
