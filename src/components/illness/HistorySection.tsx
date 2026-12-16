import { SYMPTOMS, type Symptom, type SymptomLog } from '@shared/illness';
import { type Episode, episodes, type HistoryIllness, patterns, recurrence, searchEpisodes } from '@shared/illnessHistory';
import { illnessReport } from '@shared/illnessReport';
import { clockOf, type DoseLog, dayOf, type MedCourse } from '@shared/medicine';
import type { Caregiver, MedicalRecord, TranslateFn } from '@shared/types';
import { FileText, Pill, Search, Stethoscope, Thermometer } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { dayLabel, fill, timeLabel } from '../medicine/format';
import { Badge, Button, Input, List, ListRow, Modal, Section, uiLocale } from '../UI';
import { DoctorSheet } from './DoctorSheet';

const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim() || name;
const range = (e: Episode) => (e.start === e.end ? dayLabel(e.start) : `${dayLabel(e.start)} – ${dayLabel(e.end)}`);

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  /** The person chosen in Health, or 'all'. */
  memberId: string;
  health: MedicalRecord[];
  courses: MedCourse[];
  logs: DoseLog[];
  checks: SymptomLog[];
  growthKg: (memberId: string) => number | null;
  now: Date;
  onOpenIllness: (illness: MedicalRecord) => void;
}

/**
 * Every illness, as a doctor's chart keeps it: searchable by illness, diagnosis, medicine, doctor or symptom, with how often illnesses
 * come lately, which come back and the medicines used most. An illness opens to its whole chart: days, highest temperature,
 * symptoms, medicines and doses, diagnoses, doctors, notes and every temperature and dose, with the summary for the doctor.
 */
export const HistorySection: React.FC<Props> = ({ t, members, memberId, health, courses, logs, checks, growthKg, now, onOpenIllness }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Episode | null>(null);
  const all = useMemo(
    () =>
      episodes({
        illnesses: health.filter((r) => r.type === 'Illness' && (memberId === 'all' || r.memberId === memberId)) as HistoryIllness[],
        courses,
        logs,
        checks,
        now,
      }),
    [health, memberId, courses, logs, checks, now],
  );
  const names = Object.fromEntries(SYMPTOMS.map((s) => [s, t(`sym_${s}`)])) as Record<Symptom, string>;
  const found = searchEpisodes(all, query, names);
  const p = patterns(all, now);
  const who = (e: Episode) => shortName(members.find((m) => m.id === e.illness.memberId)?.name ?? '');
  const showWho = memberId === 'all' && new Set(all.map((e) => e.illness.memberId)).size > 1;
  if (!all.length) return null;

  return (
    <Section title={t('histTitle')}>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center" data-testid="history-patterns">
        {[
          [p.months3, t('hist3m')],
          [p.months6, t('hist6m')],
          [p.months12, t('hist12m')],
        ].map(([n, label]) => (
          <div key={String(label)} className="rounded-2xl bg-white p-2.5 dark:bg-white/[0.06]">
            <p className="text-title3 font-bold tabular-nums text-slate-900 dark:text-white">{n}</p>
            <p className="text-caption text-slate-500 dark:text-slate-400">{label}</p>
          </div>
        ))}
      </div>
      {(p.recurring.length > 0 || p.medicines.length > 0) && (
        <div className="mb-3 space-y-1 px-1 text-footnote text-slate-600 dark:text-slate-300">
          {p.recurring.length > 0 && <p>{fill(t('histComesBack'), { list: p.recurring.map((r) => `${r.title} ×${r.count}`).join(', ') })}</p>}
          {p.medicines.length > 0 && <p>{fill(t('histMostUsed'), { list: p.medicines.map((m) => `${m.name} (${m.episodes})`).join(', ') })}</p>}
        </div>
      )}
      <Input
        aria-label={t('histSearch')}
        icon={<Search size={16} />}
        value={query}
        placeholder={t('histSearchHint')}
        onChange={(e) => setQuery(e.target.value)}
        enterKeyHint="search"
      />
      {found.length === 0 ? (
        <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{fill(t('histNothing'), { q: query })}</p>
      ) : (
        <List>
          {found.map((e) => (
            <ListRow
              key={e.illness.id}
              wrap
              leading={<Stethoscope size={18} className={e.current ? 'text-orange-500' : 'text-slate-400'} aria-hidden="true" />}
              title={[e.illness.title, showWho ? who(e) : ''].filter(Boolean).join(' · ')}
              subtitle={[
                `${range(e)} · ${fill(t('histDays'), { n: e.days })}`,
                e.peak ? `🌡 ${e.peak.celsius.toFixed(1)} °C` : '',
                e.medicines.length ? `💊 ${e.medicines.map((m) => m.name).join(', ')}` : '',
                e.diagnoses.length ? e.diagnoses.join(', ') : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={e.current ? <Badge color="orange">{t('histNow')}</Badge> : undefined}
              onClick={() => setOpen(e)}
            />
          ))}
        </List>
      )}

      {open && (
        <EpisodeSheet
          t={t}
          episode={open}
          all={all}
          who={who(open)}
          courses={courses}
          logs={logs}
          checks={checks}
          weightKg={open.illness.memberId ? growthKg(open.illness.memberId) : null}
          ageOf={members.find((m) => m.id === open.illness.memberId)?.dateOfBirth}
          now={now}
          onEdit={() => {
            onOpenIllness(open.illness as MedicalRecord);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </Section>
  );
};

/** One illness's whole chart. */
const EpisodeSheet: React.FC<{
  t: TranslateFn;
  episode: Episode;
  all: Episode[];
  who: string;
  courses: MedCourse[];
  logs: DoseLog[];
  checks: SymptomLog[];
  weightKg: number | null;
  ageOf?: string;
  now: Date;
  onEdit: () => void;
  onClose: () => void;
}> = ({ t, episode: e, all, who, courses, logs, checks, weightKg, ageOf, now, onEdit, onClose }) => {
  const [doctor, setDoctor] = useState<string | null>(null);
  const r = recurrence(all, e);
  const linked = courses.filter((c) => c.illnessId === e.illness.id);
  const entries = [
    ...logs
      .filter((l) => !l.skipped && linked.some((c) => c.id === l.courseId))
      .map((l) => ({
        at: l.givenAt,
        icon: <Pill size={13} className="text-sky-600 dark:text-sky-400" aria-hidden="true" />,
        text: `${linked.find((c) => c.id === l.courseId)?.drugs.find((d) => d.id === l.drugId)?.name ?? ''} ${l.dose ?? ''}`.trim(),
      })),
    ...checks
      .filter((c) => c.illnessId === e.illness.id)
      .map((c) => ({
        at: c.at,
        icon: <Thermometer size={13} className="text-orange-500" aria-hidden="true" />,
        text: [c.celsius != null ? `${c.celsius.toFixed(1)} °C` : '', c.symptoms.map((s) => t(`sym_${s}`)).join(', '), c.note ?? '']
          .filter(Boolean)
          .join(' · '),
      })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const byDay = new Map<string, typeof entries>();
  for (const x of entries) byDay.set(dayOf(new Date(x.at)), [...(byDay.get(dayOf(new Date(x.at))) ?? []), x]);

  const share = () => {
    const months = ageOf ? Math.floor((Date.parse(dayOf(now)) - Date.parse(ageOf.slice(0, 10))) / (30.44 * 86_400_000)) : null;
    const text = illnessReport({
      lang: uiLocale()?.startsWith('km') ? 'km' : 'en',
      illness: e.illness,
      who,
      ageMonths: months,
      weightKg,
      courses,
      logs,
      checks,
      now,
    });
    setDoctor(text);
  };

  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 py-1.5 text-footnote">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="text-right font-medium text-slate-900 dark:text-white">{value}</span>
    </div>
  );

  if (doctor !== null)
    return (
      <DoctorSheet
        t={t}
        illnessId={e.illness.id}
        fileName={[e.illness.title, who, e.start].filter(Boolean).join('-')}
        title={e.illness.title}
        text={doctor}
        onClose={() => setDoctor(null)}
      />
    );

  return (
    <Modal
      isOpen
      size="lg"
      onClose={onClose}
      title={`${e.illness.title}${who ? ` · ${who}` : ''}`}
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onEdit}>
            {t('edit')}
          </Button>
          <Button className="flex-1" icon={<FileText />} onClick={share}>
            {t('illForDoctor')}
          </Button>
        </div>
      }
    >
      {r.nth > 1 && (
        <p className="mb-3 rounded-xl bg-amber-50 p-3 text-footnote text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          {fill(t('histNth'), { n: r.nth })} {r.previous.map((p) => `${p.illness.title} (${range(p)})`).join(', ')}
        </p>
      )}
      <div className="mb-4 divide-y divide-slate-100 rounded-2xl bg-slate-50 px-3 dark:divide-white/[0.06] dark:bg-white/[0.04]">
        {fact(t('histWhen'), `${range(e)} · ${fill(t('histDays'), { n: e.days })}`)}
        {fact(
          t('histPeak'),
          e.peak ? `${e.peak.celsius.toFixed(1)} °C · ${dayLabel(dayOf(new Date(e.peak.at)))} ${timeLabel(t, clockOf(new Date(e.peak.at)))}` : '—',
        )}
        {e.symptoms.length > 0 && fact(t('histSymptoms'), e.symptoms.map((s) => t(`sym_${s}`)).join(', '))}
        {e.diagnoses.length > 0 && fact(t('histDiagnosis'), e.diagnoses.join(', '))}
        {e.doctors.length > 0 && fact(t('histDoctor'), e.doctors.join(', '))}
        {r.sameBefore > 0 && fact(t('histSameBefore'), String(r.sameBefore))}
      </div>
      {e.medicines.length > 0 && (
        <div className="mb-4">
          <h3 className="mb-2 text-subhead font-semibold">{t('histMedicines')}</h3>
          <ul className="space-y-1 text-footnote">
            {e.medicines.map((m) => (
              <li key={m.name} className="flex justify-between gap-3">
                <span>
                  {m.name}
                  {m.generic && m.generic.toLowerCase() !== m.name.toLowerCase() ? ` (${m.generic})` : ''}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {fill(t('histDoses'), { n: m.doses })} · {m.prescribed ? t('illPrescribed') : t('illHomeMedicine')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {e.illness.notes && <p className="mb-4 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-footnote dark:bg-white/[0.04]">{e.illness.notes}</p>}
      {byDay.size > 0 && (
        <div>
          <h3 className="mb-2 text-subhead font-semibold">{t('illTimeline')}</h3>
          {[...byDay.entries()].map(([day, list]) => (
            <div key={day} className="mb-3">
              <p className="mb-1 text-caption font-semibold text-slate-500 dark:text-slate-400">{dayLabel(day)}</p>
              <ul className="space-y-1">
                {list.map((x) => (
                  <li key={`${x.at}-${x.text}`} className="flex items-baseline gap-2 text-footnote">
                    <span className="w-16 shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{timeLabel(t, clockOf(new Date(x.at)))}</span>
                    <span className="self-center">{x.icon}</span>
                    <span>{x.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
