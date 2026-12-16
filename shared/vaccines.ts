import { VACCINATION_SCHEDULE } from './constants.js';
import { addMonths, monthsBetween, toISODate } from './dates.js';
import type { Caregiver, MedicalRecord } from './types.js';

interface VaccineItem {
  name: string;
  done: boolean;
  due: boolean;
}
interface VaccineDue {
  name: string;
  ageMonths: number;
  dueDate: string;
  overdue: boolean;
}
interface VaccinationStatus {
  ageMonths: number;
  schedule: { ageMonths: number; dueDate: string; vaccines: VaccineItem[] }[];
  /** Due date already passed and no completed record found. */
  overdue: VaccineDue[];
  /** Not done, due within the next `horizonDays`. */
  upcoming: VaccineDue[];
  totalDone: number;
  totalScheduled: number;
  progressPercent: number;
}

/**
 * The one definition of "which vaccines does this child still need", used by Health, the Dashboard and the reminder job
 * (previously three slightly different copies). A vaccine counts as done when a Completed Vaccine record for this child
 * has a title containing the vaccine code. A record with no member is attributed to the only child, if there is one.
 */
export const getVaccinationStatus = (
  child: Caregiver,
  records: MedicalRecord[],
  allChildren: number,
  today: Date,
  horizonDays = 45,
): VaccinationStatus | null => {
  if (!child.dateOfBirth) return null;
  const [y, m, d] = child.dateOfBirth.split('-').map(Number);
  const dob = new Date(y, m - 1, d);
  const floor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const done = records
    .filter((r) => r.type === 'Vaccine' && r.status === 'Completed' && (r.memberId === child.id || (!r.memberId && allChildren === 1)))
    .map((r) => r.title.toLowerCase());

  const overdue: VaccineDue[] = [];
  const upcoming: VaccineDue[] = [];
  let totalScheduled = 0;
  let totalDone = 0;

  const schedule = VACCINATION_SCHEDULE.map((item) => {
    const dueDate = addMonths(dob, item.ageMonths);
    const isDue = dueDate <= floor;
    const vaccines = item.vaccines.map((name) => {
      totalScheduled++;
      const isDone = done.some((title) => title.includes(name.toLowerCase()));
      if (isDone) totalDone++;
      else {
        const entry = { name, ageMonths: item.ageMonths, dueDate: toISODate(dueDate), overdue: isDue };
        const daysAway = Math.ceil((dueDate.getTime() - floor.getTime()) / 86_400_000);
        if (isDue) overdue.push(entry);
        else if (daysAway <= horizonDays) upcoming.push(entry);
      }
      return { name, done: isDone, due: isDue };
    });
    return { ageMonths: item.ageMonths, dueDate: toISODate(dueDate), vaccines };
  });

  return {
    ageMonths: monthsBetween(dob, floor),
    schedule,
    overdue,
    upcoming,
    totalDone,
    totalScheduled,
    progressPercent: totalScheduled ? Math.round((totalDone / totalScheduled) * 100) : 0,
  };
};

/** Every schedule code, longest first so "DPT_HepB_Hib_1" is matched whole and never as "HepB_…" inside it. */
const CODES = [...new Set(VACCINATION_SCHEDULE.flatMap((s) => s.vaccines))].sort((a, b) => b.length - a.length);
const CODE_RE = new RegExp(`\\b(${CODES.join('|')})\\b`, 'gi');
const CANONICAL = new Map(CODES.map((c) => [c.toLowerCase(), c]));

/**
 * A record title as a person reads it: each vaccine schedule code in it ("MR_2", "DPT_HepB_Hib_1") becomes its name in the
 * reader's language ("Measles-Rubella 2"). The stored title keeps the code, which is how a shot is matched to the schedule;
 * `label` returns undefined for a code it has no name for, which is then left as it is.
 */
export const readableTitle = (title: string, label: (code: string) => string | undefined): string =>
  title.replace(CODE_RE, (m) => {
    const code = CANONICAL.get(m.toLowerCase());
    return (code && label(code)) || m;
  });
