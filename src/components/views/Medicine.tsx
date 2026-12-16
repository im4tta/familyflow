import { type DoseLog, type Drug, drugEnded, type MedCourse, recoveryClosesIllness } from '@shared/medicine';
import type { Caregiver, GrowthRecord, MedicalRecord, TranslateFn } from '@shared/types';
import { useQuery } from '@tanstack/react-query';
import { Info, Pill, Plus } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { useRecords } from '../../hooks/useRecords';
import { fetchMedicineInfo } from '../../services/api';
import { CareSheet } from '../illness/CareSheet';
import { Cabinet } from '../medicine/Cabinet';
import { CourseCard } from '../medicine/CourseCard';
import { DoseHistory, entriesOf } from '../medicine/DoseHistory';
import { DoseSheet } from '../medicine/DoseSheet';
import { fill } from '../medicine/format';
import { PrescriptionSheet } from '../medicine/PrescriptionSheet';
import { Skeleton } from '../Skeleton';
import { Button, EmptyState, List, ListRow, Section } from '../UI';

/** A course is over when it was stopped, or every medicine on it has run its course. */
const isOver = (course: MedCourse, logs: DoseLog[], now: Date) => !!course.stopped || course.drugs.every((d) => drugEnded(course, d, logs, now));

interface Props {
  t: TranslateFn;
  userName: string;
  members: Caregiver[];
  /** The person chosen in Health, or 'all' for the whole family. */
  memberId: string;
  /** The Health records, so a prescription can be linked to the illness it treats, and the illness opened from here. */
  health: MedicalRecord[];
  /** Growth measurements, for the children's dose guide when medicine is given at home. */
  growth?: GrowthRecord[];
  onHealthChanged: () => void;
  onOpenIllness: (illness: MedicalRecord) => void;
  /** A dose to log, from "🕐 Other time" under a medicine notification: its sheet opens once the plan has loaded. */
  giveRequest?: GiveRequest | null;
  onGiveRequestDone?: () => void;
}

export interface GiveRequest {
  courseId: string;
  drugId: string;
  slot: string | null;
}

/**
 * The family's medicine, the Medicine tab of Health: each prescription with its medicines, where each one stands (given so far,
 * when the next is due, when an as-needed one may be given again) and a Give button, then every dose given day by day. A
 * prescription is linked to the illness it treats. The spacing rules and reminders follow the prescription as it was entered
 * (shared/medicine.ts); the reminders themselves come from the server (api/_lib/medicineReminders.ts) and the bot's /medicine.
 * Parents only.
 */
export const MedicineView: React.FC<Props> = ({
  t,
  userName,
  members,
  memberId,
  health,
  growth = [],
  onHealthChanged,
  onOpenIllness,
  giveRequest,
  onGiveRequestDone,
}) => {
  const { data, isPending, isError, refetch } = useRecords(['medCourse', 'doseLog']);
  const info = useQuery({ queryKey: ['medicine-info'], queryFn: fetchMedicineInfo, staleTime: 60_000 });
  const now = new Date(useNow(30_000));
  const [sheet, setSheet] = useState<{ course?: MedCourse } | null>(null);
  const [quick, setQuick] = useState(false);
  const [dose, setDose] = useState<{ course: MedCourse; drug: Drug; log?: DoseLog; slot?: string | null } | null>(null);

  const everyCourse = data?.medCourse ?? [];
  // From a notification's "🕐 Other time": the dose sheet for that medicine and planned time, starting at the time now.
  useEffect(() => {
    if (!giveRequest || !data) return;
    const course = data.medCourse?.find((c) => c.id === giveRequest.courseId);
    const drug = course?.drugs.find((d) => d.id === giveRequest.drugId);
    if (course && drug) setDose({ course, drug, slot: giveRequest.slot });
    onGiveRequestDone?.();
  }, [giveRequest, data, onGiveRequestDone]);
  const logs = useMemo(() => data?.doseLog ?? [], [data]);
  const courses = everyCourse.filter((c) => memberId === 'all' || c.memberId === memberId);
  const current = courses.filter((c) => !isOver(c, logs, now));
  const finished = courses.filter((c) => isOver(c, logs, now));
  const nameOf = (c: MedCourse) => members.find((m) => m.id === c.memberId)?.name.replace(/\s*\(.*\)$/, '') ?? c.patientName ?? '';
  const illnessOf = (c: MedCourse) => health.find((r) => r.id === c.illnessId && r.type === 'Illness');
  const entries = entriesOf(courses, logs, nameOf);

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-40 w-full !rounded-3xl" />
        <Skeleton className="h-32 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 px-1">
        <p className="text-footnote text-slate-500 dark:text-slate-400">{t('mpSubtitle')}</p>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" icon={<Pill />} onClick={() => setQuick(true)}>
            {t('qgGiveShort')}
          </Button>
          <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setSheet({})}>
            {t('medAdd')}
          </Button>
        </div>
      </div>

      <Cabinet t={t} />

      {everyCourse.length === 0 && (
        <EmptyState
          icon={<Pill />}
          title={t('mpEmptyTitle')}
          message={t('mpEmptyMsg')}
          action={
            <Button icon={<Plus />} onClick={() => setSheet({})}>
              {t('medAdd')}
            </Button>
          }
        />
      )}
      {everyCourse.length > 0 && courses.length === 0 && (
        <EmptyState icon={<Pill />} title={fill(t('medNoneFor'), { name: members.find((m) => m.id === memberId)?.name.replace(/\s*\(.*\)$/, '') ?? '' })} />
      )}

      {current.map((course) => (
        <CourseCard
          key={course.id}
          t={t}
          course={course}
          logs={logs}
          now={now}
          who={nameOf(course)}
          userName={userName}
          illness={illnessOf(course)}
          onOpenIllness={onOpenIllness}
          closesIllness={recoveryClosesIllness(course, illnessOf(course), current)}
          onHealthChanged={onHealthChanged}
          onEdit={() => setSheet({ course })}
          onDose={(drug, log, slot) => setDose({ course, drug, log, slot })}
        />
      ))}

      {finished.length > 0 && (
        <Section title={t('medFinished')}>
          <List>
            {finished.map((course) => (
              <ListRow
                key={course.id}
                leading={<Pill size={18} aria-hidden="true" />}
                title={[nameOf(course), course.diagnosis].filter(Boolean).join(' · ')}
                subtitle={`${course.drugs.map((d) => d.name).join(', ')} · ${course.prescribedOn}`}
                onClick={() => setSheet({ course })}
              />
            ))}
          </List>
        </Section>
      )}

      {courses.length > 0 && (
        <DoseHistory
          t={t}
          entries={entries}
          showWho={memberId === 'all' && new Set(entries.map((e) => e.course.memberId)).size > 1}
          now={now}
          onOpen={({ course, drug, log }) => setDose({ course, drug, log })}
        />
      )}

      <div className="space-y-2 px-1 text-footnote text-slate-500 dark:text-slate-400">
        {info.data && !info.data.timed && everyCourse.length > 0 && (
          <p className="flex gap-2">
            <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{t('medTimedHint')}</span>
          </p>
        )}
        <p>{t('medNote')}</p>
      </div>

      {sheet && (
        <PrescriptionSheet
          key={sheet.course?.id ?? 'new'}
          t={t}
          members={members}
          userName={userName}
          initial={sheet.course}
          logs={logs}
          health={health}
          onHealthChanged={onHealthChanged}
          onClose={() => setSheet(null)}
        />
      )}
      {quick && (
        <CareSheet
          t={t}
          mode="give"
          members={members}
          userName={userName}
          health={health}
          growth={growth}
          courses={everyCourse}
          logs={logs}
          memberId={memberId === 'all' ? null : memberId}
          onHealthChanged={onHealthChanged}
          onClose={() => setQuick(false)}
        />
      )}
      {dose && (
        <DoseSheet
          key={dose.log?.id ?? `${dose.course.id}-${dose.drug.id}`}
          t={t}
          course={dose.course}
          drug={dose.drug}
          logs={logs.filter((l) => l.courseId === dose.course.id)}
          userName={userName}
          log={dose.log}
          slot={dose.slot}
          onClose={() => setDose(null)}
        />
      )}
    </div>
  );
};
