import type { AssignmentStatus, AttendanceStatus, SchoolEventKind, Subject } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { uiLocale } from '../UI';

/** "12 Oct" / "១២ តុលា" in the app's language. */
export const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });
export const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export const pct = (n: number | null | undefined) => (n === null || n === undefined ? '–' : `${Number.isInteger(n) ? n : n.toFixed(1)}%`);

/** The subject's name in the app's language when it was given one, otherwise as typed. */
export const subjectName = (s: Pick<Subject, 'name' | 'nameKm' | 'nameEn'> | undefined, lang: string, fallback = ''): string =>
  !s ? fallback : (lang === 'km' ? s.nameKm : s.nameEn) || s.name;

export const STATUS_KEY: Record<AssignmentStatus, string> = {
  not_started: 'eduStNotStarted',
  in_progress: 'eduStInProgress',
  submitted: 'eduStSubmitted',
  completed: 'eduStCompleted',
  late: 'eduStLate',
};

export const ATTENDANCE_KEY: Record<AttendanceStatus, string> = {
  present: 'eduAtPresent',
  absent: 'eduAtAbsent',
  late: 'eduAtLate',
  excused: 'eduAtExcused',
  holiday: 'eduAtHoliday',
};

export const EVENT_KEY: Record<SchoolEventKind, string> = {
  exam: 'eduEvExam',
  holiday: 'eduEvHoliday',
  meeting: 'eduEvMeeting',
  activity: 'eduEvActivity',
  deadline: 'eduEvDeadline',
  event: 'eduEvEvent',
};

/** "in 3 days", "today", "2 days ago". */
export const relativeDays = (n: number, t: TranslateFn): string =>
  n === 0 ? t('datesToday') : n === 1 ? t('datesTomorrow') : n > 1 ? t('datesInDays').replace('{n}', String(n)) : t('eduDaysAgo').replace('{n}', String(-n));

/** Numeric text field → number, with an empty field staying empty. */
export const num = (v: string): number | undefined => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
