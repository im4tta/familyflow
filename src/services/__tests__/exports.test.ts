import { writeFileSync } from 'node:fs';
import { translations } from '@shared/translations';
import type { Caregiver, Expense, GrowthRecord, MedicalRecord, Milestone, Trip } from '@shared/types';
import { describe, expect, it } from 'vitest';
import { buildCalendarICS } from '../exportService';
import { growthRows, utilityRows, utilityTotals, whoMedian } from '../reportData';
import { buildWorkbook } from '../workbook';

const child: Caregiver = {
  id: 'c3',
  name: 'Vichea (Son)',
  role: 'Child',
  phone: '',
  email: '',
  accessLevel: 'ViewOnly',
  lastActive: '',
  dateOfBirth: '2023-05-14',
};
const expenses: Expense[] = [
  { id: 'e1', title: 'ទិញអង្ករ, 5kg "ពិសេស"', amount: 12.5, category: 'Food', date: '2026-09-02', isSubscription: false },
  {
    id: 'e2',
    title: 'Electricity',
    amount: 20,
    category: 'Electricity',
    date: '2026-09-05',
    isSubscription: false,
    previousReading: 0,
    currentReading: 140,
    unitRate: 750,
    currency: 'KHR',
  },
  { id: 'e3', title: '=HYPERLINK("http://x")', amount: 1, category: 'Toys', date: '2026-09-06', isSubscription: false },
];
const health: MedicalRecord[] = [{ id: 'h1', type: 'Vaccine', title: 'BCG', date: '2023-05-14', status: 'Completed', memberId: 'c3' }];
const growth: GrowthRecord[] = [{ id: 'g1', date: '2026-09-01', ageMonths: 29, heightCm: 90, weightKg: 12.8, headCircumferenceCm: 49.2 }];
const milestones: Milestone[] = [{ id: 'm1', title: 'First steps', category: 'Physical', ageMonth: 13, completed: true, dateCompleted: '2025-04-30' }];
const trips: Trip[] = [
  {
    id: 't1',
    title: 'កំពត',
    location: 'Kampot',
    startDate: '2026-10-10',
    endDate: '2026-10-12',
    status: 'Planning',
    todos: [{ id: 'a', task: 'x', done: true }],
  },
];

describe('report calculations', () => {
  it('computes utility usage from readings, keeping a 0 reading', () => {
    const rows = utilityRows(expenses);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'Electricity', previous: 0, current: 140, usage: 140 });
    expect(utilityTotals(rows).find((t) => t.type === 'Electricity')).toMatchObject({ usage: 140, spend: 20 });
  });

  it('interpolates the WHO median between published ages', () => {
    expect(whoMedian(12)?.height).toBeCloseTo(75.7, 5);
    const mid = whoMedian(13.5)!; // halfway between 12 (75.7) and 15 (79.1)
    expect(mid.height).toBeCloseTo(75.7 + (79.1 - 75.7) * 0.5, 5);
    expect(whoMedian(80)).toBeNull();
    expect(growthRows(growth)[0].who).not.toBeNull();
  });
});

describe('calendar export', () => {
  const ics = buildCalendarICS(
    [
      { id: 'a', title: 'Visit, Dr. Sok; room 2', date: '2026-10-05', description: 'line one\nline two' },
      { id: 'b', title: 'កំពត'.repeat(12), date: '2026-10-10', endDate: '2026-10-12' },
    ],
    new Date('2026-10-01T03:04:05Z'),
  );

  it('uses CRLF line endings, escapes text and sets an exclusive all-day end', () => {
    expect(ics.split('\r\n').length).toBeGreaterThan(10);
    expect(ics).not.toMatch(/[^\r]\n/);
    expect(ics).toContain('SUMMARY:Visit\\, Dr. Sok\\; room 2');
    expect(ics).toContain('DESCRIPTION:line one\\nline two');
    expect(ics).toContain('DTSTAMP:20261001T030405Z');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261005\r\nDTEND;VALUE=DATE:20261006');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261010\r\nDTEND;VALUE=DATE:20261013');
  });

  it('repeats birthdays and anniversaries every year and alerts at 09:00 on the chosen days', () => {
    const out = buildCalendarICS(
      [{ id: 'w', title: 'Wedding anniversary', date: '2018-12-08', yearly: true, alertDays: [7, 1, 0] }],
      new Date('2026-10-01T03:04:05Z'),
    );
    expect(out).toContain('RRULE:FREQ=YEARLY');
    // 09:00 a week before: all-day alarms count from midnight, so 7 days before 09:00 is -6 days and 15 hours.
    expect(out).toContain('TRIGGER:-P6DT15H');
    expect(out).toContain('TRIGGER:-P0DT15H');
    expect(out).toContain('TRIGGER:PT9H');
    expect(out.match(/BEGIN:VALARM/g)).toHaveLength(3);
    expect(ics).not.toContain('RRULE');
    expect(ics).not.toContain('VALARM');
  });

  it('repeats an event the way it was set to: weekly, every 6 months, until a day', () => {
    const rule = (repeat: string, repeatUntil?: string) =>
      buildCalendarICS([{ id: 'r', title: 'Swimming', date: '2026-10-05', repeat, repeatUntil }], new Date('2026-10-01T03:04:05Z'))
        .split('\r\n')
        .filter((line) => line.startsWith('RRULE'));
    expect(rule('Weekly')).toEqual(['RRULE:FREQ=WEEKLY']);
    expect(rule('Monthly')).toEqual(['RRULE:FREQ=MONTHLY']);
    expect(rule('Every:6:month')).toEqual(['RRULE:FREQ=MONTHLY;INTERVAL=6']);
    expect(rule('Every:2:week', '2027-03-31')).toEqual(['RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270331']);
    expect(rule('Every:10:day')).toEqual(['RRULE:FREQ=DAILY;INTERVAL=10']);
    expect(rule('Yearly')).toEqual(['RRULE:FREQ=YEARLY']);
  });

  it('folds long lines at 75 octets without splitting Khmer characters', () => {
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain(`SUMMARY:${'កំពត'.repeat(12)}`);
  });
});

describe('Excel workbook', () => {
  it('builds a valid multi-sheet .xlsx', async () => {
    const blob = await buildWorkbook({
      expenses,
      healthRecords: health,
      growthRecords: growth,
      milestones,
      trips,
      caregivers: [child],
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      lang: 'km',
      t: (k) => (translations.km as Record<string, string>)[k] ?? k,
    });
    expect(blob.size).toBeGreaterThan(3000);
    writeFileSync('/tmp/familyflow-test.xlsx', Buffer.from(await blob.arrayBuffer()));
  });
});
