import {
  BEYOND_MGDL,
  GLUCOSE_SLOTS,
  type GlucoseLog,
  type GlucoseSlot,
  type GlucoseUnit,
  glucoseLevel,
  glucoseLogSchema,
  normalRange,
  showGlucose,
  showReading,
  slotOf,
  toMgdl,
} from '@shared/glucose';
import { clockOf, dayOf, instantAt } from '@shared/medicine';
import type { Caregiver, TranslateFn } from '@shared/types';
import { AlertTriangle, Clock } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { dayTitle, fill, timeLabel } from '../medicine/format';
import { deleteWithUndo } from '../safety';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, Chip, Input, Modal, TextArea } from '../UI';
import { LEVEL_TEXT } from './level';

/** "2026-12-01T07:57" for a datetime-local input, in Phnom Penh time. */
const localInput = (d: Date) => `${dayOf(d)}T${clockOf(d)}`;
const fromLocal = (v: string) => {
  const [day, time] = v.split('T');
  return day && time ? instantAt(day, time.slice(0, 5)) : new Date(Number.NaN);
};
const KEEP_DAYS = 90;
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  userName: string;
  unit: GlucoseUnit;
  onUnit: (unit: GlucoseUnit) => void;
  /** A reading to change, or what to start a new one with (whose, and a log book cell's day and moment). */
  editing?: GlucoseLog | null;
  start?: { memberId?: string | null; day?: string; slot?: GlucoseSlot };
  /** Each member's user ID on the meter, to remind which one to pick before testing. */
  meterIds?: Record<string, number>;
  onClose: () => void;
}

/**
 * A blood sugar reading in a few taps: type the number from the meter (the keypad opens at once), the moment of the day is picked from
 * the clock and can be changed, and the colour says at once whether it is in range. Insulin, carbs and a comment are optional, like
 * the log book's second and third lines.
 */
export const GlucoseSheet: React.FC<Props> = ({ t, members, userName, unit, onUnit, editing, start, meterIds = {}, onClose }) => {
  const actions = useRecordActions();
  const now = new Date();
  const [who, setWho] = useState(
    editing?.memberId ?? (start?.memberId && members.some((m) => m.id === start.memberId) ? start.memberId : members[0]?.id) ?? '',
  );
  const [typed, setTyped] = useState(editing && !editing.beyond ? showGlucose(editing.mgdl, unit) : '');
  // The meter showed LO or HI instead of a number.
  const [beyond, setBeyond] = useState<'lo' | 'hi' | null>(editing?.beyond ?? null);
  // A log book cell of an earlier day starts at the usual time of that moment; otherwise now.
  const startAt = editing ? new Date(editing.at) : start?.day && start.day !== dayOf(now) ? instantAt(start.day, SLOT_TIME[start.slot ?? 'fasting']) : now;
  const [slot, setSlot] = useState<GlucoseSlot>(editing?.slot ?? start?.slot ?? slotOf(now));
  const [timeMode, setTimeMode] = useState<'now' | 'other'>(editing || startAt !== now ? 'other' : 'now');
  const [other, setOther] = useState(localInput(startAt));
  const [insulin, setInsulin] = useState(editing?.insulin != null ? String(editing.insulin) : '');
  const [carbs, setCarbs] = useState(editing?.carbs != null ? String(editing.carbs) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [more, setMore] = useState(!!(editing?.insulin != null || editing?.carbs != null || editing?.note));

  const mgdl = beyond ? BEYOND_MGDL[beyond] : toMgdl(typed, unit);
  const outOfMeter = !beyond && mgdl != null && (mgdl < 10 || mgdl > 700);
  const shown = mgdl == null ? '' : beyond ? showReading({ mgdl, beyond }, unit) : `${showGlucose(mgdl, unit)} ${t(`gluUnit_${unit}`)}`;
  const level = mgdl != null && !outOfMeter ? glucoseLevel(mgdl, slot) : null;
  const at = timeMode === 'now' ? now : fromLocal(other);
  const future = at.getTime() > Date.now() + 60_000;
  const tooOld = at.getTime() < Date.now() - KEEP_DAYS * 86_400_000;
  const badTime = timeMode === 'other' && (Number.isNaN(at.getTime()) || future || tooOld);
  const badExtra = [insulin, carbs].some((v) => v.trim() !== '' && !Number.isFinite(num(v)));
  const canSave = !!who && mgdl != null && !outOfMeter && !badTime && !badExtra;
  const person = members.find((m) => m.id === who);
  const [lo, hi] = normalRange(slot);

  const save = () => {
    if (!canSave || mgdl == null) return;
    const log: GlucoseLog = {
      id: editing?.id ?? newId(),
      memberId: who,
      at: at.toISOString(),
      day: dayOf(at),
      mgdl,
      slot,
      insulin: num(insulin),
      carbs: num(carbs),
      note: note.trim() || null,
      by: editing?.by ?? userName,
      beyond,
    };
    const parsed = glucoseLogSchema.safeParse(log);
    if (!parsed.success) return void toast(parsed.error.issues[0]?.message ?? t('serverError'), 'error');
    actions.save('glucoseLog', parsed.data);
    toast(fill(t('gluSaved'), { name: person?.name ?? '', value: shown }));
    onClose();
  };

  const remove = async () => {
    if (!editing) return;
    const gone = editing;
    const done = await deleteWithUndo(
      t,
      gone.beyond ? showReading(gone, unit) : `${showGlucose(gone.mgdl, unit)} ${t(`gluUnit_${unit}`)}`,
      () => actions.remove('glucoseLog', gone.id),
      () => actions.save('glucoseLog', gone),
    );
    if (done) onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={editing ? t('gluEdit') : t('gluAdd')}
      footer={
        <div className="flex gap-2">
          {editing && (
            <Button variant="danger" size="lg" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" size="lg" disabled={!canSave} onClick={save}>
            {mgdl != null && !outOfMeter ? fill(t('gluSaveValue'), { value: shown }) : t('save')}
          </Button>
        </div>
      }
    >
      {members.length > 1 && !editing && (
        <div className="mb-4 flex gap-2 overflow-x-auto -mx-1 px-1 pb-0.5">
          {members.map((m) => (
            <Chip key={m.id} selected={who === m.id} onClick={() => setWho(m.id)} leading={<Avatar name={m.name} src={m.photoUrl} size={28} />}>
              {m.name}
            </Chip>
          ))}
        </div>
      )}

      <div className="mb-2 text-center">
        <label htmlFor="glu-value" className="block text-footnote text-slate-500 dark:text-slate-400">
          {fill(t('gluReadingOf'), { name: person?.name ?? '' })}
        </label>
        {meterIds[who] != null && <p className="text-caption text-slate-500 dark:text-slate-400">{fill(t('gluMeterIdHint'), { n: meterIds[who] })}</p>}
        <div className="mt-1 flex items-baseline justify-center gap-2">
          <input
            id="glu-value"
            // biome-ignore lint/a11y/noAutofocus: the sheet is for typing this one number; the keypad should open at once
            autoFocus={!editing}
            inputMode={unit === 'mmol' ? 'decimal' : 'numeric'}
            enterKeyHint="done"
            placeholder={unit === 'mmol' ? '5.5' : '99'}
            value={beyond ? beyond.toUpperCase() : typed}
            onChange={(e) => {
              setBeyond(null);
              setTyped(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5));
            }}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            className={`w-40 bg-transparent text-center text-[64px] font-bold leading-none tabular-nums outline-none placeholder:text-slate-300 dark:placeholder:text-white/20 ${
              level ? LEVEL_TEXT[level] : 'text-slate-900 dark:text-white'
            }`}
          />
        </div>
        <fieldset className="mt-2 flex justify-center gap-1.5 border-0 p-0">
          <legend className="sr-only">{t('gluUnit')}</legend>
          {(['mgdl', 'mmol'] as const).map((u) => (
            <Chip
              key={u}
              selected={unit === u}
              onClick={() => {
                if (u === unit) return;
                // Keep the number typed so far: shown again in the other unit.
                if (mgdl != null && !beyond) setTyped(showGlucose(mgdl, u));
                onUnit(u);
              }}
            >
              {t(`gluUnit_${u}`)}
            </Chip>
          ))}
        </fieldset>
        <fieldset className="mt-2 flex items-center justify-center gap-1.5 border-0 p-0">
          <legend className="sr-only">{t('gluMeterShows')}</legend>
          <span className="text-caption text-slate-500 dark:text-slate-400" aria-hidden="true">
            {t('gluMeterShows')}
          </span>
          {(['lo', 'hi'] as const).map((b) => (
            <Chip
              key={b}
              selected={beyond === b}
              onClick={() => {
                setBeyond(beyond === b ? null : b);
                setTyped('');
              }}
            >
              {b.toUpperCase()}
            </Chip>
          ))}
        </fieldset>
        <p className="mt-2 min-h-[20px] text-footnote" aria-live="polite">
          {outOfMeter ? (
            <span className="text-red-600 dark:text-red-400">{t('gluOutOfMeter')}</span>
          ) : beyond ? (
            <span className={`font-semibold ${level ? LEVEL_TEXT[level] : ''}`}>{t(beyond === 'lo' ? 'gluBeyondLo' : 'gluBeyondHi')}</span>
          ) : level ? (
            <span className={`font-semibold ${LEVEL_TEXT[level]}`}>
              {t(`gluLevel_${level}`)}
              <span className="font-normal text-slate-500 dark:text-slate-400">
                {' · '}
                {fill(t('gluTarget'), { range: `${showGlucose(lo, unit)}–${showGlucose(hi, unit)}` })}
              </span>
            </span>
          ) : null}
        </p>
      </div>

      <p className="mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('gluWhen')}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {GLUCOSE_SLOTS.map((s) => (
          <Chip key={s} selected={slot === s} onClick={() => setSlot(s)}>
            {t(`gluSlot_${s}`)}
          </Chip>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <Chip selected={timeMode === 'now'} onClick={() => setTimeMode('now')}>
          {t('qgNow')}
        </Chip>
        <Chip selected={timeMode === 'other'} onClick={() => setTimeMode('other')}>
          <Clock size={14} className="mr-1 inline-block align-[-2px]" aria-hidden="true" />
          {timeMode === 'other' && !badTime ? `${dayTitle(t, dayOf(at), dayOf(now))} ${timeLabel(t, clockOf(at))}` : t('tempOtherTime')}
        </Chip>
      </div>
      {timeMode === 'other' && (
        <div className="-mt-1 mb-4">
          <label className="mb-1 block text-footnote text-slate-500 dark:text-slate-400" htmlFor="glu-at">
            {t('time')}
          </label>
          <input
            id="glu-at"
            type="datetime-local"
            value={other}
            min={localInput(new Date(Date.now() - KEEP_DAYS * 86_400_000))}
            max={localInput(new Date())}
            onChange={(e) => setOther(e.target.value)}
            className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-body text-slate-900 dark:border-white/10 dark:bg-white/[0.06] dark:text-white"
          />
          {badTime && <p className="mt-1 text-footnote text-red-600 dark:text-red-400">{t(tooOld ? 'gluTooOld' : 'tempFuture')}</p>}
        </div>
      )}

      {more ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label={t('gluInsulin')} inputMode="decimal" value={insulin} onChange={(e) => setInsulin(e.target.value)} placeholder="0" />
            <Input label={t('gluCarbs')} inputMode="numeric" value={carbs} onChange={(e) => setCarbs(e.target.value)} placeholder="0" />
          </div>
          <TextArea
            label={t('gluComments')}
            rows={2}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('gluCommentsHint')}
          />
        </div>
      ) : (
        <button type="button" onClick={() => setMore(true)} className="text-subhead font-medium text-primary">
          + {t('gluAddMore')}
        </button>
      )}

      {level === 'veryLow' || level === 'low' ? (
        <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-red-50 p-3 text-footnote text-red-800 dark:bg-red-500/10 dark:text-red-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('gluLowAdvice')}</span>
        </div>
      ) : mgdl != null && mgdl >= 300 && !outOfMeter ? (
        <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-red-50 p-3 text-footnote text-red-800 dark:bg-red-500/10 dark:text-red-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('gluHighAdvice')}</span>
        </div>
      ) : null}
    </Modal>
  );
};

/** The usual clock time of each moment, for a reading added to an earlier day of the log book. */
const SLOT_TIME: Record<GlucoseSlot, string> = {
  fasting: '06:30',
  afterBreakfast: '09:00',
  beforeLunch: '11:30',
  afterLunch: '13:30',
  beforeDinner: '18:00',
  afterDinner: '20:00',
  bedtime: '22:00',
  other: '12:00',
};
