import { type Block, clockOf, type DoseLog, type Drug, dayOf, dosesByDay, doseWarnings, type MedCourse } from '@shared/medicine';
import type { TranslateFn } from '@shared/types';
import { Check, SkipForward } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { Button, EmptyState, IconTile, List, Section } from '../UI';
import { dayTitle, fill, reasonText, timeLabel } from './format';
import { MedRow } from './MedRow';

/** One dose that was given or skipped, with the course and medicine it belongs to and who it was for. */
export interface DoseEntry {
  log: DoseLog;
  course: MedCourse;
  drug: Drug;
  who: string;
  /** The spacing rules this dose broke when it was given (empty for most). */
  warn: Block[];
}

/** Puts each log with its course and drug; a log whose course or medicine has gone is left out. */
export const entriesOf = (courses: readonly MedCourse[], logs: readonly DoseLog[], whoOf: (course: MedCourse) => string): DoseEntry[] => {
  const warnings = doseWarnings(courses, logs);
  return logs.flatMap((log) => {
    const course = courses.find((c) => c.id === log.courseId);
    const drug = course?.drugs.find((d) => d.id === log.drugId);
    return course && drug ? [{ log, course, drug, who: whoOf(course), warn: warnings.get(log.id) ?? [] }] : [];
  });
};

const countText = (t: TranslateFn, n: number) => (n === 1 ? t('medCountOne') : fill(t('medCountMany'), { n }));

/** The rows of one day's doses in the order they were given: time and medicine, then the amount, who gave it, and any note. */
export const DoseRows: React.FC<{ t: TranslateFn; entries: DoseEntry[]; showWho: boolean; onOpen: (entry: DoseEntry) => void }> = ({
  t,
  entries,
  showWho,
  onOpen,
}) => (
  <List>
    {entries.map((e) => (
      <MedRow
        key={e.log.id}
        leading={<IconTile icon={e.log.skipped ? <SkipForward /> : <Check />} tone={e.log.skipped ? 'gray' : 'green'} size="sm" />}
        title={`${timeLabel(t, clockOf(new Date(e.log.givenAt)))} · ${e.drug.name}`}
        lines={[
          [e.log.skipped ? t('medStateSkipped') : e.log.dose || e.drug.dose, showWho ? e.who : '', e.log.by ? fill(t('medGivenBy'), { name: e.log.by }) : '']
            .filter(Boolean)
            .join(' · '),
          e.log.note ?? '',
          // Given sooner than the plan allows: said once, in the row, so it is seen when the day is read back.
          e.warn.length ? (
            <span key="warn" className="text-amber-700 dark:text-amber-400">
              ⚠️ {t('medEarlyNote')} {e.warn.map((b) => reasonText(t, b, e.drug, e.course.drugs, new Date(e.log.givenAt))).join(' ')}
            </span>
          ) : (
            ''
          ),
        ].filter(Boolean)}
        onClick={() => onOpen(e)}
      />
    ))}
  </List>
);

/** How many days are listed before "Show earlier days". */
const FIRST_DAYS = 7;

/**
 * Every dose given, day by day with the newest day first: all of yesterday, the day before, and so on back to the first dose. Each
 * day says how many doses it had; tapping a dose opens it to change or remove.
 */
export const DoseHistory: React.FC<{
  t: TranslateFn;
  entries: DoseEntry[];
  showWho: boolean;
  now: Date;
  onOpen: (entry: DoseEntry) => void;
  title?: string;
}> = ({ t, entries, showWho, now, onOpen, title }) => {
  const [all, setAll] = useState(false);
  const days = dosesByDay(entries.map((e) => e.log));
  const shown = all ? days : days.slice(0, FIRST_DAYS);
  const today = dayOf(now);
  const byId = new Map(entries.map((e) => [e.log.id, e]));

  return (
    <Section title={title ?? t('medHistory')}>
      {days.length === 0 ? (
        <List>
          <EmptyState title={t('medHistoryNone')} />
        </List>
      ) : (
        <div className="space-y-4">
          {shown.map(({ day, doses }) => (
            <div key={day}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
                <h3 className="text-subhead font-semibold text-slate-900 dark:text-white">{dayTitle(t, day, today)}</h3>
                <span className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">{countText(t, doses.length)}</span>
              </div>
              <DoseRows t={t} showWho={showWho} entries={doses.flatMap((d) => byId.get(d.id) ?? [])} onOpen={onOpen} />
            </div>
          ))}
          {!all && days.length > FIRST_DAYS && (
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setAll(true)}>
              {t('medEarlier')}
            </Button>
          )}
        </div>
      )}
    </Section>
  );
};
