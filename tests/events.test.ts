import { describe, expect, it } from 'vitest';
import { EVENT_LEADS, eventsOn, type FamilyEvent, familyEventSchema, lastDay, onDay } from '../shared/events';

const event = (patch: Partial<FamilyEvent> = {}): FamilyEvent => ({ id: 'e1', title: 'Dentist', date: '2026-10-24', remindDays: [1, 0], ...patch });

describe('family events', () => {
  it('is on its day, and on every day of a longer one', () => {
    expect(onDay(event(), '2026-10-24')).toBe(true);
    expect(onDay(event(), '2026-10-25')).toBe(false);
    const trip = event({ date: '2026-10-24', endDate: '2026-10-26' });
    expect([23, 24, 25, 26, 27].map((d) => onDay(trip, `2026-10-${d}`))).toEqual([false, true, true, true, false]);
    expect(lastDay(trip)).toBe('2026-10-26');
    expect(lastDay(event())).toBe('2026-10-24');
    expect(lastDay(event({ endDate: '' }))).toBe('2026-10-24');
  });

  it('lists a day’s events without a time first, then by time', () => {
    const list = [
      event({ id: 'c', title: 'Dinner', time: '19:00' }),
      event({ id: 'b', title: 'Plumber', time: '09:30' }),
      event({ id: 'a', title: 'Gran visits' }),
      event({ id: 'x', date: '2026-11-01' }),
    ];
    expect(eventsOn(list, '2026-10-24').map((e) => e.title)).toEqual(['Gran visits', 'Plumber', 'Dinner']);
  });

  it('accepts a real date, a 24-hour time and sensible reminders, and nothing else', () => {
    expect(familyEventSchema.safeParse(event({ time: '14:30', place: 'Clinic', endDate: '2026-10-25' })).success).toBe(true);
    expect(familyEventSchema.safeParse(event({ time: '' })).success).toBe(true);
    expect(familyEventSchema.safeParse(event({ title: '   ' })).success).toBe(false);
    expect(familyEventSchema.safeParse(event({ date: '2026-02-30' })).success).toBe(false);
    expect(familyEventSchema.safeParse(event({ time: '25:00' })).success).toBe(false);
    expect(familyEventSchema.safeParse(event({ time: '9:30' })).success).toBe(false);
    expect(familyEventSchema.safeParse(event({ endDate: '2026-10-23' })).success).toBe(false);
    expect(familyEventSchema.safeParse(event({ remindDays: [-1] })).success).toBe(false);
    expect(familyEventSchema.safeParse(event({ remindDays: [0, 1, 2, 3, 4, 5] })).success).toBe(false);
    expect(EVENT_LEADS).toEqual([0, 1, 7]);
  });
});
