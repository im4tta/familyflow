import { todayISO } from '@shared/dates';
import { EVENT_LEADS, type FamilyEvent, lastDay } from '@shared/events';
import { cycleDays } from '@shared/frequency';
import { daysUntil } from '@shared/leadTimes';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { useDiscardGuard } from '../safety';
import { Button, Chip, DatePicker, Input, Modal, TextArea } from '../UI';
import { FrequencyField } from '../views/FrequencyField';

export const blankEvent = (date: string = todayISO()): FamilyEvent => ({ id: newId(), title: '', date, remindDays: [1, 0] });

const LEAD_KEY = { 0: 'calRemind0', 1: 'calRemind1', 7: 'calRemind7' } as const;

/** Add or change a family event: what, which day (or days), at what time and where, and when to remind the parents. */
export const EventSheet: React.FC<{ initial: FamilyEvent; isNew: boolean; t: TranslateFn; onClose: () => void }> = ({ initial, isNew, t, onClose }) => {
  const actions = useRecordActions();
  const [d, setD] = useState({
    title: initial.title,
    date: initial.date,
    endDate: initial.endDate ?? '',
    time: initial.time ?? '',
    place: initial.place ?? '',
    note: initial.note ?? '',
    remindDays: initial.remindDays,
    repeat: initial.repeat ?? '',
    repeatUntil: initial.repeatUntil ?? '',
  });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const endBeforeStart = !!d.endDate && d.endDate < d.date;
  const untilBeforeStart = !!d.repeat && !!d.repeatUntil && d.repeatUntil < d.date;
  // A trip of 10 days that repeats every week would be on top of itself.
  const tooLong = !!d.repeat && daysUntil(lastDay(d), d.date) >= cycleDays(d.repeat);

  const save = () => {
    setTouched(true);
    if (!d.title.trim() || !d.date || endBeforeStart || untilBeforeStart || tooLong) return;
    markSaved();
    actions.save('familyEvent', {
      id: initial.id,
      title: d.title.trim(),
      date: d.date,
      endDate: d.endDate || null,
      time: d.time || null,
      place: d.place.trim() || null,
      note: d.note.trim() || null,
      remindDays: d.remindDays,
      repeat: d.repeat || null,
      repeatUntil: d.repeat && d.repeatUntil ? d.repeatUntil : null,
    });
    onClose();
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', d.title),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove('familyEvent', initial.id);
    onClose();
  };
  const toggle = (days: number) =>
    setD({ ...d, remindDays: d.remindDays.includes(days) ? d.remindDays.filter((x) => x !== days) : [...d.remindDays, days].sort((a, b) => a - b) });

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('calEventAdd') : t('calEventEdit')}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="danger" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <Input
        label={t('calEventTitle')}
        value={d.title}
        maxLength={100}
        placeholder={t('calEventTitleHint')}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('date')} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
        <DatePicker
          label={t('calEventUntil')}
          value={d.endDate}
          error={touched && endBeforeStart ? t('calErrEnd') : undefined}
          onChange={(e) => setD({ ...d, endDate: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('calEventTime')} type="time" value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} />
        <Input label={t('calEventPlace')} value={d.place} maxLength={100} onChange={(e) => setD({ ...d, place: e.target.value })} />
      </div>
      <FrequencyField
        t={t}
        label={t('calRepeat')}
        noneLabel={t('calRepeatNever')}
        value={d.repeat}
        onChange={(repeat) => setD({ ...d, repeat })}
        aside={
          d.repeat ? (
            <DatePicker
              label={t('calRepeatUntil')}
              value={d.repeatUntil}
              error={touched && untilBeforeStart ? t('calErrRepeatUntil') : undefined}
              onChange={(e) => setD({ ...d, repeatUntil: e.target.value })}
            />
          ) : undefined
        }
      />
      {touched && tooLong && (
        <p role="alert" className="-mt-2 mb-4 text-footnote font-medium text-rose-700 dark:text-rose-400">
          {t('calErrRepeatLong')}
        </p>
      )}
      <TextArea label={t('eduNotes')} value={d.note} maxLength={300} onChange={(e) => setD({ ...d, note: e.target.value })} />
      <fieldset className="m-0 mb-4 min-w-0 border-0 p-0">
        <legend className="mb-1.5 block text-footnote font-medium text-slate-600 dark:text-slate-300">{t('calRemind')}</legend>
        <div className="flex flex-wrap gap-2">
          {EVENT_LEADS.map((days) => (
            <Chip key={days} selected={d.remindDays.includes(days)} onClick={() => toggle(days)}>
              {t(LEAD_KEY[days])}
            </Chip>
          ))}
        </div>
      </fieldset>
    </Modal>
  );
};
