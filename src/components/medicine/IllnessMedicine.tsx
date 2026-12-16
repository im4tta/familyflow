import { type DoseLog, drugStatus, illnessFor, type MedCourse } from '@shared/medicine';
import type { MedicalRecord, TranslateFn } from '@shared/types';
import { Pill } from 'lucide-react';
import type React from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { toast } from '../Toast';
import { Button, List } from '../UI';
import { type DoseEntry, DoseHistory, entriesOf } from './DoseHistory';
import { dayLabel, drugLine, fill } from './format';
import { MedRow } from './MedRow';

interface Props {
  t: TranslateFn;
  illness: MedicalRecord;
  courses: MedCourse[];
  logs: DoseLog[];
  now: Date;
  /** Opens the medicine plan in Health. */
  onOpenPlan: () => void;
  /** Opens one dose to change or remove. */
  onOpenDose: (entry: DoseEntry) => void;
}

/**
 * What an illness in Health shows about its medicine: each prescription linked to it with where every medicine stands, and every
 * dose given for it day by day. A prescription for the same person written about the time the illness was recorded, but not yet
 * linked, is offered with a Link button. Nothing shows for an illness with no medicine plan.
 */
export const IllnessMedicine: React.FC<Props> = ({ t, illness, courses, logs, now, onOpenPlan, onOpenDose }) => {
  const actions = useRecordActions();
  const linked = courses.filter((c) => c.illnessId === illness.id);
  const offered = courses.filter((c) => !c.illnessId && illnessFor([illness], c));
  if (!linked.length && !offered.length) return null;

  const link = (course: MedCourse) => {
    actions.save('medCourse', { ...course, illnessId: illness.id });
    toast(fill(t('medLinkedToast'), { name: illness.title }));
  };

  return (
    <div className="space-y-4">
      {linked.length > 0 && (
        <div>
          <p className="mb-2 px-1 text-footnote font-medium text-slate-500 dark:text-slate-400">{t('medForIllness')}</p>
          <div className="space-y-3">
            {linked.map((course) => (
              <List key={course.id}>
                {course.drugs.map((drug) => {
                  const status = drugStatus(course, drug, logs, now);
                  return (
                    <MedRow
                      key={drug.id}
                      leading={<Pill size={18} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
                      title={drug.name}
                      lines={[
                        drug.dose,
                        drugLine(t, drug, status, now)
                          .map((p) => p.text)
                          .join(' · '),
                      ]}
                    />
                  );
                })}
              </List>
            ))}
          </div>
          <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={onOpenPlan}>
            {t('medOpenPlan')}
          </Button>
        </div>
      )}

      {offered.length > 0 && (
        <div>
          <p className="mb-2 px-1 text-footnote font-medium text-slate-500 dark:text-slate-400">{t('medLinkAsk')}</p>
          <List>
            {offered.map((course) => (
              <MedRow
                key={course.id}
                leading={<Pill size={18} aria-hidden="true" />}
                title={[course.diagnosis, dayLabel(course.prescribedOn)].filter(Boolean).join(' · ')}
                lines={[course.drugs.map((d) => d.name).join(', ')]}
                trailing={
                  <Button size="sm" variant="secondary" onClick={() => link(course)}>
                    {t('medLinkCourse')}
                  </Button>
                }
              />
            ))}
          </List>
        </div>
      )}

      {linked.length > 0 && <DoseHistory t={t} entries={entriesOf(linked, logs, () => '')} showWho={false} now={now} onOpen={onOpenDose} />}
    </div>
  );
};
