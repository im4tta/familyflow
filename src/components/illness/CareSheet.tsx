import { allergyHit } from '@shared/allergy';
import { bottlesFor } from '@shared/cabinet';
import {
  illnessTitleFrom,
  isCurrentIllness,
  knownMedicines,
  parseQuickEntry,
  planQuickGive,
  SYMPTOMS,
  type Symptom,
  type SymptomLog,
  sameMedicineLogs,
  symptomLogSchema,
} from '@shared/illness';
import { clockOf, type DoseLog, dayOf, giveBlocks, instantAt, type MedCourse, medCourseSchema, tidyAmount } from '@shared/medicine';
import { amountMg, doseRange, GUIDES, guideFor, guideIssues, latestWeight, monthsOld, parseStrength, seeDoctor, unitsText } from '@shared/medicineGuide';
import type { Caregiver, GrowthRecord, MedicalRecord, TranslateFn } from '@shared/types';
import { AlertTriangle, Mic, Package, Sparkles, Thermometer } from 'lucide-react';
import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { bottleStateText } from '../medicine/Cabinet';
import { dayLabel, fill, reasonText, timeLabel } from '../medicine/format';
import { toast } from '../Toast';
import { Button, Chip, Combobox, DatePicker, IconButton, Input, Modal, Select, uiLocale } from '../UI';
import { GuideBox, isSerious, issueText } from './GuideBox';

const HOUR = 3_600_000;
const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim() || name;

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};
const speechApi = (): SpeechCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

interface Props {
  t: TranslateFn;
  /** 'give' logs a dose (with an optional temperature); 'check' only a temperature and symptoms. */
  mode: 'give' | 'check';
  members: Caregiver[];
  userName: string;
  health: MedicalRecord[];
  growth: GrowthRecord[];
  courses: MedCourse[];
  logs: DoseLog[];
  /** Who it is for, to start with (the person chosen in Health, when it is one person). */
  memberId?: string | null;
  /** The illness it is for, when it was opened from one. */
  illnessId?: string | null;
  /** The medicine to start with ("Give" on one medicine). */
  medicine?: string | null;
  /** When it was given, to start with (a dose remembered later): now when left out. */
  at?: Date | null;
  onHealthChanged: () => void;
  onClose: () => void;
}

/**
 * Giving a medicine, or writing down a temperature, in as few taps as it can be. Everything that can be is filled in: the child
 * (the one chosen, or the only one), the medicine and amount given last time, the time (now), the illness that is going on. A line
 * typed or said ("paracetamol 5 mL 8pm, 38.6") fills the form. For paracetamol and ibuprofen the children's dose guide shows the
 * dose for the child's weight, and the dose is checked against it and against the spacing rules before it is written down; a dose
 * that really was given can always be written down after a warning.
 */
export const CareSheet: React.FC<Props> = ({
  t,
  mode,
  members,
  userName,
  health,
  growth,
  courses,
  logs,
  memberId,
  illnessId,
  medicine,
  at: startAt,
  onHealthChanged,
  onClose,
}) => {
  const actions = useRecordActions();
  const cabinet = useRecords(['medBottle']).data?.medBottle ?? [];
  const children = members.filter((m) => m.role === 'Child');
  const people = [...children, ...members.filter((m) => m.role !== 'Child')];
  const fixedIllness = illnessId ? health.find((r) => r.id === illnessId) : undefined;
  const [who, setWho] = useState(
    fixedIllness?.memberId ?? (memberId && people.some((p) => p.id === memberId) ? memberId : children.length === 1 ? children[0].id : (people[0]?.id ?? '')),
  );
  const known = useMemo(() => knownMedicines(courses, logs, who), [courses, logs, who]);
  const last = (name: string) => known.find((k) => k.name.toLowerCase() === name.trim().toLowerCase());

  const startName = medicine ?? (mode === 'give' ? (known.find((k) => k.mine)?.name ?? '') : '');
  const [name, setName] = useState(startName);
  const [amount, setAmount] = useState(startName ? (last(startName)?.amount ?? '') : '');
  const [strength, setStrength] = useState(startName ? (last(startName)?.strength ?? '') : '');
  const now = new Date();
  const [day, setDay] = useState(dayOf(startAt ?? now));
  const [time, setTime] = useState(clockOf(startAt ?? now));
  const [temp, setTemp] = useState('');
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [note, setNote] = useState('');
  const [showCheck, setShowCheck] = useState(mode === 'check');
  const [line, setLine] = useState('');
  const [listening, setListening] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const recognizer = useRef<InstanceType<SpeechCtor> | null>(null);

  const person = people.find((p) => p.id === who);
  const today = dayOf(now);
  const ageMonths = monthsOld(person?.dateOfBirth, today);
  const measured = latestWeight(growth, who, children);
  const [weightText, setWeightText] = useState('');
  const typedKg = Number(weightText.replace(',', '.'));
  const weight = weightText.trim() && typedKg > 0 && typedKg < 200 ? { kg: typedKg, date: today } : measured;

  // The illnesses going on for this person; the newest is chosen unless one was given. "new" starts one.
  const current = health.filter((r) => isCurrentIllness(r) && r.memberId === who).sort((a, b) => b.date.localeCompare(a.date));
  const [illnessChoice, setIllnessChoice] = useState<string | null>(illnessId ?? null);
  const chosenIllness =
    fixedIllness?.id ?? (illnessChoice && (illnessChoice === 'new' || current.some((r) => r.id === illnessChoice)) ? illnessChoice : (current[0]?.id ?? 'new'));
  const celsius = temp.trim() ? Number(temp.replace(',', '.')) : null;
  const tempOk = celsius == null || (Number.isFinite(celsius) && celsius >= 33 && celsius <= 44);
  const suggestedTitle = illnessTitleFrom(celsius, symptoms);
  const [newTitle, setNewTitle] = useState('');
  const title = newTitle.trim() || (suggestedTitle ? t(`sym_${suggestedTitle}`) : t('illUnwell'));

  // Some phones give the time with seconds ("07:30:00").
  const validTime = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/.test(time);
  const at = validTime ? instantAt(day, time) : null;
  const giving = mode === 'give';

  // Where the dose would go, so the spacing rules of that medicine can be checked before it is written down.
  const guide = giving ? guideFor(name) : null;
  const atMs = at?.getTime() ?? null;
  const target = useMemo(() => {
    if (!giving || !name.trim() || atMs == null || !who) return null;
    try {
      return planQuickGive(
        {
          memberId: who,
          illnessId: chosenIllness === 'new' ? '__new__' : chosenIllness,
          illnessTitle: title,
          name,
          amount,
          strength,
          at: new Date(atMs),
          by: userName,
        },
        courses,
        () => '__draft__',
        logs,
      );
    } catch {
      return null;
    }
  }, [giving, name, atMs, who, chosenIllness, title, amount, strength, courses, userName, logs]);
  const homeDose = !!target?.course.home;
  // A prescription is checked against its own doses; home medicine against every dose of the same medicine this child was given.
  const courseLogs = target
    ? homeDose
      ? sameMedicineLogs(target.course, target.drug, courses, logs)
      : logs.filter((l) => l.courseId === target.course.id)
    : [];
  const blocks = target ? giveBlocks(target.course, target.drug, courseLogs, at as Date).filter((b) => b.kind !== 'ended') : [];
  const bottle = parseStrength(strength);
  const last24 =
    target && at
      ? courseLogs.filter(
          (l) => l.drugId === target.drug.id && !l.skipped && Date.parse(l.givenAt) > at.getTime() - 24 * HOUR && Date.parse(l.givenAt) < at.getTime(),
        )
      : [];
  // Each dose in milligrams through the bottle it was given from (the drops and the syrup are not the same strength).
  const bottleOf = (logId: string) => {
    const original = logs.find((l) => l.id === logId);
    const drug = courses.find((c) => c.id === original?.courseId)?.drugs.find((d) => d.id === original?.drugId);
    return { dose: original?.dose || drug?.dose, strength: parseStrength(drug?.strength) ?? bottle };
  };
  const mgs = last24.map((l) => {
    const b = bottleOf(l.id);
    return amountMg(b.dose, b.strength);
  });
  const givenMg24 = mgs.every((m) => m != null) ? (mgs as number[]).reduce((a, b) => a + b, 0) : null;
  // The guide checks medicine given at home; a doctor's prescription is followed as it is written.
  const issues = guide && homeDose ? guideIssues(guide, { weight, ageMonths, today, amount, strength: bottle, givenMg: givenMg24 ?? 0 }) : [];
  const range = guide && weight ? doseRange(guide, weight.kg, bottle) : null;
  const lastTime = name.trim() ? last(name) : undefined;

  const pickMedicine = (next: string) => {
    setName(next);
    const k = last(next);
    if (k) {
      setAmount(k.amount);
      setStrength(k.strength ?? '');
    } else if (!guideFor(next)) {
      setStrength('');
    }
  };

  const applyLine = (text: string) => {
    const r = parseQuickEntry(text, { now: new Date(), known: known.map((k) => k.name) });
    let filled = 0;
    if (r.medicine && giving) {
      pickMedicine(r.medicine);
      filled++;
    }
    if (r.amount && giving) {
      setAmount(r.amount);
      filled++;
    }
    if (r.day && r.time) {
      setDay(r.day);
      setTime(r.time);
      filled++;
    }
    if (r.celsius != null) {
      setTemp(String(r.celsius));
      setShowCheck(true);
      filled++;
    }
    if (r.symptoms.length) {
      setSymptoms((s) => [...new Set([...s, ...r.symptoms])]);
      setShowCheck(true);
      filled++;
    }
    if (!filled) toast(t('qgNothingRead'), 'error');
    else setLine('');
  };

  const listen = () => {
    const Api = speechApi();
    if (!Api) return;
    if (listening) return recognizer.current?.stop();
    const r = new Api();
    r.lang = uiLocale()?.startsWith('km') ? 'km-KH' : 'en-US';
    r.interimResults = false;
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((x) => x[0]?.transcript ?? '')
        .join(' ');
      setLine(said);
      applyLine(said);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognizer.current = r;
    setListening(true);
    r.start();
  };

  const save = async () => {
    setTouched(true);
    if (!who || !at || !tempOk || (giving && !name.trim())) return;
    const hasCheck = celsius != null || symptoms.length > 0 || (!giving && !!note.trim());
    if (!giving && !hasCheck) return;

    const warnings = [
      ...(allergy ? [fill(t('allergyWarn'), { name: shortName(person?.name ?? ''), allergy, drug: name.trim() })] : []),
      ...(badBottle ? [fill(t('cabWarnGive'), { name: badBottle.bottle.name, why: bottleStateText(t, badBottle.bottle) })] : []),
      ...blocks.map((b) => reasonText(t, b, target!.drug, target!.course.drugs, at)),
      ...issues.filter(isSerious).map((i) => issueText(t, i, guide?.name ?? name)),
    ];
    if (
      warnings.length &&
      !(await ask({ title: t('qgCheckTitle'), message: warnings.join('\n\n'), confirm: t('medGiveAnyway'), cancel: t('cancel'), tone: 'destructive' }))
    )
      return;

    // Worked out and checked before anything is written. The plan is made with a stand-in for a new illness: a dose that goes on a
    // prescription does not need one, so an illness is only added when home medicine or a temperature is written down.
    const NEW = '__new__';
    const plan = giving
      ? planQuickGive(
          {
            memberId: who,
            illnessId: chosenIllness === 'new' ? NEW : chosenIllness,
            illnessTitle: title,
            name: name.trim(),
            amount: tidyAmount(amount),
            strength: strength.trim() || null,
            at,
            by: userName,
            note: hasCheck ? null : note,
          },
          courses,
          newId,
          logs,
        )
      : null;
    const check: SymptomLog | null = hasCheck
      ? {
          id: newId(),
          memberId: who,
          illnessId: chosenIllness === 'new' ? NEW : chosenIllness,
          at: at.toISOString(),
          day: dayOf(at),
          celsius,
          symptoms,
          note: note.trim() || null,
          by: userName,
        }
      : null;
    const problem = [plan?.changed ? medCourseSchema.safeParse(plan.course) : null, check ? symptomLogSchema.safeParse(check) : null].find(
      (r) => r && !r.success,
    );
    if (problem && !problem.success) return void toast(problem.error.issues[0]?.message ?? t('serverError'), 'error');

    const needsIllness = chosenIllness === 'new' && (!!check || !!plan?.course.home);
    let illness = chosenIllness;
    setSaving(true);
    if (needsIllness) {
      const record: MedicalRecord = { id: newId(), type: 'Illness', title: title.slice(0, 200), date: day, status: 'Active', memberId: who, medications: [] };
      try {
        await saveHealthRecord(record);
      } catch (e) {
        setSaving(false);
        return void toast(e instanceof Error ? e.message : t('networkError'), 'error');
      }
      onHealthChanged();
      illness = record.id;
    }
    const real = <T extends { illnessId?: string | null }>(r: T): T => (r.illnessId === NEW ? { ...r, illnessId: illness } : r);
    if (plan) {
      if (plan.changed) actions.save('medCourse', real(plan.course));
      actions.save('doseLog', plan.log);
    }
    if (check) actions.save('symptomLog', real(check));
    toast(
      giving
        ? fill(t('medGivenToast'), { drug: name.trim(), time: timeLabel(t, time) })
        : fill(t('qgCheckToast'), { name: shortName(person?.name ?? ''), time: timeLabel(t, time) }),
    );
    onClose();
  };

  const minutesAgo = (m: number) => {
    const d = new Date(Date.now() - m * 60_000);
    setDay(dayOf(d));
    setTime(clockOf(d));
  };
  const isNow = day === today && Math.abs(instantAt(day, validTime ? time : '00:00').getTime() - Date.now()) < 5 * 60_000;
  const suggestions = [...new Set([...known.map((k) => k.name), ...GUIDES.map((g) => g.name)])];
  const strengthChoices = guide ? guide.strengths : [];
  const recent = known.filter((k) => k.mine).slice(0, 5);
  const fever = celsius != null && tempOk ? seeDoctor(celsius, ageMonths) : false;
  // The bottle at home it would come from (the medicine cabinet): its strength, and whether it may still be used.
  const fromCabinet = giving && name.trim() ? bottlesFor(cabinet, name, { generic: target?.drug.generic ?? guide?.name, memberId: who, today })[0] : undefined;
  const badBottle = fromCabinet && (fromCabinet.status.state === 'expired' || fromCabinet.status.state === 'openTooLong') ? fromCabinet : undefined;
  // A medicine this person is allergic to (from the allergies on their profile).
  const allergy = giving && name.trim() ? allergyHit(person?.allergies, name, target?.drug.generic ?? guide?.name) : null;
  const hasSpeech = !!speechApi();

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={giving ? t('qgTitle') : t('qgCheckSheet')}
      footer={
        <Button className="w-full" size="lg" disabled={saving || !at} onClick={save}>
          {saving ? t('saving') : giving ? t('qgGive') : t('save')}
        </Button>
      }
    >
      {/* One line, typed or said, fills the form. */}
      <div className="mb-4 rounded-2xl bg-slate-50 p-3 dark:bg-white/[0.04]">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label={t('qgTypeLabel')}
              value={line}
              placeholder={giving ? t('qgTypeHint') : t('qgTypeHintCheck')}
              maxLength={200}
              className="mb-0"
              onChange={(e) => setLine(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && line.trim()) {
                  e.preventDefault();
                  applyLine(line);
                }
              }}
            />
          </div>
          {hasSpeech && (
            <IconButton
              label={listening ? t('qgListening') : t('qgSay')}
              icon={<Mic />}
              variant={listening ? 'filled' : 'tinted'}
              className="mb-4"
              onClick={listen}
            />
          )}
          <Button variant="secondary" icon={<Sparkles />} className="mb-4" disabled={!line.trim()} onClick={() => applyLine(line)}>
            {t('qgFill')}
          </Button>
        </div>
      </div>

      {people.length > 1 && !fixedIllness && (
        <div className="mb-4">
          <span className="mb-1.5 block text-footnote font-medium text-slate-600 dark:text-slate-300">{t('medFor')}</span>
          <div className="flex flex-wrap gap-2">
            {people.map((p) => (
              <Chip
                key={p.id}
                selected={who === p.id}
                onClick={() => {
                  setWho(p.id);
                  setIllnessChoice(null);
                  setWeightText('');
                }}
              >
                {shortName(p.name)}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {giving && (
        <>
          {recent.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {recent.map((k) => (
                <Chip key={k.name} selected={!!name.trim() && name.trim().toLowerCase() === k.name.toLowerCase()} onClick={() => pickMedicine(k.name)}>
                  {k.name}
                </Chip>
              ))}
            </div>
          )}
          <Combobox
            label={t('medName')}
            value={name}
            onChange={pickMedicine}
            suggestions={suggestions}
            placeholder={t('qgMedicineHint')}
            error={touched && !name.trim() ? t('fieldRequired') : undefined}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input label={t('medAmount')} value={amount} maxLength={160} placeholder={t('medAmountHint')} onChange={(e) => setAmount(e.target.value)} />
            <Input
              label={t('medStrength')}
              value={strength}
              maxLength={200}
              placeholder={guide ? guide.strengths[0] : ''}
              onChange={(e) => setStrength(e.target.value)}
            />
          </div>
          {(lastTime?.amount || (range?.unit && range.high != null) || strengthChoices.length > 0) && (
            <div className="-mt-2 mb-4 flex flex-wrap gap-2">
              {lastTime?.amount && lastTime.amount !== amount && (
                <Chip onClick={() => setAmount(lastTime.amount)}>{fill(t('qgLastTime'), { amount: lastTime.amount })}</Chip>
              )}
              {homeDose && range?.unit && range.low != null && range.high != null && (
                <>
                  <Chip onClick={() => setAmount(unitsText(range.low as number, range.unit as 'mL'))}>{unitsText(range.low, range.unit)}</Chip>
                  {range.high !== range.low && (
                    <Chip onClick={() => setAmount(unitsText(range.high as number, range.unit as 'mL'))}>{unitsText(range.high, range.unit)}</Chip>
                  )}
                </>
              )}
              {!bottle &&
                strengthChoices.map((s) => (
                  <Chip key={s} onClick={() => setStrength(s)}>
                    {s}
                  </Chip>
                ))}
            </div>
          )}
          {guide && homeDose && (
            <>
              <Input
                label={measured ? fill(t('qgWeightMeasured'), { kg: measured.kg, date: dayLabel(measured.date) }) : t('qgWeight')}
                inputMode="decimal"
                value={weightText}
                placeholder={measured ? String(measured.kg) : t('qgWeightHint')}
                onChange={(e) => setWeightText(e.target.value)}
              />
              <GuideBox t={t} guide={guide} weight={weight} strength={bottle} given24={last24.length} givenMg24={givenMg24} issues={issues} />
            </>
          )}
          {target && !homeDose && (
            <p className="-mt-2 mb-4 px-1 text-footnote text-slate-500 dark:text-slate-400">{fill(t('qgOnPrescription'), { dose: target.drug.dose })}</p>
          )}
        </>
      )}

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

      {giving && !showCheck ? (
        <Button variant="ghost" size="sm" icon={<Thermometer />} className="mb-4" onClick={() => setShowCheck(true)}>
          {t('qgAddTemp')}
        </Button>
      ) : (
        <>
          <Input
            label={t('qgTemp')}
            inputMode="decimal"
            value={temp}
            placeholder="38.5"
            icon={<Thermometer size={18} />}
            error={!tempOk ? t('qgTempRange') : undefined}
            onChange={(e) => setTemp(e.target.value)}
          />
          <div className="mb-4 flex flex-wrap gap-2">
            {SYMPTOMS.map((s) => (
              <Chip key={s} selected={symptoms.includes(s)} onClick={() => setSymptoms((all) => (all.includes(s) ? all.filter((x) => x !== s) : [...all, s]))}>
                {t(`sym_${s}`)}
              </Chip>
            ))}
          </div>
          {!giving && <Input label={t('notes')} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />}
          {!giving && touched && celsius == null && !symptoms.length && !note.trim() && (
            <p className="-mt-2 mb-3 text-caption text-red-600">{t('qgCheckEmpty')}</p>
          )}
        </>
      )}
      {badBottle && (
        <div
          role="alert"
          className="mb-4 flex gap-2 rounded-xl bg-red-50 p-3 text-footnote font-semibold text-red-800 dark:bg-red-500/10 dark:text-red-200"
          data-testid="bad-bottle"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{fill(t('cabWarnGive'), { name: badBottle.bottle.name, why: bottleStateText(t, badBottle.bottle) })}</span>
        </div>
      )}
      {fromCabinet && !badBottle && fromCabinet.bottle.strength && strength.trim() !== fromCabinet.bottle.strength && (
        <button
          type="button"
          onClick={() => setStrength(fromCabinet.bottle.strength ?? '')}
          className="mb-4 flex w-full items-center gap-2 rounded-xl bg-sky-50 p-3 text-left text-footnote text-sky-900 dark:bg-sky-500/10 dark:text-sky-200"
        >
          <Package size={16} className="shrink-0" aria-hidden="true" />
          {fill(t('cabUseBottle'), { name: fromCabinet.bottle.name, strength: fromCabinet.bottle.strength })}
        </button>
      )}
      {allergy && (
        <div role="alert" className="mb-4 flex gap-2 rounded-xl bg-red-600 p-3 text-footnote font-semibold text-white" data-testid="allergy">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{fill(t('allergyWarn'), { name: shortName(person?.name ?? ''), allergy, drug: name.trim() })}</span>
        </div>
      )}
      {fever && (
        <div role="alert" className="mb-4 flex gap-2 rounded-xl bg-red-50 p-3 text-footnote text-red-800 dark:bg-red-500/10 dark:text-red-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('feverSeeDoctor')}</span>
        </div>
      )}

      {!fixedIllness && (
        <>
          <Select
            label={t('illness')}
            value={chosenIllness}
            onChange={(e) => setIllnessChoice(e.target.value)}
            options={[...current.map((r) => ({ value: r.id, label: `${r.title} · ${dayLabel(r.date)}` })), { value: 'new', label: t('illNewOption') }]}
          />
          {chosenIllness === 'new' && (
            <Input label={t('illNewName')} value={newTitle} placeholder={title} maxLength={200} onChange={(e) => setNewTitle(e.target.value)} />
          )}
        </>
      )}

      {(blocks.length > 0 || issues.some(isSerious)) && (
        <div role="status" className="mb-2 flex gap-2 rounded-xl bg-amber-50 p-3 text-footnote text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {[
              ...blocks.map((b) => reasonText(t, b, target!.drug, target!.course.drugs, at ?? new Date())),
              ...issues.filter(isSerious).map((i) => issueText(t, i, guide?.name ?? name)),
            ].join(' ')}
          </span>
        </div>
      )}
      {giving && target && !homeDose
        ? null
        : giving && name.trim() && !guide && <p className="mb-2 px-1 text-footnote text-slate-500 dark:text-slate-400">{t('guideNone')}</p>}
    </Modal>
  );
};
