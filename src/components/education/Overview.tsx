import {
  assignmentCounts,
  assignmentState,
  attendanceSummary,
  averagePercent,
  daysUntil,
  gradeFor,
  sortAssignments,
  strongestAndWeakest,
  subjectSummaries,
  termAverages,
  termChange,
  upcomingEvents,
} from '@shared/education';
import type { TranslateFn } from '@shared/types';
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, GraduationCap, TrendingDown, TrendingUp, UserCheck } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import type { Education } from '../../hooks/useEducation';
import { Badge, List, ListRow, ProgressBar, Section, StatTile } from '../UI';
import { EVENT_KEY, pct, relativeDays, shortDate, subjectName } from './shared';

export type EduTab = 'overview' | 'grades' | 'homework' | 'attendance' | 'school';

/** The education dashboard: how the year is going, what is due, how often the child is in school and what is coming. */
export const Overview: React.FC<{ edu: Education; today: string; lang: string; t: TranslateFn; onOpen: (tab: EduTab) => void }> = ({
  edu,
  today,
  lang,
  t,
  onOpen,
}) => {
  const year = edu.profile?.academicYear;
  const scale = edu.profile?.gradingScale ?? [];
  const model = useMemo(() => {
    const inYear = edu.assessments.filter((a) => !year || a.academicYear === year);
    const overall = averagePercent(inYear);
    const summaries = subjectSummaries(edu.subjects, inYear);
    const terms = edu.profile ? termAverages(inYear, edu.profile.terms, year) : [];
    const month = today.slice(0, 7);
    return {
      overall,
      summaries,
      extremes: strongestAndWeakest(summaries),
      terms,
      change: termChange(terms),
      counts: assignmentCounts(edu.assignments, today),
      open: sortAssignments(edu.assignments, today).filter((a) => !['completed', 'submitted'].includes(assignmentState(a, today))),
      month: attendanceSummary(edu.attendance, `${month}-01`, `${month}-31`),
      events: upcomingEvents(edu.events, today, 3),
    };
  }, [edu, year, today]);
  const nameOf = (id: string | null | undefined) =>
    subjectName(
      edu.subjects.find((s) => s.id === id),
      lang,
    );
  const grade = gradeFor(model.overall, scale);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <StatTile
          icon={<GraduationCap />}
          tone="purple"
          label={t('eduAverage')}
          value={pct(model.overall)}
          hint={
            [grade, model.change ? `${model.change.delta > 0 ? '+' : ''}${model.change.delta} ${t('eduPoints')}` : null].filter(Boolean).join(' · ') ||
            undefined
          }
          onClick={() => onOpen('grades')}
        />
        <StatTile
          icon={<UserCheck />}
          tone="green"
          label={t('eduAttendanceMonth')}
          value={pct(model.month.rate)}
          hint={model.month.schoolDays ? t('eduDaysCount').replace('{n}', String(model.month.schoolDays)) : t('eduNoMarks')}
          onClick={() => onOpen('attendance')}
        />
        <StatTile
          icon={<ClipboardList />}
          tone="blue"
          label={t('eduOpenHomework')}
          value={model.counts.open}
          hint={
            model.counts.overdue
              ? `${model.counts.overdue} ${t('eduOverdue').toLowerCase()}`
              : model.counts.dueToday
                ? `${model.counts.dueToday} ${t('eduDueToday').toLowerCase()}`
                : undefined
          }
          onClick={() => onOpen('homework')}
        />
        <StatTile
          icon={<CalendarClock />}
          tone="orange"
          label={t('eduNextEvent')}
          value={model.events[0] ? shortDate(model.events[0].date) : '–'}
          hint={model.events[0]?.title}
          onClick={() => onOpen('school')}
        />
      </div>

      {model.open.length > 0 && (
        <Section title={t('eduHomeworkDue')}>
          <List>
            {model.open.slice(0, 4).map((a) => {
              const state = assignmentState(a, today);
              return (
                <ListRow
                  key={a.id}
                  title={a.title}
                  subtitle={[nameOf(a.subjectId), shortDate(a.dueDate)].filter(Boolean).join(' · ')}
                  trailing={
                    <Badge color={state === 'overdue' ? 'red' : state === 'dueToday' ? 'orange' : state === 'dueSoon' ? 'yellow' : 'gray'}>
                      {state === 'overdue' && <AlertTriangle />}
                      {relativeDays(daysUntil(a.dueDate, today), t)}
                    </Badge>
                  }
                  onClick={() => onOpen('homework')}
                />
              );
            })}
          </List>
        </Section>
      )}

      {model.summaries.some((s) => s.average !== null) && (
        <Section title={t('eduSubjects')}>
          <div className="glass-panel space-y-3 rounded-2xl p-4">
            {model.summaries
              .filter((s) => s.average !== null)
              .sort((a, b) => (b.average ?? 0) - (a.average ?? 0))
              .map((s) => (
                <div key={s.subjectId}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-footnote">
                    <span className="min-w-0 truncate font-medium text-slate-900 dark:text-white">{nameOf(s.subjectId)}</span>
                    <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-slate-700 dark:text-slate-200">
                      {s.trend === 'improving' && <TrendingUp size={14} className="text-emerald-600" aria-label={t('eduImproving')} />}
                      {s.trend === 'declining' && <TrendingDown size={14} className="text-rose-600" aria-label={t('eduDeclining')} />}
                      {pct(s.average)}
                    </span>
                  </div>
                  <ProgressBar
                    value={s.average ?? 0}
                    tone={(s.average ?? 0) >= 75 ? 'green' : (s.average ?? 0) >= 50 ? 'amber' : 'red'}
                    striped={false}
                    label={nameOf(s.subjectId)}
                  />
                </div>
              ))}
            {model.extremes && (
              <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-footnote text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 size={14} className="text-emerald-600" aria-hidden="true" /> {t('eduStrongest')}:{' '}
                  <b>{nameOf(model.extremes.strongest.subjectId)}</b>
                </span>
                <span>
                  {t('eduWeakest')}: <b>{nameOf(model.extremes.weakest.subjectId)}</b>
                </span>
              </p>
            )}
          </div>
        </Section>
      )}

      {model.terms.some((r) => r.average !== null) && (
        <Section title={t('eduTerms')}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {model.terms.map((r) => (
              <StatTile key={r.term} label={r.term} value={pct(r.average)} hint={r.count ? t('eduGradesCount').replace('{n}', String(r.count)) : undefined} />
            ))}
          </div>
        </Section>
      )}

      {model.events.length > 0 && (
        <Section title={t('eduComingUp')}>
          <List>
            {model.events.map((e) => (
              <ListRow
                key={e.id}
                title={e.title}
                subtitle={`${t(EVENT_KEY[e.kind])} · ${shortDate(e.date)}${e.time ? ` · ${e.time}` : ''}`}
                trailing={relativeDays(daysUntil(e.date, today), t)}
                onClick={() => onOpen('school')}
              />
            ))}
          </List>
        </Section>
      )}
    </div>
  );
};
