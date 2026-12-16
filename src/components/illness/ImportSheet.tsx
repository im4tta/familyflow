import { isCurrentIllness, knownMedicines, type SymptomLog, symptomLogSchema } from '@shared/illness';
import { type IllnessImport, parseIllnessImport, planImport } from '@shared/illnessImport';
import { clockOf, type DoseLog, doseLogSchema, type MedCourse, medCourseSchema } from '@shared/medicine';
import { guideFor, latestWeight, parseStrength } from '@shared/medicineGuide';
import type { Caregiver, GrowthRecord, MedicalRecord, TranslateFn } from '@shared/types';
import { AlertTriangle, ClipboardPaste, Pill, Thermometer } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { dayLabel, fill, timeLabel } from '../medicine/format';
import { toast } from '../Toast';
import { Badge, Button, Chip, Input, Modal, Select, TextArea } from '../UI';

const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim() || name;

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  userName: string;
  health: MedicalRecord[];
  growth: GrowthRecord[];
  courses: MedCourse[];
  logs: DoseLog[];
  checks: SymptomLog[];
  memberId?: string | null;
  onHealthChanged: () => void;
  onClose: () => void;
}

/**
 * Pasting an illness log kept elsewhere (JSON, as an assistant writes it). It is read and shown entry by entry, with what is new and
 * what is already saved, for the person and illness chosen; nothing is saved until Save. The bottle's strength is asked for each
 * medicine so the dose guide can check the amounts; the spacing is worked out by the app, never taken from the paste.
 */
export const ImportSheet: React.FC<Props> = ({ t, members, userName, health, growth, courses, logs, checks, memberId, onHealthChanged, onClose }) => {
  const actions = useRecordActions();
  const children = members.filter((m) => m.role === 'Child');
  const people = [...children, ...members.filter((m) => m.role !== 'Child')];
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<IllnessImport | null>(null);
  const [problem, setProblem] = useState(false);
  const [who, setWho] = useState(memberId && people.some((p) => p.id === memberId) ? memberId : children.length === 1 ? children[0].id : (people[0]?.id ?? ''));
  const [illnessChoice, setIllnessChoice] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [strengths, setStrengths] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const current = health.filter((r) => isCurrentIllness(r) && r.memberId === who).sort((a, b) => b.date.localeCompare(a.date));
  const chosen = illnessChoice && (illnessChoice === 'new' || current.some((r) => r.id === illnessChoice)) ? illnessChoice : (current[0]?.id ?? 'new');
  const illness = current.find((r) => r.id === chosen);
  const title = newTitle.trim() || (draft?.entries.some((e) => e.symptoms.includes('fever')) ? t('sym_fever') : t('illUnwell'));
  const medicines = [...new Set((draft?.entries ?? []).flatMap((e) => (e.medicine ? [e.medicine] : [])))];
  const known = useMemo(() => knownMedicines(courses, logs, who), [courses, logs, who]);
  const strengthOf = (name: string) => strengths[name] ?? known.find((k) => k.name.toLowerCase() === name.toLowerCase())?.strength ?? '';

  const bottles = JSON.stringify(Object.fromEntries(medicines.map((m) => [m, strengthOf(m)])));
  const illnessTitle = illness?.title ?? title;
  // A log the app cannot take as it is (more than 12 medicines for one illness) is said so, never a broken screen.
  const planned = useMemo(() => {
    if (!draft || !who) return { plan: null, error: null };
    try {
      return {
        plan: planImport(draft, {
          memberId: who,
          illnessId: chosen === 'new' ? '__new__' : chosen,
          illnessTitle,
          by: userName,
          courses,
          logs,
          checks,
          strengths: JSON.parse(bottles) as Record<string, string>,
          makeId: newId,
        }),
        error: null,
      };
    } catch (e) {
      return { plan: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [draft, who, chosen, illnessTitle, userName, courses, logs, checks, bottles]);
  const plan = planned.plan;

  const weight = who ? latestWeight(growth, who, children) : null;
  const adding = plan ? plan.checks.length + plan.doses.length : 0;
  const read = () => {
    const d = parseIllnessImport(text);
    setProblem(!d?.entries.length);
    if (d?.entries.length) setDraft(d);
  };

  const save = async () => {
    if (!plan || !draft || !who || !adding) return;
    // Everything is checked before anything is written: a dose is never saved without the medicine list it belongs to.
    const fix = <T extends { illnessId?: string | null }>(r: T, id: string): T => (r.illnessId === '__new__' ? { ...r, illnessId: id } : r);
    const problems = [
      ...plan.courses.map((c) => medCourseSchema.safeParse(fix(c, 'check'))),
      ...plan.doses.map((d) => doseLogSchema.safeParse(d)),
      ...plan.checks.map((c) => symptomLogSchema.safeParse(fix(c, 'check'))),
    ].filter((r) => !r.success);
    if (problems.length) return void toast(fill(t('impInvalid'), { why: problems[0].error?.issues[0]?.message ?? '' }), 'error');

    setSaving(true);
    let illnessId = chosen;
    const caution = draft.precautions.join(' ');
    try {
      if (chosen === 'new') {
        const record: MedicalRecord = {
          id: newId(),
          type: 'Illness',
          title: title.slice(0, 200),
          date: draft.entries[0].day,
          status: 'Active',
          memberId: who,
          medications: [],
          ...(caution ? { notes: caution } : {}),
        };
        await saveHealthRecord(record);
        illnessId = record.id;
        onHealthChanged();
      } else if (illness && caution && !(illness.notes ?? '').includes(caution)) {
        await saveHealthRecord({ ...illness, notes: [illness.notes, caution].filter(Boolean).join('\n') });
        onHealthChanged();
      }
    } catch (e) {
      setSaving(false);
      return void toast(e instanceof Error ? e.message : t('networkError'), 'error');
    }
    // The plan was made with a stand-in id for a new illness; the records point at the real one.
    for (const course of plan.courses) actions.save('medCourse', fix(course, illnessId));
    for (const dose of plan.doses) actions.save('doseLog', dose);
    for (const check of plan.checks) actions.save('symptomLog', fix(check, illnessId));
    toast(fill(t('impSaved'), { n: adding }));
    onClose();
  };

  if (!draft)
    return (
      <Modal
        isOpen
        onClose={onClose}
        title={t('impTitle')}
        footer={
          <Button className="w-full" size="lg" icon={<ClipboardPaste />} disabled={!text.trim()} onClick={read}>
            {t('impRead')}
          </Button>
        }
      >
        <TextArea label={t('impPasteLabel')} rows={12} value={text} maxLength={100_000} onChange={(e) => setText(e.target.value)} />
        <p className="-mt-2 mb-3 text-footnote text-slate-500 dark:text-slate-400">{t('impPasteHint')}</p>
        {problem && (
          <p role="alert" className="text-footnote text-red-600 dark:text-red-400">
            {t('impNothing')}
          </p>
        )}
      </Modal>
    );

  return (
    <Modal
      isOpen
      size="lg"
      onClose={onClose}
      title={t('impCheckTitle')}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setDraft(null)}>
            {t('impBack')}
          </Button>
          <Button className="flex-1" disabled={saving || !adding} onClick={save}>
            {saving ? t('saving') : adding ? fill(t('impSave'), { n: adding }) : t('impNothingNew')}
          </Button>
        </div>
      }
    >
      {people.length > 1 && (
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
                }}
              >
                {shortName(p.name)}
              </Chip>
            ))}
          </div>
        </div>
      )}

      <Select
        label={t('illness')}
        value={chosen}
        onChange={(e) => setIllnessChoice(e.target.value)}
        options={[...current.map((r) => ({ value: r.id, label: `${r.title} · ${dayLabel(r.date)}` })), { value: 'new', label: t('illNewOption') }]}
      />
      {chosen === 'new' && (
        <Input
          label={fill(t('impNewIllness'), { date: dayLabel(draft.entries[0].day) })}
          value={newTitle}
          placeholder={title}
          maxLength={200}
          onChange={(e) => setNewTitle(e.target.value)}
        />
      )}

      {medicines.map((m) => {
        const guide = guideFor(m, draft.entries.find((e) => e.medicine === m)?.generic);
        const value = strengthOf(m);
        return (
          <div key={m}>
            <Input
              label={fill(t('impStrength'), { name: m })}
              value={value}
              placeholder={guide?.strengths[0] ?? ''}
              maxLength={200}
              onChange={(e) => setStrengths((s) => ({ ...s, [m]: e.target.value }))}
            />
            {guide && !parseStrength(value) && (
              <div className="-mt-2 mb-4 flex flex-wrap gap-2">
                {guide.strengths.map((s) => (
                  <Chip key={s} onClick={() => setStrengths((all) => ({ ...all, [m]: s }))}>
                    {s}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <ul className="mb-4 space-y-1 rounded-xl bg-slate-50 p-3 text-footnote text-slate-600 dark:bg-white/[0.04] dark:text-slate-300">
        {draft.weightKg != null && (
          <li>
            {weight && Math.abs(weight.kg - draft.weightKg) < 0.05
              ? fill(t('impWeightSame'), { kg: weight.kg })
              : weight
                ? fill(t('impWeightDiffers'), { pasted: draft.weightKg, kg: weight.kg, date: dayLabel(weight.date) })
                : fill(t('impWeightMissing'), { pasted: draft.weightKg })}
          </li>
        )}
        {draft.precautions.map((p) => (
          <li key={p} className="flex gap-1.5 text-amber-800 dark:text-amber-300">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{fill(t('impCaution'), { text: p })}</span>
          </li>
        ))}
        <li>{t('impSpacingNote')}</li>
        {draft.unreadable > 0 && <li>{fill(t('impUnreadable'), { n: draft.unreadable })}</li>}
      </ul>

      {planned.error && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-footnote text-red-800 dark:bg-red-500/10 dark:text-red-300">
          {fill(t('impCannot'), { why: planned.error })}
        </p>
      )}
      <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]" data-testid="import-rows">
        {plan?.rows.map((row) => {
          const e = row.entry;
          const saved = (row.check ?? 'saved') === 'saved' && (row.dose ?? 'saved') === 'saved';
          return (
            <li key={`${e.day}-${e.time}-${e.medicine ?? ''}-${e.celsius ?? ''}`} className={`py-2.5 text-footnote ${saved ? 'opacity-60' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {dayLabel(e.day)}, {e.timeKnown ? timeLabel(t, clockOf(row.at)) : t('impNoTime')}
                </span>
                {saved ? <Badge color="gray">{t('impAlready')}</Badge> : <Badge color="green">{t('impNew')}</Badge>}
              </div>
              {(e.celsius != null || e.symptoms.length > 0) && (
                <p className="mt-0.5 flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                  <Thermometer size={13} className="shrink-0 text-orange-500" aria-hidden="true" />
                  {[e.celsius != null ? `${e.celsius.toFixed(1)} °C` : '', e.symptoms.map((s) => t(`sym_${s}`)).join(', ')].filter(Boolean).join(' · ')}
                </p>
              )}
              {e.medicine && (
                <p className="mt-0.5 flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                  <Pill size={13} className="shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  {[e.medicine, e.amount].filter(Boolean).join(' ')}
                  {row.warning && <span className="text-amber-700 dark:text-amber-400"> · {t('impTooSoon')}</span>}
                </p>
              )}
              {e.note && <p className="mt-0.5 text-slate-500 dark:text-slate-400">{e.note}</p>}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
};
