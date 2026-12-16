import { todayISO } from '@shared/dates';
import {
  answeringSlot,
  clockOf,
  courseDay,
  type DoseLog,
  type Drug,
  dayOf,
  doseLogFor,
  drugStatus,
  type MedCourse,
  planSlots,
  type Slot,
  usualAmount,
} from '@shared/medicine';
import type { MedicalRecord, TranslateFn } from '@shared/types';
import { Ban, BellRing, Check, Clock, HeartPulse, Pencil, Pill, SkipForward, Thermometer } from 'lucide-react';
import type React from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Button, IconButton, IconTile, List, Section } from '../UI';
import { dayLabel, drugLine, fill, TONE_CLASS, timeLabel } from './format';
import { MedRow } from './MedRow';

interface Props {
  t: TranslateFn;
  course: MedCourse;
  logs: DoseLog[];
  now: Date;
  /** Who it is for. */
  who: string;
  /** Who is giving the doses (saved with each). */
  userName: string;
  onEdit: () => void;
  /** The illness in Health this course treats, when it is linked to one, and a way to open it. */
  illness?: MedicalRecord;
  onOpenIllness?: (illness: MedicalRecord) => void;
  /** Closing the course as recovered also marks that illness recovered (see recoveryClosesIllness), and Health reloads. */
  closesIllness?: boolean;
  onHealthChanged?: () => void;
  /** Open the sheet to log a dose at another time (or with an amount to type), or change one that was logged. */
  onDose: (drug: Drug, log?: DoseLog, slot?: string | null) => void;
}

type Row = { key: string; at: Date; drug: Drug } & ({ log: DoseLog } | { slot: Slot });

/**
 * One course: each medicine with where it stands and a Give button, and below it today's doses in order (given, skipped, and what is
 * still planned). Giving a dose that the spacing rules say is too soon asks first, and can still be done if it really was given.
 */
export const CourseCard: React.FC<Props> = ({
  t,
  course,
  logs,
  now,
  who,
  userName,
  onEdit,
  illness,
  onOpenIllness,
  closesIllness,
  onHealthChanged,
  onDose,
}) => {
  const actions = useRecordActions();
  const today = dayOf(now);

  const record = (drug: Drug, extra: { slot?: string | null; skipped?: boolean }) => {
    const at = new Date();
    const amount = usualAmount(drug, logs);
    const log = doseLogFor(course, drug, at, {
      id: newId(),
      by: userName,
      slot: extra.slot ?? answeringSlot(course, drug, logs, at),
      ...(extra.skipped ? { skipped: true } : amount ? { dose: amount } : {}),
    });
    actions.save('doseLog', log);
    return { log, at };
  };

  // Give opens the dose sheet, starting at the time now, so the time it was really given can be picked (and the amount checked).
  // The sheet says if it is too soon, and says when the next one is allowed once it is saved.
  const give = (drug: Drug, slot?: string) => onDose(drug, undefined, slot ?? null);

  /** The person has recovered: the reminders stop and the course moves to Finished (the log stays), and so does the illness it treats. */
  const closeRecovered = async () => {
    const illnessNote = closesIllness && illness ? fill(t('medRecoveredIllness'), { name: illness.title }) : '';
    const sure = await ask({
      title: t('medRecoveredTitle'),
      message: [t('medStopMsg'), illnessNote].filter(Boolean).join(' '),
      confirm: t('medRecoveredConfirm'),
      cancel: t('cancel'),
    });
    if (!sure) return;
    if (closesIllness && illness) {
      // The illness is written first: if that fails the course stays open, so nothing is half done.
      try {
        await saveHealthRecord({ ...illness, status: 'Recovered', endDate: todayISO() });
      } catch (e) {
        return void toast(e instanceof Error ? e.message : t('networkError'), 'error');
      }
      onHealthChanged?.();
    }
    actions.save('medCourse', { ...course, stopped: true });
    toast(t('medRecoveredToast'));
  };

  const skip = (drug: Drug, slot: string) => {
    record(drug, { slot, skipped: true });
    toast(fill(t('medSkippedToast'), { drug: drug.name }));
  };

  const rows: Row[] = course.drugs
    .flatMap((drug): Row[] => [
      ...logs
        .filter((l) => l.courseId === course.id && l.drugId === drug.id && l.day === today)
        .map((log) => ({ key: log.id, at: new Date(log.givenAt), drug, log })),
      ...planSlots(course, drug, logs, now, today)
        .filter((s) => s.day === today && s.state !== 'given' && s.state !== 'skipped')
        .map((slot) => ({ key: `${drug.id}-${slot.slot}`, at: slot.dueAt, drug, slot })),
    ])
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const stateText = (s: Slot) =>
    ({
      upcoming: t('medStateUpcoming'),
      due: t('medStateDue'),
      late: t('medStateLate'),
      missed: t('medStateMissed'),
      dropped: t('medStateDropped'),
      given: t('medStateGiven'),
      skipped: t('medStateSkipped'),
    })[s.state];

  return (
    <div className="space-y-3">
      <Section
        title={who}
        action={
          <Button size="sm" variant="ghost" icon={<Pencil />} onClick={onEdit}>
            {t('edit')}
          </Button>
        }
      >
        <div className="px-1 -mt-1 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-slate-500 dark:text-slate-400">
          <span>{[course.diagnosis, fill(t('medDay'), { n: Math.max(1, courseDay(course, today)) })].filter(Boolean).join(' · ')}</span>
          {illness && onOpenIllness && (
            <button
              type="button"
              onClick={() => onOpenIllness(illness)}
              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <Thermometer size={13} aria-hidden="true" />
              {fill(t('medIllnessLine'), { name: illness.title })}
            </button>
          )}
        </div>
        <List>
          {course.drugs.map((drug) => {
            const status = drugStatus(course, drug, logs, now);
            const line = drugLine(t, drug, status, now);
            const hot = status.next?.state === 'due' || status.next?.state === 'late';
            const ready = drug.kind === 'asNeeded' && !status.ended && !status.blocks.length;
            return (
              <MedRow
                key={drug.id}
                leading={<IconTile icon={<Pill />} tone={status.ended ? 'gray' : hot ? 'red' : drug.kind === 'asNeeded' ? 'orange' : 'primary'} size="sm" />}
                title={
                  <span>
                    {drug.name}
                    {drug.generic ? <span className="font-normal text-slate-500 dark:text-slate-400"> ({drug.generic})</span> : null}
                  </span>
                }
                lines={[
                  drug.dose,
                  <span key="status">
                    {line.map((p, i) => (
                      <span key={p.text} className={TONE_CLASS[p.tone]}>
                        {i > 0 ? ' · ' : ''}
                        {p.text}
                      </span>
                    ))}
                  </span>,
                ]}
                trailing={
                  status.ended ? undefined : (
                    <Button size="sm" variant={hot || ready ? 'primary' : 'secondary'} onClick={() => give(drug)}>
                      {t('medGive')}
                    </Button>
                  )
                }
                onClick={() => onDose(drug)}
              />
            );
          })}
        </List>
        <Button variant="secondary" className="mt-3 w-full" icon={<HeartPulse />} onClick={closeRecovered}>
          {t('medRecoveredClose')}
        </Button>
      </Section>

      <Section title={t('medToday')}>
        {rows.length === 0 ? (
          <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('medNothingToday')}</p>
        ) : (
          <List>
            {rows.map((row) => {
              if ('log' in row) {
                const { log, drug } = row;
                return (
                  <MedRow
                    key={row.key}
                    leading={<IconTile icon={log.skipped ? <SkipForward /> : <Check />} tone={log.skipped ? 'gray' : 'green'} size="sm" />}
                    title={`${timeLabel(t, clockOf(row.at))} · ${drug.name}`}
                    lines={[
                      [log.skipped ? t('medStateSkipped') : log.dose || drug.dose, log.by ? fill(t('medGivenBy'), { name: log.by }) : '']
                        .filter(Boolean)
                        .join(' · '),
                    ]}
                    onClick={() => onDose(drug, log)}
                  />
                );
              }
              const { slot, drug } = row;
              const actionable = slot.state === 'due' || slot.state === 'late' || slot.state === 'missed';
              return (
                <MedRow
                  key={row.key}
                  leading={
                    <IconTile
                      icon={slot.state === 'dropped' ? <Ban /> : actionable ? <BellRing /> : <Clock />}
                      tone={
                        slot.state === 'dropped' ? 'gray' : slot.state === 'late' || slot.state === 'missed' ? 'red' : slot.state === 'due' ? 'amber' : 'gray'
                      }
                      size="sm"
                    />
                  }
                  title={`${timeLabel(t, clockOf(slot.dueAt))} · ${drug.name}`}
                  lines={[`${drug.dose} · ${stateText(slot)}`]}
                  trailing={
                    actionable || slot.state === 'upcoming' ? (
                      <span className="flex items-center gap-1">
                        <IconButton
                          label={`${t('medSkip')}: ${drug.name}`}
                          icon={<SkipForward />}
                          variant="plain"
                          size="sm"
                          onClick={() => skip(drug, slot.slot)}
                        />
                        <Button size="sm" variant={actionable ? 'primary' : 'secondary'} onClick={() => give(drug, slot.slot)}>
                          {t('medGive')}
                        </Button>
                      </span>
                    ) : undefined
                  }
                />
              );
            })}
          </List>
        )}
        {course.drugs.some((d) => d.kind === 'scheduled') && (
          <p className="px-1 mt-2 text-caption text-slate-500 dark:text-slate-400">
            {course.drugs
              .filter((d) => d.kind === 'scheduled')
              .map((d) => {
                const end = drugStatus(course, d, logs, now).endsOn;
                return end ? `${d.name}: ${fill(t('medEnds'), { date: dayLabel(end) })}` : '';
              })
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </Section>
    </div>
  );
};
