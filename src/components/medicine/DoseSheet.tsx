import { clockOf, type DoseLog, type Drug, dayOf, doseLogFor, giveBlocks, instantAt, type MedCourse, okFrom, tidyAmount, usualAmount } from '@shared/medicine';
import type { TranslateFn } from '@shared/types';
import { AlertTriangle } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Button, Chip, DatePicker, Input, Modal } from '../UI';
import { fill, reasonText, timeLabel, whenLabel } from './format';

interface Props {
  t: TranslateFn;
  course: MedCourse;
  drug: Drug;
  logs: DoseLog[];
  userName: string;
  /** The dose to change; leave out to log a new one. */
  log?: DoseLog;
  /** The planned time ("07:30") a new dose answers, when it was started from that row. */
  slot?: string | null;
  onClose: () => void;
}

/**
 * Log a dose at a time that is not now (it was given a while ago), or change or remove one that was logged. The spacing rules are
 * checked as the time is typed and say what is wrong, but never stop a dose that really was given from being written down.
 */
export const DoseSheet: React.FC<Props> = ({ t, course, drug, logs, userName, log, slot, onClose }) => {
  const actions = useRecordActions();
  const start = log ? new Date(log.givenAt) : new Date();
  const [day, setDay] = useState(dayOf(start));
  const [time, setTime] = useState(clockOf(start));
  // The amount is a real value, filled in from the dose given before or else from the plan, and can be changed like any text.
  const [amount, setAmount] = useState(log?.dose || usualAmount(drug, logs));
  const [note, setNote] = useState(log?.note ?? '');
  // Some phones give the time with seconds ("07:30:00").
  const validTime = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/.test(time);
  const at = validTime ? instantAt(day, time) : null;
  // Judge it against the other doses, not against the one being changed.
  const others = logs.filter((l) => l.id !== log?.id);
  const blocks = at && !log?.skipped ? giveBlocks(course, drug, others, at) : [];

  const save = () => {
    if (!at) return;
    const planned = log?.slot && log.day === day ? log.slot : null;
    const saved = doseLogFor(course, drug, at, {
      ...(log ?? {}),
      id: log?.id ?? newId(),
      by: log?.by ?? userName,
      dose: log?.skipped ? null : tidyAmount(amount) || null,
      note: note.trim() || null,
      slot: planned ?? slot ?? null,
    });
    actions.save('doseLog', saved);
    if (!log) {
      // A new dose: say it is written down, with Undo, and (for one that can be repeated) when the next one is allowed.
      toast(fill(t('medGivenToast'), { drug: drug.name, time: timeLabel(t, clockOf(at)) }), 'info', {
        label: t('undo'),
        onClick: () => actions.remove('doseLog', saved.id),
      });
      const next = drug.kind === 'asNeeded' ? okFrom(course, drug, [...others, saved], at) : null;
      if (next && next > new Date()) toast(fill(t('medNextToast'), { drug: drug.name, time: whenLabel(t, next, new Date()) }));
    }
    onClose();
  };
  const minutesAgo = (m: number) => {
    const d = new Date(Date.now() - m * 60_000);
    setDay(dayOf(d));
    setTime(clockOf(d));
  };
  const isNow = at !== null && Math.abs(at.getTime() - Date.now()) < 5 * 60_000;
  const remove = async () => {
    if (!log) return;
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', drug.name),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove('doseLog', log.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`${log ? t('medDoseEdit') : t('medDoseTitle')}: ${drug.name}`}
      footer={
        <div className="flex gap-2">
          {log && (
            <Button variant="danger" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" disabled={!at} onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('medWhen')} value={day} onChange={(e) => setDay(e.target.value)} />
        <Input label={t('time')} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <div className="-mt-2 mb-4 flex flex-wrap gap-2">
        <Chip selected={isNow} onClick={() => minutesAgo(0)}>
          {t('qgNow')}
        </Chip>
        <Chip onClick={() => minutesAgo(30)}>{t('qg30Ago')}</Chip>
        <Chip onClick={() => minutesAgo(60)}>{t('qg1hAgo')}</Chip>
      </div>
      <Input label={t('medAmount')} value={amount} maxLength={160} placeholder={t('medAmountHint')} onChange={(e) => setAmount(e.target.value)} />
      <Input label={t('notes')} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      {blocks.length > 0 && (
        <div role="status" className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-footnote text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{blocks.map((b) => reasonText(t, b, drug, course.drugs, at ?? new Date())).join(' ')}</span>
        </div>
      )}
    </Modal>
  );
};
