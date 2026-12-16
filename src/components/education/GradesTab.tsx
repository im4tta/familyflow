import { assessmentPercent, averagePercent, gradeFor, subjectSummaries } from '@shared/education';
import type { Assessment } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { Plus, TrendingDown, TrendingUp } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import type { Education } from '../../hooks/useEducation';
import { Button, Chip, EmptyState, List, ListRow, ProgressBar, Section } from '../UI';
import { pct, shortDate, subjectName } from './shared';

/** Every grade, filtered by term, with an average for each subject. */
export const GradesTab: React.FC<{
  edu: Education;
  lang: string;
  t: TranslateFn;
  onAdd: () => void;
  onOpen: (a: Assessment) => void;
}> = ({ edu, lang, t, onAdd, onOpen }) => {
  const [term, setTerm] = useState('');
  const year = edu.profile?.academicYear;
  const scale = edu.profile?.gradingScale ?? [];
  const nameOf = (id: string) =>
    subjectName(
      edu.subjects.find((s) => s.id === id),
      lang,
    );

  const shown = useMemo(
    () =>
      edu.assessments
        .filter((a) => (!year || a.academicYear === year) && (!term || a.term === term))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    [edu.assessments, year, term],
  );
  const summaries = useMemo(() => subjectSummaries(edu.subjects, shown).filter((s) => s.count > 0), [edu.subjects, shown]);

  if (!edu.profile || edu.subjects.length === 0) return <EmptyState icon={<Plus />} title={t('eduNeedSchool')} message={t('eduNeedSchoolHint')} />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          <Chip selected={!term} onClick={() => setTerm('')}>
            {t('eduAllTerms')}
          </Chip>
          {edu.profile.terms.map((x) => (
            <Chip key={x} selected={term === x} onClick={() => setTerm(x)}>
              {x}
            </Chip>
          ))}
        </div>
        <Button size="sm" icon={<Plus />} onClick={onAdd}>
          {t('eduAddGrade')}
        </Button>
      </div>

      {summaries.length > 0 && (
        <Section title={t('eduBySubject')}>
          <div className="glass-panel space-y-3 rounded-2xl p-4">
            {summaries.map((s) => {
              const target = edu.subjects.find((x) => x.id === s.subjectId)?.target;
              return (
                <div key={s.subjectId}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-footnote">
                    <span className="min-w-0 truncate font-medium text-slate-900 dark:text-white">{nameOf(s.subjectId)}</span>
                    <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-slate-700 dark:text-slate-200">
                      {s.trend === 'improving' && <TrendingUp size={14} className="text-emerald-600" aria-label={t('eduImproving')} />}
                      {s.trend === 'declining' && <TrendingDown size={14} className="text-rose-600" aria-label={t('eduDeclining')} />}
                      {pct(s.average)}
                      {gradeFor(s.average, scale) ? ` · ${gradeFor(s.average, scale)}` : ''}
                      {target ? <span className="text-slate-500"> / {pct(target)}</span> : null}
                    </span>
                  </div>
                  <ProgressBar
                    value={s.average ?? 0}
                    tone={target && (s.average ?? 0) < target ? 'amber' : 'green'}
                    striped={false}
                    label={nameOf(s.subjectId)}
                  />
                </div>
              );
            })}
            <p className="pt-1 text-footnote text-slate-600 dark:text-slate-300">
              {t('eduAverage')}: <b>{pct(averagePercent(shown))}</b>
            </p>
          </div>
        </Section>
      )}

      <Section title={t('eduGrades')}>
        {shown.length === 0 ? (
          <EmptyState title={t('eduNoGrades')} message={t('eduNoGradesHint')} />
        ) : (
          <List>
            {shown.map((a) => {
              const p = assessmentPercent(a);
              return (
                <ListRow
                  key={a.id}
                  title={a.title}
                  subtitle={`${nameOf(a.subjectId)} · ${a.term} · ${shortDate(a.date)}`}
                  trailing={
                    <span className="block">
                      <span className="block font-semibold">
                        {a.score}/{a.maxScore}
                      </span>
                      <span className="block text-footnote text-slate-500 dark:text-slate-400">
                        {[pct(p === null ? null : Math.round(p * 10) / 10), a.grade || gradeFor(p, scale)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  }
                  onClick={() => onOpen(a)}
                />
              );
            })}
          </List>
        )}
      </Section>
    </div>
  );
};
