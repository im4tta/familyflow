import { type DoseLog, type Drug, dayOf, illnessFor, type MedCourse, medCourseSchema } from '@shared/medicine';
import { logsFromDraft, type PrescriptionDraft } from '@shared/medicineParse';
import type { Caregiver, MedicalRecord, TranslateFn } from '@shared/types';
import { AlertTriangle, Camera, Plus, Sparkles, X } from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { ApiError, parsePrescription, saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { processImageUpload } from '../../services/imageUpload';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Button, DatePicker, IconButton, Input, Modal, Select, TextArea } from '../UI';
import { DrugFields } from './DrugFields';
import { dayLabel, fill, timeLabel, warningText } from './format';

const MAX_PHOTOS = 3;

const blankDrug = (): Drug => ({
  id: newId(),
  name: '',
  generic: null,
  strength: null,
  dose: '',
  kind: 'scheduled',
  times: ['08:00'],
  everyHours: null,
  minGapHours: null,
  maxPerDay: null,
  days: 0,
  instructions: null,
  useWhen: null,
  withFood: null,
});

interface Form {
  memberId: string;
  /** The Health illness this is for: an illness record's id, "new" to add one, "" for none, or null while the person has not chosen. */
  illness: string | null;
  patientName: string;
  diagnosis: string;
  prescribedOn: string;
  startOn: string;
  drugs: Drug[];
  gaps: { a: string; b: string; hours: number | null }[];
  /** Doses already given, found in a pasted log (a new course only). */
  doses: PrescriptionDraft['doses'];
  warnings: PrescriptionDraft['warnings'];
}

const fromCourse = (c: MedCourse): Form => ({
  memberId: c.memberId,
  illness: c.illnessId ?? null,
  patientName: c.patientName ?? '',
  diagnosis: c.diagnosis ?? '',
  prescribedOn: c.prescribedOn,
  startOn: c.startOn,
  drugs: c.drugs,
  gaps: c.gaps,
  doses: [],
  warnings: [],
});

/** The form a read prescription fills in. The person it is for is the one it names (or the only child); the first day is the day it was written. */
const fromDraft = (draft: PrescriptionDraft, memberId: string | null, members: Caregiver[]): Form => {
  const today = dayOf(new Date());
  const children = members.filter((m) => m.role === 'Child');
  return {
    memberId: memberId ?? (children.length === 1 ? children[0].id : ''),
    illness: null,
    patientName: draft.patient.name,
    diagnosis: draft.diagnosis,
    prescribedOn: draft.prescribedOn || today,
    startOn: draft.prescribedOn || today,
    drugs: draft.drugs,
    gaps: draft.gaps,
    doses: draft.doses,
    warnings: draft.warnings,
  };
};

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  userName: string;
  /** The course to change; leave out to add one. */
  initial?: MedCourse;
  /** All the doses logged, so that removing a course can remove its doses. */
  logs: DoseLog[];
  /** The Health records, so the prescription can be linked to the illness it treats. */
  health: MedicalRecord[];
  /** Called after an illness was added to Health, so the Health records are read again. */
  onHealthChanged: () => void;
  onClose: () => void;
}

/**
 * Adding a prescription, or changing one. A new one starts from smart fill: paste the summary (or type it, or add a photo) and it is
 * read into the form below; or fill the form in by hand. Whatever is read is only a draft: every number is shown to check, and
 * what the prescription does not say (a missing dose, the gap between two medicines) is flagged, never guessed.
 */
export const PrescriptionSheet: React.FC<Props> = ({ t, members, userName, initial, logs, health, onHealthChanged, onClose }) => {
  const actions = useRecordActions();
  const [form, setForm] = useState<Form | null>(initial ? fromCourse(initial) : null);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<{ id: number; url: string }[]>([]);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const photoId = useRef(1);

  const attach = async (files: FileList | null) => {
    const picked = [...(files ?? [])];
    if (picker.current) picker.current.value = '';
    for (const file of picked.slice(0, MAX_PHOTOS - photos.length)) {
      try {
        // A printed prescription stays readable at this size.
        const url = await processImageUpload(file, { maxDimension: 1600, quality: 0.75 });
        setPhotos((all) => (all.length < MAX_PHOTOS ? [...all, { id: photoId.current++, url }] : all));
      } catch (e) {
        setProblem(e instanceof Error ? e.message : t('medErrRead'));
      }
    }
  };

  const read = async () => {
    setReading(true);
    setProblem(null);
    try {
      const r = await parsePrescription({
        text: text.trim() || undefined,
        images: photos.map(({ url }) => ({ mediaType: 'image/jpeg' as const, data: url.slice(url.indexOf(',') + 1) })),
      });
      setForm(fromDraft(r.draft, r.memberId, members));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setProblem(
        code === 'no_ai'
          ? t('medErrNoAi')
          : code === 'nothing_found'
            ? t('medErrNothing')
            : e instanceof ApiError && e.status === 429
              ? e.message
              : t('medErrRead'),
      );
    } finally {
      setReading(false);
    }
  };

  const people = [...members].sort((a, b) => Number(b.role === 'Child') - Number(a.role === 'Child'));
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  if (!form) {
    return (
      <Modal
        isOpen
        onClose={onClose}
        title={t('medPrescTitle')}
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                setForm({
                  ...fromDraft(
                    { patient: { name: '', age: '', gender: '' }, diagnosis: '', prescribedOn: '', drugs: [blankDrug()], gaps: [], doses: [], warnings: [] },
                    null,
                    members,
                  ),
                })
              }
            >
              {t('medByHand')}
            </Button>
            <Button className="flex-1" icon={<Sparkles />} disabled={reading || (!text.trim() && !photos.length)} onClick={read}>
              {reading ? t('medReading') : t('medReadIt')}
            </Button>
          </div>
        }
      >
        <TextArea label={t('medPasteLabel')} rows={9} value={text} maxLength={20000} onChange={(e) => setText(e.target.value)} />
        <p className="-mt-2 mb-3 text-footnote text-slate-500 dark:text-slate-400">{t('medPasteHint')}</p>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {photos.map((p) => (
            <span key={p.id} className="relative">
              <img src={p.url} alt="" className="size-16 rounded-xl object-cover" />
              <IconButton
                label={t('medRemovePhoto')}
                icon={<X />}
                variant="tinted"
                size="sm"
                className="absolute -right-2 -top-2"
                onClick={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}
              />
            </span>
          ))}
          {photos.length < MAX_PHOTOS && (
            <Button size="sm" variant="secondary" icon={<Camera />} onClick={() => picker.current?.click()}>
              {t('medAddPhoto')}
            </Button>
          )}
          <input ref={picker} type="file" accept="image/*" multiple className="hidden" onChange={(e) => attach(e.target.files)} />
        </div>
        {problem && (
          <p role="alert" className="text-footnote text-red-600 dark:text-red-400">
            {problem}
          </p>
        )}
      </Modal>
    );
  }

  const drugName = (id: string) => form.drugs.find((d) => d.id === id)?.name || '—';
  const drugOk = (d: Drug) =>
    !!d.name.trim() &&
    !!d.dose.trim() &&
    d.days >= 1 &&
    (d.kind === 'asNeeded' || (d.times.length > 0 && d.times.every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x))));
  const gapsOk = form.gaps.every((g) => g.a !== g.b && !!g.hours && g.hours > 0);

  // The illnesses on file for this person; the one written about the same time is chosen unless the person picks another. A new
  // prescription with no such illness offers to add it to Health (the diagnosis is its name).
  const illnesses = health.filter((r) => r.type === 'Illness' && r.memberId === form.memberId).sort((a, b) => b.date.localeCompare(a.date));
  const suggested = illnessFor(health, { memberId: form.memberId, prescribedOn: form.prescribedOn });
  const wanted = form.illness ?? suggested?.id ?? (!initial && form.diagnosis.trim() ? 'new' : '');
  const illnessChoice = wanted === 'new' ? (form.diagnosis.trim() ? 'new' : '') : illnesses.some((r) => r.id === wanted) ? wanted : '';

  const save = async () => {
    setTouched(true);
    if (!form.memberId || !form.drugs.length || !form.drugs.every(drugOk) || !gapsOk || !form.prescribedOn || !form.startOn) return;
    const drugs = form.drugs.map((d) => ({
      ...d,
      name: d.name.trim(),
      dose: d.dose.trim(),
      times: d.kind === 'scheduled' ? [...new Set(d.times)].sort() : [],
      generic: d.generic?.trim() || null,
      strength: d.strength?.trim() || null,
      instructions: d.instructions?.trim() || null,
      useWhen: d.kind === 'asNeeded' ? d.useWhen?.trim() || null : null,
      everyHours: d.kind === 'scheduled' ? d.everyHours : null,
    }));
    const course: MedCourse = {
      id: initial?.id ?? newId(),
      memberId: form.memberId,
      patientName: form.patientName.trim() || null,
      diagnosis: form.diagnosis.trim() || null,
      prescribedOn: form.prescribedOn,
      startOn: form.startOn,
      prescriber: initial?.prescriber ?? null,
      notes: initial?.notes ?? null,
      drugs,
      gaps: form.gaps.map((g) => ({ a: g.a, b: g.b, hours: g.hours ?? 0 })),
      stopped: initial?.stopped ?? null,
      illnessId: illnessChoice && illnessChoice !== 'new' ? illnessChoice : null,
    };
    if (illnessChoice === 'new') {
      // The illness is written first: the course points at its record.
      const illness: MedicalRecord = {
        id: newId(),
        type: 'Illness',
        title: form.diagnosis.trim(),
        date: form.prescribedOn,
        status: 'Active',
        memberId: form.memberId,
        medications: [],
      };
      setSaving(true);
      try {
        await saveHealthRecord(illness);
      } catch (e) {
        setSaving(false);
        return void toast(e instanceof Error ? e.message : t('networkError'), 'error');
      }
      onHealthChanged();
      course.illnessId = illness.id;
    }
    const parsed = medCourseSchema.safeParse(course);
    if (!parsed.success) {
      setSaving(false);
      return void toast(parsed.error.issues[0]?.message ?? t('serverError'), 'error');
    }
    actions.save('medCourse', parsed.data);
    // Doses found in a pasted log are written down in order, each matched to the planned time it answers.
    for (const log of logsFromDraft(parsed.data, form.doses, userName, newId)) actions.save('doseLog', log);
    onClose();
  };

  const stop = async () => {
    if (!initial) return;
    if (initial.stopped) {
      actions.save('medCourse', { ...initial, stopped: null });
      onClose();
      return;
    }
    if (!(await ask({ title: t('medStopTitle'), message: t('medStopMsg'), confirm: t('medStop'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.save('medCourse', { ...initial, stopped: true });
    onClose();
  };
  const remove = async () => {
    if (!initial) return;
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', initial.diagnosis || form.patientName || t('medicine')),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    for (const l of logs.filter((x) => x.courseId === initial.id)) actions.remove('doseLog', l.id);
    actions.remove('medCourse', initial.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      size="lg"
      onClose={onClose}
      title={initial ? t('medPrescEdit') : t('medReviewTitle')}
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" disabled={saving} onClick={save}>
            {t('medSave')}
          </Button>
        </div>
      }
    >
      {form.warnings.length > 0 && (
        <ul className="mb-4 space-y-1.5 rounded-xl bg-amber-50 p-3 text-footnote text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          {form.warnings.map((w) => (
            <li key={`${w.code}-${w.drug}-${w.text}-${w.other}`} className="flex gap-2">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{warningText(t, w)}</span>
            </li>
          ))}
        </ul>
      )}

      <Select
        label={t('medFor')}
        value={form.memberId}
        onChange={(e) => set({ memberId: e.target.value, illness: null })}
        options={[{ value: '', label: t('medPickPerson') }, ...people.map((m) => ({ value: m.id, label: m.name }))]}
      />
      {touched && !form.memberId && <p className="-mt-3 mb-3 text-caption text-red-600">{t('fieldRequired')}</p>}
      <Input label={t('medDiagnosis')} value={form.diagnosis} maxLength={200} onChange={(e) => set({ diagnosis: e.target.value })} />
      <Select
        label={t('illness')}
        value={illnessChoice}
        onChange={(e) => set({ illness: e.target.value })}
        options={[
          { value: '', label: t('medIllnessNone') },
          ...illnesses.map((r) => ({ value: r.id, label: `${r.title} · ${dayLabel(r.date)}` })),
          ...(form.diagnosis.trim() ? [{ value: 'new', label: fill(t('medIllnessNew'), { name: form.diagnosis.trim() }) }] : []),
        ]}
      />
      <p className="-mt-3 mb-3 text-footnote text-slate-500 dark:text-slate-400">{t('medIllnessHint')}</p>
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('medPrescribed')} value={form.prescribedOn} onChange={(e) => set({ prescribedOn: e.target.value })} />
        <DatePicker label={t('medStartOn')} value={form.startOn} onChange={(e) => set({ startOn: e.target.value })} />
      </div>

      <h3 className="mb-2 text-subhead font-semibold">{t('medDrugs')}</h3>
      <div className="space-y-3 mb-3">
        {form.drugs.map((d, i) => (
          <DrugFields
            key={d.id}
            t={t}
            drug={d}
            touched={touched}
            onChange={(next) => set({ drugs: form.drugs.map((x) => (x.id === d.id ? next : x)) })}
            onRemove={
              form.drugs.length > 1
                ? () => set({ drugs: form.drugs.filter((_, j) => j !== i), gaps: form.gaps.filter((g) => g.a !== d.id && g.b !== d.id) })
                : undefined
            }
          />
        ))}
      </div>
      <Button variant="secondary" size="sm" icon={<Plus />} onClick={() => set({ drugs: [...form.drugs, blankDrug()] })}>
        {t('medDrugAdd')}
      </Button>

      {form.drugs.length > 1 && (
        <div className="mt-5">
          <h3 className="text-subhead font-semibold">{t('medSpacing')}</h3>
          <p className="mb-2 text-footnote text-slate-500 dark:text-slate-400">{t('medSpacingHint')}</p>
          <div className="space-y-2">
            {form.gaps.map((g, i) => (
              // A gap is edited in place: its position is its identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <div key={i} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    aria-label={t('medName')}
                    value={g.a}
                    onChange={(e) => set({ gaps: form.gaps.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })}
                    options={form.drugs.map((d) => ({ value: d.id, label: d.name || '—' }))}
                  />
                  <Select
                    aria-label={t('medName')}
                    value={g.b}
                    onChange={(e) => set({ gaps: form.gaps.map((x, j) => (j === i ? { ...x, b: e.target.value } : x)) })}
                    options={form.drugs.map((d) => ({ value: d.id, label: d.name || '—' }))}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label={`${fill(t('medSpacingRow'), { a: drugName(g.a), b: drugName(g.b) })} (${t('medHoursUnit')})`}
                      inputMode="decimal"
                      value={g.hours == null ? '' : String(g.hours)}
                      error={touched && (!g.hours || g.a === g.b) ? t('fieldRequired') : undefined}
                      onChange={(e) => {
                        const n = Number(e.target.value.replace(',', '.'));
                        set({ gaps: form.gaps.map((x, j) => (j === i ? { ...x, hours: e.target.value.trim() === '' || !Number.isFinite(n) ? null : n } : x)) });
                      }}
                    />
                  </div>
                  <IconButton
                    label={t('medDrugRemove')}
                    icon={<X />}
                    variant="plain"
                    className="mb-4"
                    onClick={() => set({ gaps: form.gaps.filter((_, j) => j !== i) })}
                  />
                </div>
              </div>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            icon={<Plus />}
            onClick={() => set({ gaps: [...form.gaps, { a: form.drugs[0].id, b: form.drugs[1].id, hours: null }] })}
          >
            {t('medSpacingAdd')}
          </Button>
        </div>
      )}

      {form.doses.length > 0 && (
        <div className="mt-5">
          <h3 className="text-subhead font-semibold">
            {t('medEarlierDoses')} ({form.doses.length})
          </h3>
          <p className="mb-2 text-footnote text-slate-500 dark:text-slate-400">{t('medEarlierHint')}</p>
          <ul className="divide-y divide-slate-100 dark:divide-white/10">
            {form.doses.map((d, i) => (
              // A pasted dose has no id of its own: its place in the list is its identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={i} className="flex items-center justify-between py-2 text-footnote">
                <span>
                  {dayLabel(dayOf(new Date(d.givenAt)))}, {timeLabel(t, new Date(new Date(d.givenAt).getTime() + 7 * 3600_000).toISOString().slice(11, 16))} ·{' '}
                  {drugName(d.drugId)}
                  {d.dose ? ` (${d.dose})` : ''}
                </span>
                <IconButton
                  label={t('medDrugRemove')}
                  icon={<X />}
                  variant="plain"
                  size="sm"
                  onClick={() => set({ doses: form.doses.filter((_, j) => j !== i) })}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {initial && (
        <div className="mt-6 flex gap-2">
          <Button variant="secondary" onClick={stop}>
            {initial.stopped ? t('medResume') : t('medStop')}
          </Button>
          <Button variant="danger" onClick={remove}>
            {t('delete')}
          </Button>
        </div>
      )}
    </Modal>
  );
};
