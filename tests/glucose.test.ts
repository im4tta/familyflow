import { describe, expect, it } from 'vitest';
import {
  bookDays,
  type GlucoseLog,
  glucoseLevel,
  glucoseLogSchema,
  glucoseRows,
  isBeforeMeal,
  showGlucose,
  showReading,
  slotAt,
  summarize,
  toMgdl,
} from '../shared/glucose';
import { instantAt } from '../shared/medicine';
import { COLLECTIONS } from '../shared/records';

const reading = (id: string, day: string, time: string, mgdl: number, slot: GlucoseLog['slot'], extra: Partial<GlucoseLog> = {}): GlucoseLog => ({
  id,
  memberId: extra.memberId ?? 'dad',
  at: instantAt(day, time).toISOString(),
  day,
  mgdl,
  slot,
  ...extra,
});

describe('glucose levels', () => {
  it('judges fasting readings against 70–99 / 100–125 / 126+', () => {
    expect(glucoseLevel(99, 'fasting')).toBe('normal'); // Dad today
    expect(glucoseLevel(103, 'fasting')).toBe('elevated'); // Mom today
    expect(glucoseLevel(126, 'beforeDinner')).toBe('high');
  });
  it('judges after-meal readings against under 140 / 140–199 / 200+', () => {
    expect(glucoseLevel(139, 'afterLunch')).toBe('normal');
    expect(glucoseLevel(150, 'bedtime')).toBe('elevated');
    expect(glucoseLevel(200, 'other')).toBe('high');
  });
  it('calls anything under 70 low and under 54 very low, whenever it was taken', () => {
    expect(glucoseLevel(65, 'afterDinner')).toBe('low');
    expect(glucoseLevel(50, 'fasting')).toBe('veryLow');
  });
  it('knows which moments are before eating', () => {
    expect(['fasting', 'beforeLunch', 'beforeDinner'].every((s) => isBeforeMeal(s as GlucoseLog['slot']))).toBe(true);
    expect(isBeforeMeal('afterBreakfast')).toBe(false);
  });
});

describe('moment of the day from the clock', () => {
  it.each([
    ['06:45', 'fasting'],
    ['10:00', 'afterBreakfast'],
    ['12:00', 'beforeLunch'],
    ['14:00', 'afterLunch'],
    ['18:30', 'beforeDinner'],
    ['20:00', 'afterDinner'],
    ['22:30', 'bedtime'],
    ['02:00', 'bedtime'],
  ])('%s is %s', (time, slot) => expect(slotAt(time)).toBe(slot));
});

describe('units', () => {
  it('shows mg/dL whole and mmol/L to one decimal', () => {
    expect(showGlucose(99, 'mgdl')).toBe('99');
    expect(showGlucose(99, 'mmol')).toBe('5.5');
  });
  it('shows LO and HI as the meter does', () => {
    expect(showReading({ mgdl: 20, beyond: 'lo' }, 'mgdl')).toBe('LO');
    expect(showReading({ mgdl: 600, beyond: 'hi' }, 'mmol')).toBe('HI');
    expect(showReading({ mgdl: 103 }, 'mgdl')).toBe('103');
  });
  it('reads what was typed in either unit as mg/dL', () => {
    expect(toMgdl('103', 'mgdl')).toBe(103);
    expect(toMgdl('5,5', 'mmol')).toBe(99);
    expect(toMgdl('', 'mgdl')).toBeNull();
    expect(toMgdl('abc', 'mgdl')).toBeNull();
  });
});

describe('the record', () => {
  it('is a family record kind, kept by day', () => {
    expect(COLLECTIONS.glucoseLog.dateField).toBe('day');
    expect(COLLECTIONS.glucoseLog.child).toBe(false);
  });
  it('accepts a reading and refuses a day that does not match its time or a number no meter shows', () => {
    const ok = reading('a', '2026-12-06', '06:40', 99, 'fasting', { insulin: 4, carbs: 45, note: 'before walk' });
    expect(glucoseLogSchema.safeParse(ok).success).toBe(true);
    expect(glucoseLogSchema.safeParse({ ...ok, day: '2026-12-05' }).success).toBe(false);
    expect(glucoseLogSchema.safeParse({ ...ok, mgdl: 5 }).success).toBe(false);
    expect(glucoseLogSchema.safeParse({ ...ok, mgdl: 99.5 }).success).toBe(false);
  });
});

describe('summary and log book', () => {
  const logs = [
    reading('1', '2026-12-01', '06:30', 95, 'fasting'),
    reading('2', '2026-12-01', '13:30', 160, 'afterLunch', { insulin: 2 }),
    reading('3', '2026-12-05', '06:30', 60, 'fasting'),
    reading('4', '2026-12-06', '06:40', 99, 'fasting'),
    reading('5', '2026-12-06', '07:10', 101, 'fasting'),
  ];
  it('averages the period, before and after meals, and counts normal, low and high', () => {
    const s = summarize(logs, '2026-12-01');
    expect(s.count).toBe(5);
    expect(s.average).toBe(103);
    expect(s.fastingAverage).toBe(89);
    expect(s.afterAverage).toBe(160);
    expect(s.inRange).toBe(40);
    expect(s.lows).toBe(1);
    expect(s.highs).toBe(0);
    expect(summarize(logs, '2026-12-06').count).toBe(2);
    expect(summarize([], '2026-12-01').average).toBeNull();
  });
  it('lays readings out a row per day, newest day first, each in its column in time order', () => {
    const days = bookDays(logs);
    expect(days.map((d) => d.day)).toEqual(['2026-12-06', '2026-12-05', '2026-12-01']);
    expect(days[0].slots.fasting?.map((l) => l.id)).toEqual(['4', '5']);
    expect(days[2].slots.afterLunch?.[0].insulin).toBe(2);
  });
  it('exports rows for the doctor, oldest first, in both units', () => {
    const rows = glucoseRows(
      logs,
      () => 'Dad',
      (s) => s,
    );
    expect(rows[0]).toMatchObject({ Name: 'Dad', Date: '2026-12-01', Time: '06:30', When: 'fasting', 'mg/dL': 95, 'mmol/L': '5.3' });
    expect(rows[1]['Insulin (units)']).toBe(2);
  });
});
