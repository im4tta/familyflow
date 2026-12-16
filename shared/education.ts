import { addDays } from './dates.js';
import { daysUntil, leadReminder } from './leadTimes.js';
import type { Assessment, Assignment, AssignmentStatus, Attendance, AttendanceStatus, SchoolEvent, Subject } from './records.js';

/**
 * The school calculations, kept apart from the screens so they can be tested. Percentages are never stored: they are worked out
 * from the score and the maximum each time, so correcting a score corrects every average that uses it.
 */

interface GradeBand {
  label: string;
  /** The lowest percentage that earns this grade. */
  min: number;
}

/** A common A-F scale offered as a starting point when a school profile is made; a family replaces it with its school's own. */
export const STANDARD_GRADING_SCALE: readonly GradeBand[] = [
  { label: 'A', min: 90 },
  { label: 'B', min: 80 },
  { label: 'C', min: 70 },
  { label: 'D', min: 60 },
  { label: 'E', min: 50 },
  { label: 'F', min: 0 },
];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** score / max as a percentage; null when the maximum is not a positive number. */
export const percent = (score: number, max: number): number | null => (max > 0 && Number.isFinite(score) ? (score / max) * 100 : null);

export const assessmentPercent = (a: Pick<Assessment, 'score' | 'maxScore'>): number | null => percent(a.score, a.maxScore);

/** The grade a percentage earns on a scale (the highest band whose minimum is reached); null with no scale or below every band. */
export const gradeFor = (pct: number | null, scale: readonly GradeBand[]): string | null => {
  if (pct === null || !scale.length) return null;
  const sorted = [...scale].sort((a, b) => b.min - a.min);
  return sorted.find((b) => pct >= b.min)?.label ?? null;
};

/** The mean of the assessments' percentages (each assessment counts once, whatever its maximum), to one decimal; null with none. */
export const averagePercent = (assessments: readonly Pick<Assessment, 'score' | 'maxScore'>[]): number | null => {
  const values = assessments.map(assessmentPercent).filter((v): v is number => v !== null);
  return values.length ? round1(values.reduce((s, v) => s + v, 0) / values.length) : null;
};

type Trend = 'improving' | 'declining' | 'steady';

/** Compares the latest assessments (up to three) with the three before them; a change under 2 points is steady. Null with fewer than two. */
export const trendOf = (assessments: readonly Assessment[]): Trend | null => {
  const sorted = [...assessments].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  if (sorted.length < 2) return null;
  const size = Math.min(3, Math.floor(sorted.length / 2));
  const latest = averagePercent(sorted.slice(-size));
  const before = averagePercent(sorted.slice(-size * 2, -size));
  if (latest === null || before === null) return null;
  const delta = latest - before;
  return Math.abs(delta) < 2 ? 'steady' : delta > 0 ? 'improving' : 'declining';
};

interface SubjectSummary {
  subjectId: string;
  count: number;
  average: number | null;
  latest: Assessment | null;
  trend: Trend | null;
}

/** One line per subject, in the order of `subjects`; a subject with no assessments in the period has a null average. */
export const subjectSummaries = (
  subjects: readonly Subject[],
  assessments: readonly Assessment[],
  period: { year?: string; term?: string } = {},
): SubjectSummary[] => {
  const inPeriod = assessments.filter((a) => (!period.year || a.academicYear === period.year) && (!period.term || a.term === period.term));
  return subjects.map((s) => {
    const own = inPeriod.filter((a) => a.subjectId === s.id);
    const latest = [...own].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))[0] ?? null;
    return { subjectId: s.id, count: own.length, average: averagePercent(own), latest, trend: trendOf(own) };
  });
};

/** The subject with the highest and the lowest average; null unless at least two subjects have one (one subject is neither). */
export const strongestAndWeakest = (summaries: readonly SubjectSummary[]): { strongest: SubjectSummary; weakest: SubjectSummary } | null => {
  const graded = summaries.filter((s): s is SubjectSummary & { average: number } => s.average !== null);
  if (graded.length < 2) return null;
  const sorted = [...graded].sort((a, b) => b.average - a.average);
  return { strongest: sorted[0], weakest: sorted[sorted.length - 1] };
};

/** The average of every assessment in each term, in the order the terms are given. */
export const termAverages = (assessments: readonly Assessment[], terms: readonly string[], year?: string) =>
  terms.map((term) => ({
    term,
    average: averagePercent(assessments.filter((a) => a.term === term && (!year || a.academicYear === year))),
    count: assessments.filter((a) => a.term === term && (!year || a.academicYear === year)).length,
  }));

/** How the overall average changed from one term to the next (null when either has no assessments). */
export const termChange = (rows: ReturnType<typeof termAverages>): { from: string; to: string; delta: number } | null => {
  const graded = rows.filter((r) => r.average !== null);
  if (graded.length < 2) return null;
  const [from, to] = graded.slice(-2);
  return { from: from.term, to: to.term, delta: round1((to.average as number) - (from.average as number)) };
};

// ---------- assignments ----------

type AssignmentState = 'completed' | 'submitted' | 'overdue' | 'dueToday' | 'dueSoon' | 'upcoming';

/** Days (>= 0) before an assignment counts as "due soon". */
const DUE_SOON_DAYS = 2;

/** Where an assignment stands today. Anything not finished and past its date is overdue, whatever status it was saved with. */
export const assignmentState = (a: Pick<Assignment, 'status' | 'dueDate'>, today: string): AssignmentState => {
  if (a.status === 'completed') return 'completed';
  if (a.status === 'submitted') return 'submitted';
  if (a.dueDate < today) return 'overdue';
  if (a.dueDate === today) return 'dueToday';
  return a.dueDate <= addDays(today, DUE_SOON_DAYS) ? 'dueSoon' : 'upcoming';
};

/** The status to show: "late" once an unfinished assignment is past due. */
export const effectiveStatus = (a: Pick<Assignment, 'status' | 'dueDate'>, today: string): AssignmentStatus =>
  assignmentState(a, today) === 'overdue' && a.status !== 'late' ? 'late' : a.status;

export { daysUntil };

export const assignmentCounts = (assignments: readonly Assignment[], today: string) => {
  const counts = { open: 0, overdue: 0, dueToday: 0, dueSoon: 0, submitted: 0, completed: 0 };
  for (const a of assignments) {
    const state = assignmentState(a, today);
    if (state === 'completed') counts.completed++;
    else if (state === 'submitted') counts.submitted++;
    else {
      counts.open++;
      if (state === 'overdue') counts.overdue++;
      else if (state === 'dueToday') counts.dueToday++;
      else if (state === 'dueSoon') counts.dueSoon++;
    }
  }
  return counts;
};

/** Open assignments first (soonest due first, overdue on top), then the finished ones (latest first). */
export const sortAssignments = (assignments: readonly Assignment[], today: string): Assignment[] => {
  const finished = (a: Assignment) => assignmentState(a, today) === 'completed' || assignmentState(a, today) === 'submitted';
  return [...assignments].sort((a, b) => {
    const fa = finished(a);
    const fb = finished(b);
    if (fa !== fb) return fa ? 1 : -1;
    return fa ? b.dueDate.localeCompare(a.dueDate) : a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title);
  });
};

// ---------- attendance ----------

interface AttendanceSummary {
  present: number;
  late: number;
  absent: number;
  excused: number;
  holiday: number;
  /** Days the school was open: everything except holidays. */
  schoolDays: number;
  /** Present or late, as a percentage of the school days; null with no school days. */
  rate: number | null;
}

const EMPTY_STATUS: Record<AttendanceStatus, number> = { present: 0, late: 0, absent: 0, excused: 0, holiday: 0 };

/** Counts the marks between two dates (both included). A late arrival still counts as attended; an excused absence does not. */
export const attendanceSummary = (records: readonly Attendance[], from = '0000-01-01', to = '9999-12-31'): AttendanceSummary => {
  const counts = { ...EMPTY_STATUS };
  for (const r of records) if (r.date >= from && r.date <= to) counts[r.status]++;
  const schoolDays = counts.present + counts.late + counts.absent + counts.excused;
  return { ...counts, schoolDays, rate: schoolDays ? round1(((counts.present + counts.late) / schoolDays) * 100) : null };
};

/** The summary of each month of a year ("2026-03" is month 3). */
export const monthlyAttendance = (records: readonly Attendance[], year: number) =>
  Array.from({ length: 12 }, (_, i) => {
    const month = String(i + 1).padStart(2, '0');
    return { month: i + 1, ...attendanceSummary(records, `${year}-${month}-01`, `${year}-${month}-31`) };
  });

// ---------- school events ----------

/** The reminders an event asks for: the dates (a number of days before the event's start) that are still today or ahead. */
export const eventReminderDates = (e: Pick<SchoolEvent, 'date' | 'remindDays'>, today: string): string[] =>
  [...new Set(e.remindDays)]
    .map((d) => addDays(e.date, -d))
    .filter((d) => d >= today)
    .sort();

/** Events that start from today on, soonest first. */
export const upcomingEvents = (events: readonly SchoolEvent[], today: string, limit = 5): SchoolEvent[] =>
  events
    .filter((e) => (e.endDate ?? e.date) >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
    .slice(0, limit);

// ---------- one line per child, for the Home screen and the children hub ----------

interface EducationSnapshot {
  average: number | null;
  grade: string | null;
  openHomework: number;
  overdueHomework: number;
  dueSoon: number;
  attendanceRate: number | null;
  nextEvent: SchoolEvent | null;
}

export const educationSnapshot = (
  data: {
    profile?: { academicYear: string; gradingScale: readonly GradeBand[] };
    assessments: readonly Assessment[];
    assignments: readonly Assignment[];
    attendance: readonly Attendance[];
    events: readonly SchoolEvent[];
  },
  today: string,
): EducationSnapshot => {
  const year = data.profile?.academicYear;
  const average = averagePercent(data.assessments.filter((a) => !year || a.academicYear === year));
  const counts = assignmentCounts(data.assignments, today);
  const month = today.slice(0, 7);
  return {
    average,
    grade: gradeFor(average, data.profile?.gradingScale ?? []),
    openHomework: counts.open,
    overdueHomework: counts.overdue,
    dueSoon: counts.dueToday + counts.dueSoon,
    attendanceRate: attendanceSummary(data.attendance, `${month}-01`, `${month}-31`).rate,
    nextEvent: upcomingEvents(data.events, today, 1)[0] ?? null,
  };
};

// ---------- reminders ----------

interface SchoolReminder {
  /** Part of the dedupe key: the same stage of the same item is only ever sent once. */
  stage: string;
  /** Days until it is due (0 today), or how many days late it is. */
  days: number;
  late: boolean;
}

/** Longest an assignment stays worth nagging about; older ones are left to the list. */
const OVERDUE_NAG_DAYS = 14;

/**
 * Homework reminder for today: a day before, on the day, and once it is late after 1, 3 and 7 days (the latest of these that has
 * been reached, so a day the job missed is made up). Nothing for finished work.
 */
export const homeworkReminder = (a: Pick<Assignment, 'status' | 'dueDate'>, today: string): SchoolReminder | null => {
  if (a.status === 'completed' || a.status === 'submitted') return null;
  const days = daysUntil(a.dueDate, today);
  if (days === 0 || days === 1) return { stage: `d${days}`, days, late: false };
  if (days < 0 && days >= -OVERDUE_NAG_DAYS) {
    const late = -days;
    return { stage: `late${late >= 7 ? 7 : late >= 3 ? 3 : 1}`, days: late, late: true };
  }
  return null;
};

/**
 * The reminder of a school event for today: the nearest of its chosen lead times that has been reached (so reminders asked for 7 and
 * 1 days before give two, and one chosen late is still sent once). Nothing once the event has started.
 */
export const eventReminder = (e: Pick<SchoolEvent, 'date' | 'remindDays'>, today: string): SchoolReminder | null => {
  const r = leadReminder(e.date, e.remindDays, today);
  return r ? { ...r, late: false } : null;
};
