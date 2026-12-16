import { clockOf, dayOf, instantAt } from '@shared/medicine';
import type { MedicalCard } from '@shared/records';
import type { Caregiver, TranslateFn } from '@shared/types';
import { bmiLevel, bmiOf, bpLevel, healthyWeight, pulseLevel, type VitalLog, vitalLogSchema, waistLevel, waistLimit } from '@shared/vitals';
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
import { BMI_TONE, BP_TONE, PULSE_TONE, TONE_TEXT, WAIST_TONE } from './tone';

/** "2026-12-01T07:57" for a datetime-local input, in Phnom Penh time. */
const localInput = (d: Date) => `${dayOf(d)}T${clockOf(d)}`;
const fromLocal = (v: string) => {
  const [day, time] = v.split('T');
  return day && time ? instantAt(day, time.slice(0, 5)) : new Date(Number.NaN);
};
const KEEP_DAYS = 365;
/** What was typed as a number (null when empty, NaN when it is not one). */
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n);
const decimal = (v: string) => v.replace(/[^\d.,]/g, '').slice(0, 5);
const inRange = (v: number | null, lo: number, hi: number) => v == null || (Number.isFinite(v) && v >= lo && v <= hi);

/** "128/82 mmHg · 72/min · 64.5 kg", for the toast and the delete question. */
export const vitalSummary = (t: TranslateFn, v: Pick<VitalLog, 'systolic' | 'diastolic' | 'pulse' | 'weightKg' | 'waistCm'>) =>
  [
    v.systolic != null && v.diastolic != null ? `${v.systolic}/${v.diastolic} mmHg` : '',
    v.pulse != null ? `${v.pulse}${t('vitPerMin')}` : '',
    v.weightKg != null ? `${v.weightKg} kg` : '',
    v.waistCm != null ? `${t('vitWaist')} ${v.waistCm} cm` : '',
  ]
    .filter(Boolean)
    .join(' · ');

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  cards: MedicalCard[];
  userName: string;
  editing?: VitalLog | null;
  start?: { memberId?: string | null };
  onClose: () => void;
}

/**
 * A reading in a few taps: the two blood pressure numbers side by side as the monitor shows them (the keypad opens at once), the
 * pulse, the weight; each coloured as soon as it is typed. Waist and a comment are one tap further.
 */
export const VitalSheet: React.FC<Props> = ({ t, members, cards, userName, editing, start, onClose }) => {
  const actions = useRecordActions();
  const now = new Date();
  const [who, setWho] = useState(
    editing?.memberId ?? (start?.memberId && members.some((m) => m.id === start.memberId) ? start.memberId : members[0]?.id) ?? '',
  );
  const [sys, setSys] = useState(editing?.systolic != null ? String(editing.systolic) : '');
  const [dia, setDia] = useState(editing?.diastolic != null ? String(editing.diastolic) : '');
  const [pulse, setPulse] = useState(editing?.pulse != null ? String(editing.pulse) : '');
  const [weight, setWeight] = useState(editing?.weightKg != null ? String(editing.weightKg) : '');
  const [waist, setWaist] = useState(editing?.waistCm != null ? String(editing.waistCm) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [more, setMore] = useState(!!(editing?.waistCm != null || editing?.note));
  const [timeMode, setTimeMode] = useState<'now' | 'other'>(editing ? 'other' : 'now');
  const [other, setOther] = useState(localInput(editing ? new Date(editing.at) : now));

  const card = cards.find((c) => c.memberId === who);
  const person = members.find((m) => m.id === who);
  const s = num(sys);
  const d = num(dia);
  const p = num(pulse);
  const w = num(weight);
  const wc = num(waist);
  const sysOk = inRange(s, 50, 300);
  const diaOk = inRange(d, 30, 200);
  const pulseOk = inRange(p, 25, 250);
  const weightOk = inRange(w, 20, 300);
  const waistOk = inRange(wc, 40, 250);
  const halfBp = (s == null) !== (d == null);
  const upsideDown = s != null && d != null && s <= d;
  const bp = s != null && d != null && sysOk && diaOk && !upsideDown ? bpLevel(s, d) : null;
  const pl = p != null && pulseOk ? pulseLevel(p) : null;
  const bmi = w != null && weightOk && card?.heightCm ? bmiOf(w, card.heightCm) : null;
  const wl = wc != null && waistOk ? waistLevel(wc, card?.sex) : null;

  const at = timeMode === 'now' ? now : fromLocal(other);
  const future = at.getTime() > Date.now() + 60_000;
  const tooOld = at.getTime() < Date.now() - KEEP_DAYS * 86_400_000;
  const badTime = timeMode === 'other' && (Number.isNaN(at.getTime()) || future || tooOld);
  const nothing = s == null && d == null && p == null && w == null && wc == null;
  const canSave = !!who && !nothing && sysOk && diaOk && pulseOk && weightOk && waistOk && !halfBp && !upsideDown && !badTime;
  const problem = halfBp ? t('vitNeedBoth') : upsideDown ? t('vitTopHigher') : !(sysOk && diaOk && pulseOk && weightOk && waistOk) ? t('vitOutOfRange') : null;

  const save = () => {
    if (!canSave) return;
    const log: VitalLog = {
      id: editing?.id ?? newId(),
      memberId: who,
      at: at.toISOString(),
      day: dayOf(at),
      systolic: s,
      diastolic: d,
      pulse: p,
      weightKg: w,
      waistCm: wc,
      note: note.trim() || null,
      by: editing?.by ?? userName,
    };
    const parsed = vitalLogSchema.safeParse(log);
    if (!parsed.success) return void toast(parsed.error.issues[0]?.message ?? t('serverError'), 'error');
    actions.save('vitalLog', parsed.data);
    toast(fill(t('vitSaved'), { name: person?.name ?? '', value: vitalSummary(t, parsed.data) }));
    onClose();
  };

  const remove = async () => {
    if (!editing) return;
    const gone = editing;
    const done = await deleteWithUndo(
      t,
      vitalSummary(t, gone),
      () => actions.remove('vitalLog', gone.id),
      () => actions.save('vitalLog', gone),
    );
    if (done) onClose();
  };

  const big =
    'w-full bg-transparent text-center text-[52px] font-bold leading-none tabular-nums outline-none placeholder:text-slate-300 dark:placeholder:text-white/20';
  const bpColour = bp ? TONE_TEXT[BP_TONE[bp]] : 'text-slate-900 dark:text-white';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={editing ? t('vitEdit') : t('vitAdd')}
      footer={
        <div className="flex gap-2">
          {editing && (
            <Button variant="danger" size="lg" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" size="lg" disabled={!canSave} onClick={save}>
            {t('save')}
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

      <fieldset className="mb-1 border-0 p-0 text-center">
        <legend className="mx-auto text-footnote text-slate-500 dark:text-slate-400">
          {t('vitBp')} · {fill(t('vitReadingOf'), { name: person?.name ?? '' })}
        </legend>
        <div className="mt-1 flex items-end justify-center gap-1">
          <label className="w-32">
            <input
              // biome-ignore lint/a11y/noAutofocus: the sheet opens to type the monitor's numbers; the keypad should open at once
              autoFocus={!editing}
              inputMode="numeric"
              placeholder="120"
              value={sys}
              onChange={(e) => {
                const v = digits(e.target.value, 3);
                setSys(v);
                // A top number has three digits from 100 up: once typed, on to the bottom number.
                if (v.length === 3) document.getElementById('vit-dia')?.focus();
              }}
              className={`${big} ${bpColour}`}
            />
            <span className="block text-caption text-slate-500 dark:text-slate-400">{t('vitSystolic')}</span>
          </label>
          <span className="pb-6 text-[40px] font-light text-slate-300 dark:text-white/20" aria-hidden="true">
            /
          </span>
          <label className="w-32">
            <input
              id="vit-dia"
              inputMode="numeric"
              placeholder="80"
              value={dia}
              onChange={(e) => setDia(digits(e.target.value, 3))}
              className={`${big} ${bpColour}`}
            />
            <span className="block text-caption text-slate-500 dark:text-slate-400">{t('vitDiastolic')}</span>
          </label>
        </div>
        <p className="mt-2 min-h-[20px] text-footnote" aria-live="polite">
          {problem && !nothing ? (
            <span className="text-red-600 dark:text-red-400">{problem}</span>
          ) : bp ? (
            <span className={`font-semibold ${TONE_TEXT[BP_TONE[bp]]}`}>
              {t(`vitBp_${bp}`)}
              <span className="font-normal text-slate-500 dark:text-slate-400"> · mmHg</span>
            </span>
          ) : null}
        </p>
      </fieldset>

      <div className="mt-2 grid grid-cols-2 gap-3">
        <div>
          <Input
            label={`${t('vitPulse')} (${t('vitPerMin')})`}
            inputMode="numeric"
            placeholder="72"
            value={pulse}
            onChange={(e) => setPulse(digits(e.target.value, 3))}
            className={pl ? TONE_TEXT[PULSE_TONE[pl]] : ''}
          />
          {pl && <p className={`-mt-3 mb-3 text-caption font-semibold ${TONE_TEXT[PULSE_TONE[pl]]}`}>{t(`vitPulse_${pl}`)}</p>}
        </div>
        <div>
          <Input label={`${t('vitWeight')} (kg)`} inputMode="decimal" placeholder="60" value={weight} onChange={(e) => setWeight(decimal(e.target.value))} />
          {bmi != null ? (
            <p className={`-mt-3 mb-3 text-caption font-semibold ${TONE_TEXT[BMI_TONE[bmiLevel(bmi)]]}`}>
              {t('vitBmi')} {bmi} · {t(`vitBmi_${bmiLevel(bmi)}`)}
            </p>
          ) : w != null && !card?.heightCm ? (
            <p className="-mt-3 mb-3 text-caption text-slate-500 dark:text-slate-400">{t('vitHeightHint')}</p>
          ) : null}
        </div>
      </div>
      {bmi != null && card?.heightCm && (
        <p className="-mt-1 mb-3 text-caption text-slate-500 dark:text-slate-400">
          {fill(t('vitHealthyWeight'), { h: card.heightCm, lo: healthyWeight(card.heightCm)[0], hi: healthyWeight(card.heightCm)[1] })}
        </p>
      )}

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
          <label className="mb-1 block text-footnote text-slate-500 dark:text-slate-400" htmlFor="vit-at">
            {t('time')}
          </label>
          <input
            id="vit-at"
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
        <div>
          <Input
            label={`${t('vitWaist')} (cm)`}
            inputMode="decimal"
            placeholder="80"
            value={waist}
            onChange={(e) => setWaist(decimal(e.target.value))}
            className={wl ? TONE_TEXT[WAIST_TONE[wl]] : ''}
          />
          {wl && (
            <p className={`-mt-3 mb-3 text-caption font-semibold ${TONE_TEXT[WAIST_TONE[wl]]}`}>{fill(t(`vitWaist_${wl}`), { n: waistLimit(card?.sex) })}</p>
          )}
          <TextArea
            label={t('vitComments')}
            rows={2}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('vitCommentsHint')}
          />
        </div>
      ) : (
        <button type="button" onClick={() => setMore(true)} className="text-subhead font-medium text-primary">
          + {t('vitAddMore')}
        </button>
      )}

      {bp === 'crisis' ? (
        <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-red-600 p-3 text-footnote font-medium text-white">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('vitCrisisAdvice')}</span>
        </div>
      ) : bp === 'low' ? (
        <div role="alert" className="mt-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-footnote text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('vitLowAdvice')}</span>
        </div>
      ) : (
        <p className="mt-4 text-caption text-slate-500 dark:text-slate-400">{t('vitHowTo')}</p>
      )}
    </Modal>
  );
};
