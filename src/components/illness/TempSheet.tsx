import { isCurrentIllness, SYMPTOMS, type Symptom, type SymptomLog, symptomLogSchema } from '@shared/illness';
import { clockOf, dayOf } from '@shared/medicine';
import { feverLevel, monthsOld, seeDoctor } from '@shared/medicineGuide';
import type { Caregiver, MedicalRecord, TranslateFn } from '@shared/types';
import { AlertTriangle, Clock, Minus, Plus } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { dayTitle, fill, timeLabel } from '../medicine/format';
import { toast } from '../Toast';
import { Button, Chip, Modal } from '../UI';

const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim() || name;
const QUICK = [36.5, 37, 37.5, 38, 38.5, 39, 39.5];
/** "2026-12-01T07:57" for a datetime-local input, in the phone's own time. */
const localInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const LEVEL: Record<ReturnType<typeof feverLevel>, string> = {
  normal: 'text-green-700 dark:text-green-400',
  raised: 'text-amber-600 dark:text-amber-400',
  fever: 'text-orange-600 dark:text-orange-400',
  high: 'text-red-600 dark:text-red-400',
  veryHigh: 'text-red-700 dark:text-red-300',
};

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  userName: string;
  health: MedicalRecord[];
  checks: SymptomLog[];
  /** Whose temperature, to start with (the only child when left out). */
  memberId?: string | null;
  onHealthChanged: () => void;
  onClose: () => void;
}

/**
 * A temperature in two taps: the big number starts at the last reading (or 37.0), − and + move it a tenth, the common values are
 * one tap away, and Save writes it now (or 15 or 30 minutes ago) on the illness going on. A fever with no illness going on starts
 * one; symptoms can be ticked on the same screen. A temperature that needs a doctor says so before it is saved.
 */
export const TempSheet: React.FC<Props> = ({ t, members, userName, health, checks, memberId, onHealthChanged, onClose }) => {
  const actions = useRecordActions();
  const children = members.filter((m) => m.role === 'Child');
  const people = children.length ? children : members;
  const [who, setWho] = useState(memberId && people.some((p) => p.id === memberId) ? memberId : (people[0]?.id ?? ''));
  const last = checks
    .filter((c) => c.memberId === who && c.celsius != null)
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1);
  const [value, setValue] = useState(last?.celsius ?? 37);
  // Now, 15 or 30 minutes ago, or any time in the last week (a reading that was not written down when it was taken).
  const [ago, setAgo] = useState<number | 'other'>(0);
  const [other, setOther] = useState(() => localInput(new Date(Date.now() - 60 * 60_000)));
  const otherAt = new Date(other);
  const otherFuture = ago === 'other' && otherAt.getTime() > Date.now() + 60_000;
  const otherOld = ago === 'other' && otherAt.getTime() < Date.now() - 7 * 86_400_000;
  const otherBad = ago === 'other' && (Number.isNaN(otherAt.getTime()) || otherFuture || otherOld);
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [saving, setSaving] = useState(false);
  const person = people.find((p) => p.id === who);
  const level = feverLevel(value);
  const doctor = seeDoctor(value, monthsOld(person?.dateOfBirth, dayOf(new Date())));
  const step = (d: number) => setValue((v) => Math.min(43, Math.max(34, Math.round((v + d) * 10) / 10)));

  const save = async () => {
    if (!who || otherBad) return;
    setSaving(true);
    const at = ago === 'other' ? otherAt : new Date(Date.now() - ago * 60_000);
    let illness = health.filter((r) => isCurrentIllness(r) && r.memberId === who).sort((a, b) => b.date.localeCompare(a.date))[0]?.id ?? null;
    if (!illness && (value >= 37.5 || symptoms.length)) {
      const record: MedicalRecord = {
        id: newId(),
        type: 'Illness',
        title: value >= 37.5 ? t('sym_fever') : t(`sym_${symptoms[0]}`),
        date: dayOf(at),
        status: 'Active',
        memberId: who,
        medications: [],
      };
      try {
        await saveHealthRecord(record);
      } catch (e) {
        setSaving(false);
        return void toast(e instanceof Error ? e.message : t('networkError'), 'error');
      }
      onHealthChanged();
      illness = record.id;
    }
    const log: SymptomLog = { id: newId(), memberId: who, illnessId: illness, at: at.toISOString(), day: dayOf(at), celsius: value, symptoms, by: userName };
    const parsed = symptomLogSchema.safeParse(log);
    if (!parsed.success) {
      setSaving(false);
      return void toast(parsed.error.issues[0]?.message ?? t('serverError'), 'error');
    }
    actions.save('symptomLog', parsed.data);
    toast(fill(t('qgCheckToast'), { name: shortName(person?.name ?? ''), time: timeLabel(t, clockOf(at)) }));
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={fill(t('tempTitle'), { name: shortName(person?.name ?? '') })}
      footer={
        <Button className="w-full" size="lg" disabled={saving || !who || otherBad} onClick={save}>
          {ago === 'other' && !otherBad
            ? fill(t('tempSaveAt'), { c: value.toFixed(1), time: `${dayTitle(t, dayOf(otherAt), dayOf(new Date()))} ${timeLabel(t, clockOf(otherAt))}` })
            : fill(t('tempSave'), { c: value.toFixed(1) })}
        </Button>
      }
    >
      {people.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {people.map((p) => (
            <Chip key={p.id} selected={who === p.id} onClick={() => setWho(p.id)}>
              {shortName(p.name)}
            </Chip>
          ))}
        </div>
      )}

      <div className="mb-4 flex items-center justify-center gap-4">
        <button
          type="button"
          aria-label={t('tempLower')}
          onClick={() => step(-0.1)}
          className="flex size-14 items-center justify-center rounded-full bg-slate-100 text-slate-800 transition active:scale-95 dark:bg-white/10 dark:text-white"
        >
          <Minus size={26} aria-hidden="true" />
        </button>
        <div className="min-w-[9rem] text-center">
          <p className={`text-[56px] font-bold leading-none tabular-nums ${LEVEL[level]}`} aria-live="polite">
            {value.toFixed(1)}
          </p>
          <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">°C · {t(`tempLevel_${level}`)}</p>
        </div>
        <button
          type="button"
          aria-label={t('tempHigher')}
          onClick={() => step(0.1)}
          className="flex size-14 items-center justify-center rounded-full bg-slate-100 text-slate-800 transition active:scale-95 dark:bg-white/10 dark:text-white"
        >
          <Plus size={26} aria-hidden="true" />
        </button>
      </div>
      <div className="mb-4 flex flex-wrap justify-center gap-2">
        {QUICK.map((c) => (
          <Chip key={c} selected={value === c} onClick={() => setValue(c)}>
            {c.toFixed(1)}
          </Chip>
        ))}
      </div>
      {last && (
        <p className="-mt-2 mb-4 text-center text-footnote text-slate-500 dark:text-slate-400">
          {fill(t('tempLast'), { c: (last.celsius as number).toFixed(1), time: timeLabel(t, clockOf(new Date(last.at))) })}
        </p>
      )}

      <div className="mb-4 flex flex-wrap justify-center gap-2">
        {[0, 15, 30].map((m) => (
          <Chip key={m} selected={ago === m} onClick={() => setAgo(m)}>
            {m === 0 ? t('qgNow') : fill(t('tempAgo'), { n: m })}
          </Chip>
        ))}
        <Chip selected={ago === 'other'} onClick={() => setAgo('other')}>
          <Clock size={14} className="mr-1 inline-block align-[-2px]" aria-hidden="true" />
          {t('tempOtherTime')}
        </Chip>
      </div>
      {ago === 'other' && (
        <div className="-mt-1 mb-4">
          <label className="mb-1 block text-center text-footnote text-slate-500 dark:text-slate-400" htmlFor="temp-when">
            {t('tempWhen')}
          </label>
          <input
            id="temp-when"
            type="datetime-local"
            value={other}
            min={localInput(new Date(Date.now() - 7 * 86_400_000))}
            max={localInput(new Date())}
            onChange={(e) => setOther(e.target.value)}
            className="mx-auto block w-full max-w-xs rounded-xl border border-slate-200 bg-white px-3 py-3 text-center text-body text-slate-900 dark:border-white/10 dark:bg-white/[0.06] dark:text-white"
          />
          {otherBad && <p className="mt-1 text-center text-footnote text-red-600 dark:text-red-400">{t(otherOld ? 'tempTooOld' : 'tempFuture')}</p>}
        </div>
      )}

      <div className="mb-2 flex flex-wrap gap-2">
        {SYMPTOMS.map((s) => (
          <Chip key={s} selected={symptoms.includes(s)} onClick={() => setSymptoms((all) => (all.includes(s) ? all.filter((x) => x !== s) : [...all, s]))}>
            {t(`sym_${s}`)}
          </Chip>
        ))}
      </div>

      {doctor && (
        <div role="alert" className="mt-3 flex gap-2 rounded-xl bg-red-50 p-3 text-footnote text-red-800 dark:bg-red-500/10 dark:text-red-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('feverSeeDoctor')}</span>
        </div>
      )}
    </Modal>
  );
};
