import { describe, expect, it } from 'vitest';
import { readGive, signGive } from '../api/_lib/pushAction';
import { doctorReasons } from '../shared/doctorAlert';
import type { SymptomLog } from '../shared/illness';
import { instantAt } from '../shared/medicine';

const temp = (day: string, time: string, celsius: number): SymptomLog => ({
  id: `${day}-${time}`,
  memberId: 'son',
  illnessId: 'f',
  at: instantAt(day, time).toISOString(),
  day,
  celsius,
  symptoms: [],
});
const reasons = (checks: SymptomLog[], now: [string, string], ageMonths: number | null = 18) =>
  doctorReasons({ illness: { id: 'f' }, checks, ageMonths, now: instantAt(...now) });

describe('when to call the doctor', () => {
  it('a temperature a doctor should see now, by age, while it is recent', () => {
    expect(reasons([temp('2026-11-30', '08:00', 39.5)], ['2026-11-30', '09:00'])).toEqual([]);
    expect(reasons([temp('2026-11-30', '08:00', 40.1)], ['2026-11-30', '09:00'])).toEqual([
      { kind: 'veryHigh', celsius: 40.1, at: instantAt('2026-11-30', '08:00').toISOString() },
    ]);
    // 39 °C is too high under 6 months.
    expect(reasons([temp('2026-11-30', '08:00', 39.1)], ['2026-11-30', '09:00'], 4)).toHaveLength(1);
    // Only the latest reading counts, and only for 12 hours.
    expect(reasons([temp('2026-11-30', '08:00', 40.1), temp('2026-11-30', '10:00', 38.2)], ['2026-11-30', '11:00'])).toEqual([]);
    expect(reasons([temp('2026-11-30', '08:00', 40.1)], ['2026-11-30', '21:00'])).toEqual([]);
  });

  it('a fever on 3 different days, still there in the last day', () => {
    const three = [temp('2026-11-28', '20:00', 38.4), temp('2026-11-29', '08:00', 38.1), temp('2026-11-30', '07:00', 38.6)];
    expect(reasons(three.slice(0, 2), ['2026-11-29', '09:00'])).toEqual([]);
    expect(reasons(three, ['2026-11-30', '09:00'])).toEqual([{ kind: 'longFever', days: 3 }]);
    // Fever gone for over a day: no longer.
    expect(reasons([...three, temp('2026-11-30', '18:00', 37.0)], ['2026-12-01', '09:00'])).toEqual([]);
  });
});

describe('the Given button’s signed note', () => {
  it('reads back what was signed, and nothing forged or expired', () => {
    const now = Date.parse('2026-11-30T00:00:00Z');
    const token = signGive({ courseId: 'c', drugId: 'd', slot: '08:00', username: 'Kosal' }, now);
    expect(readGive(token, now + 60_000)).toMatchObject({ courseId: 'c', drugId: 'd', slot: '08:00', username: 'Kosal' });
    expect(readGive(token, now + 23 * 3_600_000)).not.toBeNull();
    expect(readGive(token, now + 25 * 3_600_000)).toBeNull();
    const [body, mac] = token.split('.');
    const other = Buffer.from(JSON.stringify({ courseId: 'x', drugId: 'd', slot: null, username: 'Kosal', expires: now + 1e9 })).toString('base64url');
    expect(readGive(`${other}.${mac}`, now)).toBeNull();
    expect(readGive(`${body}.`, now)).toBeNull();
  });
});
