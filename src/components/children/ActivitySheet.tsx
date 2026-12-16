import { parseISODate } from '@shared/dates';
import { ACTIVITY_KINDS, type Activity, type ActivityKind } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { num } from '../education/shared';
import { useDiscardGuard } from '../safety';
import { Button, Chip, DatePicker, Input, Modal, Select, TextArea } from '../UI';

export const ACTIVITY_KEY: Record<ActivityKind, string> = {
  sport: 'actKindSport',
  cycling: 'actKindCycling',
  swimming: 'actKindSwimming',
  music: 'actKindMusic',
  drawing: 'actKindDrawing',
  reading: 'actKindReading',
  coding: 'actKindCoding',
  language: 'actKindLanguage',
  family: 'actKindFamily',
  other: 'actKindOther',
};

export const blankActivity = (childId: string, today: string): Activity => ({ id: newId(), childId, kind: 'sport', title: '', date: today });

/** Monday first, as the days are numbered by JavaScript (0 is Sunday). */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const weekdayLabel = (day: number) => new Date(2026, 9, 4 + day).toLocaleDateString(document.documentElement.lang || undefined, { weekday: 'short' }); // 4 Oct 2026 is a Sunday

/** Add or change an activity: a single session, or a lesson that repeats on some weekdays. */
export const ActivitySheet: React.FC<{ initial: Activity; isNew: boolean; childId: string; t: TranslateFn; onClose: () => void }> = ({
  initial,
  isNew,
  childId,
  t,
  onClose,
}) => {
  const actions = useRecordActions();
  const [d, setD] = useState({ ...initial, duration: initial.durationMin ? String(initial.durationMin) : '', weekdays: initial.repeatWeekdays ?? [] });
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const repeats = d.weekdays.length > 0;
  const duration = num(d.duration);
  const endError = repeats && d.repeatUntil && d.repeatUntil < d.date ? t('eduEndBeforeStart') : undefined;
  const startDayMissing = repeats && !d.weekdays.includes(parseISODate(d.date).getDay());

  const save = () => {
    setTouched(true);
    if (!d.title.trim() || !d.date || endError) return;
    markSaved();
    actions.save('activity', {
      id: d.id,
      childId,
      kind: d.kind,
      title: d.title.trim(),
      date: d.date,
      durationMin: duration && duration > 0 ? Math.round(duration) : null,
      location: d.location?.trim() || null,
      notes: d.notes?.trim() || null,
      achievement: d.achievement?.trim() || null,
      repeatWeekdays: repeats ? d.weekdays : undefined,
      repeatUntil: repeats ? d.repeatUntil || null : null,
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
    actions.remove('activity', d.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew ? t('actAdd') : t('actEdit')}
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
      <Select
        label={t('eduKind')}
        value={d.kind}
        onChange={(e) => setD({ ...d, kind: e.target.value as ActivityKind })}
        options={ACTIVITY_KINDS.map((k) => ({ value: k, label: t(ACTIVITY_KEY[k]) }))}
      />
      <Input
        label={t('eduTitle')}
        value={d.title}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={repeats ? t('actStarts') : t('eduDate')} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
        <Input label={t('actMinutes')} inputMode="numeric" value={d.duration} onChange={(e) => setD({ ...d, duration: e.target.value })} />
      </div>
      <div className="mb-4">
        <p className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('actRepeat')}</p>
        <div className="flex flex-wrap gap-2">
          {WEEK.map((day) => (
            <Chip
              key={day}
              selected={d.weekdays.includes(day)}
              onClick={() => setD({ ...d, weekdays: d.weekdays.includes(day) ? d.weekdays.filter((x) => x !== day) : [...d.weekdays, day] })}
            >
              {weekdayLabel(day)}
            </Chip>
          ))}
        </div>
        {startDayMissing && <p className="mt-2 text-footnote text-amber-800 dark:text-amber-300">{t('actStartNotRepeat')}</p>}
      </div>
      {repeats && (
        <DatePicker label={t('actUntil')} value={d.repeatUntil ?? ''} error={endError} onChange={(e) => setD({ ...d, repeatUntil: e.target.value })} />
      )}
      <Input label={t('actLocation')} value={d.location ?? ''} onChange={(e) => setD({ ...d, location: e.target.value })} />
      <Input label={t('actAchievement')} value={d.achievement ?? ''} onChange={(e) => setD({ ...d, achievement: e.target.value })} />
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
    </Modal>
  );
};
