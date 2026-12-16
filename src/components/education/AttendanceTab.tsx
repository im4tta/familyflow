import { addMonths, toISODate } from '@shared/dates';
import { attendanceSummary, monthlyAttendance } from '@shared/education';
import type { Attendance, AttendanceStatus } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import type { Education } from '../../hooks/useEducation';
import { IconButton, Section, StatTile } from '../UI';
import { ATTENDANCE_KEY, longDate, pct } from './shared';

const COLOR: Record<AttendanceStatus, string> = {
  present: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
  late: 'bg-amber-500/20 text-amber-900 dark:text-amber-300',
  absent: 'bg-rose-500/15 text-rose-800 dark:text-rose-300',
  excused: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
  holiday: 'bg-violet-500/15 text-violet-800 dark:text-violet-300',
};
const LETTER: Record<AttendanceStatus, string> = { present: '✓', late: 'L', absent: 'A', excused: 'E', holiday: 'H' };

/** A month of school days: tap a day to mark it, see the month's rate and the year at a glance. */
export const AttendanceTab: React.FC<{
  edu: Education;
  today: string;
  t: TranslateFn;
  onMark: (date: string, current?: Attendance) => void;
}> = ({ edu, today, t, onMark }) => {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [y, m] = month.split('-').map(Number);
  const byDate = useMemo(() => new Map(edu.attendance.map((r) => [r.date, r])), [edu.attendance]);
  const summary = useMemo(() => attendanceSummary(edu.attendance, `${month}-01`, `${month}-31`), [edu.attendance, month]);
  const year = useMemo(() => monthlyAttendance(edu.attendance, y), [edu.attendance, y]);
  const yearSummary = useMemo(() => attendanceSummary(edu.attendance, `${y}-01-01`, `${y}-12-31`), [edu.attendance, y]);

  const first = new Date(y, m - 1, 1);
  const days = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday first
  const move = (by: number) => setMonth(toISODate(addMonths(first, by)).slice(0, 7));
  const title = first.toLocaleDateString(document.documentElement.lang || undefined, { month: 'long', year: 'numeric' });
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Date(2026, 9, 5 + i).toLocaleDateString(document.documentElement.lang || undefined, { weekday: 'narrow' }),
  );

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-3">
        <div className="mb-2 flex items-center justify-between">
          <IconButton label={t('eduPrevMonth')} icon={<ChevronLeft />} onClick={() => move(-1)} />
          <h2 className="text-headline text-slate-900 dark:text-white" aria-live="polite">
            {title}
          </h2>
          <IconButton label={t('eduNextMonth')} icon={<ChevronRight />} onClick={() => move(1)} />
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {weekdays.map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: seven fixed weekday headings
            <span key={i} className="pb-1 text-caption font-semibold text-slate-500" aria-hidden="true">
              {w}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: empty cells before the first day
            <span key={`lead-${i}`} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, '0')}`;
            const rec = byDate.get(date);
            const weekend = [0, 6].includes(new Date(y, m - 1, i + 1).getDay());
            return (
              <button
                key={date}
                type="button"
                onClick={() => onMark(date, rec)}
                aria-label={`${longDate(date)}${rec ? `: ${t(ATTENDANCE_KEY[rec.status])}` : ''}`}
                className={`relative flex min-h-11 flex-col items-center justify-center rounded-xl text-footnote tabular-nums transition active:scale-95 ${
                  rec
                    ? COLOR[rec.status]
                    : weekend
                      ? 'text-slate-500 dark:text-slate-400'
                      : 'bg-slate-50 text-slate-700 dark:bg-white/[0.05] dark:text-slate-200'
                } ${date === today ? 'ring-2 ring-primary' : ''}`}
              >
                <span>{i + 1}</span>
                {rec && (
                  <span className="text-[10px] font-bold leading-none" aria-hidden="true">
                    {LETTER[rec.status]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-caption text-slate-600 dark:text-slate-300">
          {(Object.keys(COLOR) as AttendanceStatus[]).map((s) => (
            <li key={s} className="inline-flex items-center gap-1">
              <span className={`inline-flex size-5 items-center justify-center rounded-md text-[10px] font-bold ${COLOR[s]}`} aria-hidden="true">
                {LETTER[s]}
              </span>
              {t(ATTENDANCE_KEY[s])}
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t('eduAttendanceRate')} value={pct(summary.rate)} hint={title} />
        <StatTile
          label={t('eduAtPresent')}
          value={summary.present + summary.late}
          hint={summary.late ? `${summary.late} ${t('eduAtLate').toLowerCase()}` : undefined}
        />
        <StatTile label={t('eduAtAbsent')} value={summary.absent} />
        <StatTile label={t('eduAtExcused')} value={summary.excused} />
      </div>

      <Section title={`${t('eduYearSummary')} ${y}`}>
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex h-28 items-end gap-1.5" role="img" aria-label={`${t('eduAttendanceRate')} ${pct(yearSummary.rate)}`}>
            {year.map((row) => (
              <div key={row.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <div
                  className={`w-full rounded-t-md ${row.rate === null ? 'bg-slate-100 dark:bg-white/10' : row.rate >= 90 ? 'bg-emerald-500' : row.rate >= 75 ? 'bg-amber-500' : 'bg-rose-500'}`}
                  style={{ height: `${row.rate === null ? 4 : Math.max(6, row.rate)}%` }}
                  title={`${new Date(y, row.month - 1, 1).toLocaleDateString(document.documentElement.lang || undefined, { month: 'long' })}: ${pct(row.rate)}`}
                />
                <span className="text-[10px] text-slate-500" aria-hidden="true">
                  {new Date(y, row.month - 1, 1).toLocaleDateString(document.documentElement.lang || undefined, { month: 'narrow' })}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-footnote text-slate-600 dark:text-slate-300">
            {t('eduAttendanceRate')} {y}: <b>{pct(yearSummary.rate)}</b> · {t('eduAtAbsent')} {yearSummary.absent} · {t('eduAtExcused')} {yearSummary.excused}
          </p>
        </div>
      </Section>
    </div>
  );
};
