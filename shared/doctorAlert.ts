import type { IllnessRecord, SymptomLog } from './illness.js';
import { dayOf } from './medicine.js';
import { seeDoctor } from './medicineGuide.js';

/**
 * When to call the doctor instead of carrying on at home, from what was written down:
 *  - `veryHigh`: the latest temperature (in the last 12 hours) is one a doctor should see now: 40 °C or more, 39 °C under 6 months,
 *    38 °C under 3 months (shared/medicineGuide.ts `seeDoctor`).
 *  - `longFever`: a fever (38 °C or more) on 3 different days, with one in the last 24 hours: a fever lasting more than 2–3 days in a
 *    young child is one to show a doctor.
 * Nothing is worked out beyond that; a parent who is worried should call whatever this says.
 */

export type DoctorReason = { kind: 'veryHigh'; celsius: number; at: string } | { kind: 'longFever'; days: number };

const FEVER = 38;
const LONG_FEVER_DAYS = 3;

export const doctorReasons = (input: {
  illness: Pick<IllnessRecord, 'id'>;
  checks: readonly SymptomLog[];
  ageMonths: number | null;
  now: Date;
}): DoctorReason[] => {
  const temps = input.checks
    .filter((c) => c.illnessId === input.illness.id && c.celsius != null && Date.parse(c.at) <= input.now.getTime())
    .sort((a, b) => a.at.localeCompare(b.at));
  const out: DoctorReason[] = [];
  const last = temps.at(-1);
  if (last && input.now.getTime() - Date.parse(last.at) <= 12 * 3_600_000 && seeDoctor(last.celsius as number, input.ageMonths))
    out.push({ kind: 'veryHigh', celsius: last.celsius as number, at: last.at });
  const fevers = temps.filter((c) => (c.celsius as number) >= FEVER);
  const days = new Set(fevers.map((c) => dayOf(new Date(c.at)))).size;
  const lastFever = fevers.at(-1);
  if (days >= LONG_FEVER_DAYS && lastFever && input.now.getTime() - Date.parse(lastFever.at) <= 24 * 3_600_000) out.push({ kind: 'longFever', days });
  return out;
};
