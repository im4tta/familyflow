import { assignmentCounts, assignmentState, daysUntil, effectiveStatus, sortAssignments } from '@shared/education';
import type { Assignment } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { Check, Paperclip, Plus, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import type { Education } from '../../hooks/useEducation';
import { useRecordActions } from '../../hooks/useRecords';
import { Badge, Button, EmptyState, List, ListRow, Section, Segmented } from '../UI';
import { relativeDays, STATUS_KEY, shortDate, subjectName } from './shared';

type Filter = 'open' | 'done' | 'all';

const badgeColor = (a: Assignment, today: string) => {
  const state = assignmentState(a, today);
  return state === 'completed'
    ? 'green'
    : state === 'submitted'
      ? 'blue'
      : state === 'overdue'
        ? 'red'
        : state === 'dueToday'
          ? 'orange'
          : state === 'dueSoon'
            ? 'yellow'
            : 'gray';
};

/** Homework: what is open, what is late, and a one-tap way to mark it done. */
export const HomeworkTab: React.FC<{
  edu: Education;
  today: string;
  lang: string;
  t: TranslateFn;
  onAdd: () => void;
  onOpen: (a: Assignment) => void;
}> = ({ edu, today, lang, t, onAdd, onOpen }) => {
  const actions = useRecordActions();
  const [filter, setFilter] = useState<Filter>('open');
  const counts = useMemo(() => assignmentCounts(edu.assignments, today), [edu.assignments, today]);
  const shown = useMemo(() => {
    const finished = (a: Assignment) => ['completed', 'submitted'].includes(assignmentState(a, today));
    return sortAssignments(edu.assignments, today).filter((a) => (filter === 'all' ? true : filter === 'done' ? finished(a) : !finished(a)));
  }, [edu.assignments, filter, today]);
  const nameOf = (id: string | null | undefined) =>
    subjectName(
      edu.subjects.find((s) => s.id === id),
      lang,
    );

  const toggle = (a: Assignment) => {
    const done = a.status === 'completed';
    actions.save('assignment', { ...a, status: done ? 'not_started' : 'completed', completedDate: done ? null : today });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Segmented<Filter>
          className="min-w-0 flex-1"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: `${t('eduOpen')} ${counts.open}` },
            { value: 'done', label: t('eduDone') },
            { value: 'all', label: t('all') },
          ]}
        />
        <Button size="sm" icon={<Plus />} onClick={onAdd}>
          {t('eduAddHomework')}
        </Button>
      </div>
      {counts.overdue > 0 && filter === 'open' && (
        <p role="status" className="rounded-2xl bg-rose-500/10 px-4 py-2.5 text-footnote font-semibold text-rose-700 dark:text-rose-300">
          {t('eduOverdueNote').replace('{n}', String(counts.overdue))}
        </p>
      )}
      <Section>
        {shown.length === 0 ? (
          <EmptyState title={filter === 'open' ? t('eduNoOpenHomework') : t('eduNoHomework')} message={t('eduNoHomeworkHint')} />
        ) : (
          <List>
            {shown.map((a) => {
              const status = effectiveStatus(a, today);
              return (
                <ListRow
                  key={a.id}
                  title={
                    <span className="inline-flex items-center gap-1.5">
                      {a.title}
                      {a.fileIds?.length ? <Paperclip size={13} className="text-slate-500" aria-label={t('filesTitle')} /> : null}
                    </span>
                  }
                  subtitle={[nameOf(a.subjectId), shortDate(a.dueDate), a.priority === 'high' ? t('eduPrHigh') : null].filter(Boolean).join(' · ')}
                  trailing={
                    <span className="flex items-center gap-2">
                      <Badge color={badgeColor(a, today)}>
                        {status === 'completed' || status === 'submitted' || status === 'late'
                          ? t(STATUS_KEY[status])
                          : relativeDays(daysUntil(a.dueDate, today), t)}
                      </Badge>
                      <button
                        type="button"
                        onClick={() => toggle(a)}
                        aria-label={a.status === 'completed' ? t('eduReopen') : t('eduMarkDone')}
                        className="inline-flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200"
                      >
                        {a.status === 'completed' ? <RotateCcw size={18} aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
                      </button>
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
