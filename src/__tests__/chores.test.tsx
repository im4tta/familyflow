import { translations } from '@shared/translations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleText, weekdayName } from '../components/views/ChoreSheet';

const en = (key: string) => (translations.en as Record<string, string>)[key] ?? key;
const km = (key: string) => (translations.km as Record<string, string>)[key] ?? key;

/** The app writes dates in its own language, read from the page's lang attribute. */
const appLanguage = (lang: 'en' | 'km') => vi.stubGlobal('document', { documentElement: { lang } });

describe('how a schedule reads', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says it plainly in English', () => {
    appLanguage('en');
    expect(scheduleText(en, { type: 'daily' })).toBe('Every day');
    expect(scheduleText(en, { type: 'weekly', days: [4, 1] })).toBe('Every Mon, Thu');
    expect(scheduleText(en, { type: 'monthly', day: 15 })).toBe('Day 15 of each month');
    expect(scheduleText(en, { type: 'every', every: 2, unit: 'weeks' })).toBe('Every 2 weeks');
    expect(scheduleText(en, { type: 'afterDone', every: 7, unit: 'days' })).toBe('7 days after it was done');
  });

  it('numbers the week from Monday', () => {
    appLanguage('en');
    expect([1, 2, 3, 4, 5, 6, 7].map((d) => weekdayName(d))).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekdayName(7, 'long')).toBe('Sunday');
  });

  it('writes the days and the sentence in Khmer for a Khmer app', () => {
    appLanguage('km');
    expect(weekdayName(1)).not.toBe('Mon');
    const text = scheduleText(km, { type: 'weekly', days: [1] });
    expect(text).toContain(weekdayName(1));
    expect(text).toContain('រាល់');
    expect(scheduleText(km, { type: 'afterDone', every: 7, unit: 'days' })).toBe('7 ថ្ងៃ បន្ទាប់ពីធ្វើរួច');
  });
});
