import { childName } from '@shared/children';
import { todayISO } from '@shared/dates';
import { mapLinks } from '@shared/household';
import { isCurrentIllness } from '@shared/illness';
import { addressLines, ageText, cardCalls, cardText } from '@shared/medical';
import { drugStatus, usualAmount } from '@shared/medicine';
import { latestWeight } from '@shared/medicineGuide';
import type { MedicalCard } from '@shared/records';
import type { Caregiver, GrowthRecord, MedicalRecord, TranslateFn } from '@shared/types';
import { bmiLevel, bmiOf, bpLevel, latestWith } from '@shared/vitals';
import { AlertTriangle, Copy, Droplet, MapPin, Navigation, Pencil, Phone, Pill, Share2, Stethoscope, Thermometer } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useHousehold } from '../../hooks/useHousehold';
import { useRecords } from '../../hooks/useRecords';
import { copyText, nativeShare } from '../../services/share';
import { MedicalSheet } from '../medical/MedicalSheet';
import { Skeleton } from '../Skeleton';
import { toast } from '../Toast';
import { Button, Card, Chip, EmptyState, PageHero } from '../UI';

const telOf = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
const shortDay = (iso: string, lang: 'en' | 'km') =>
  new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'km-KH', { month: 'short', day: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00`));

/** A row with whom to call: the name and number, and a big green Call button. */
const CallRow: React.FC<{ label: string; name: string; phone: string; call: string }> = ({ label, name, phone, call }) => (
  <li className="flex items-center gap-3 py-3">
    <div className="min-w-0 flex-1">
      <p className="text-caption text-slate-500 dark:text-slate-400">{label}</p>
      <p className="truncate text-body font-semibold text-ink dark:text-white">{name}</p>
      {phone && <p className="text-footnote tabular-nums text-slate-600 dark:text-slate-300">{phone}</p>}
    </div>
    {phone && (
      <a
        href={telOf(phone)}
        className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-green-600 px-4 text-footnote font-semibold text-white active:scale-95"
        aria-label={`${call} ${name}`}
      >
        <Phone size={16} aria-hidden="true" />
        {call}
      </a>
    )}
  </li>
);

/**
 * Medical cards: for each person in the family profiles, what a doctor or an ambulance crew needs on one screen. The top says who
 * (age in months for a small child, weight), the blood type and allergies in colour, and any illness going on with the medicines being
 * given; below are the conditions and usual medicines, whom to call (each with a Call button) and the home address with the map. The
 * same card copies or shares as a message. Parents only.
 */
export const MedicalCardsView: React.FC<{
  caregivers: Caregiver[];
  health?: MedicalRecord[];
  growth?: GrowthRecord[];
  t: TranslateFn;
  lang: 'en' | 'km';
}> = ({ caregivers, health = [], growth = [], t, lang }) => {
  const { data, isPending, isError, refetch } = useRecords(['medicalCard', 'medCourse', 'doseLog', 'vitalLog']);
  const { data: household } = useHousehold();
  const [pick, setPick] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const today = todayISO();

  // Children first (their cards are the ones carers ask for), then the adults.
  const people = useMemo(
    () => [...caregivers].sort((a, b) => Number(b.role === 'Child') - Number(a.role === 'Child') || a.name.localeCompare(b.name)),
    [caregivers],
  );
  const person = people.find((p) => p.id === pick) ?? people[0];
  const records: MedicalCard[] = data?.medicalCard ?? [];
  const card = person ? records.find((r) => r.memberId === person.id) : undefined;

  // How they are now: the newest weight, an illness going on, and the medicines being given (a plan not stopped or finished).
  const now = useMemo(() => {
    if (!person) return null;
    const children = caregivers.filter((c) => c.role === 'Child');
    // A child's weight is on the growth chart; a grown-up's, and their blood pressure, in the vitals log.
    const vitals = (data?.vitalLog ?? []).filter((v) => v.memberId === person.id);
    const scale = latestWith(vitals, 'weightKg');
    const lastBp = latestWith(vitals, 'systolic');
    const weight =
      person.role === 'Child' ? latestWeight(growth, person.id, children) : scale?.weightKg != null ? { kg: scale.weightKg, date: scale.day } : null;
    const illness = health.filter((r) => isCurrentIllness(r) && r.memberId === person.id).sort((a, b) => b.date.localeCompare(a.date))[0];
    const logs = data?.doseLog ?? [];
    const at = new Date();
    const medicines = (data?.medCourse ?? [])
      .filter((c) => c.memberId === person.id && !c.stopped)
      .flatMap((c) => c.drugs.filter((d) => !drugStatus(c, d, logs, at).ended).map((d) => [d.name, usualAmount(d, logs) || d.dose].filter(Boolean).join(' ')));
    return {
      weightKg: weight?.kg ?? null,
      weighedOn: weight ? shortDay(weight.date, lang) : null,
      illness: illness?.title ?? null,
      medicines: [...new Set(medicines)],
      bp: lastBp?.systolic != null && lastBp.diastolic != null ? `${lastBp.systolic}/${lastBp.diastolic} mmHg (${shortDay(lastBp.day, lang)})` : null,
      bpLevel: lastBp?.systolic != null && lastBp.diastolic != null ? bpLevel(lastBp.systolic, lastBp.diastolic) : null,
    };
  }, [person, caregivers, growth, health, data, lang]);

  const input = useMemo(
    () =>
      person && {
        person: {
          name: person.name,
          role: person.role,
          dateOfBirth: person.dateOfBirth,
          bloodType: person.bloodType,
          allergies: person.allergies,
          doctorName: person.doctorName,
        },
        card,
        contacts: household?.contacts ?? [],
        family: caregivers.filter((c) => c.role !== 'Child' && c.phone.trim()).map((c) => ({ name: childName(c), phone: c.phone })),
        home: household?.locations[0] ?? null,
        now,
        today,
        lang,
      },
    [person, card, household, caregivers, lang, now, today],
  );

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;
  if (!person || !input) return <EmptyState icon={<Stethoscope />} title={t('medEmptyTitle')} message={t('medEmptyMsg')} />;

  const text = cardText(input);
  const calls = cardCalls(input);
  const age = ageText(person.dateOfBirth, today, lang);
  const blood = person.bloodType?.trim();
  const allergies = person.allergies?.trim();
  const home = input.home;
  const bmi = person.role !== 'Child' && now?.weightKg && card?.heightCm ? bmiOf(now.weightKg, card.heightCm) : null;
  const copy = async () => {
    const ok = await copyText(text);
    toast(t(ok ? 'hhCopied' : 'hhCopyFailed'), ok ? 'info' : 'error');
  };
  const share = async () => {
    if (!(await nativeShare({ title: t('medCardOf').replace('{name}', childName(person)), text }))) await copy();
  };
  const fact = (label: string, value?: string | null) =>
    value?.trim() ? (
      <div className="py-2.5">
        <dt className="text-caption font-medium text-slate-500 dark:text-slate-400">{label}</dt>
        <dd className="whitespace-pre-line break-words text-body text-ink dark:text-white">{value.trim()}</dd>
      </div>
    ) : null;

  return (
    <div className="space-y-4">
      <PageHero title={t('medicalcard')} subtitle={t('medSubtitle')} />

      <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
        <legend className="sr-only">{t('medPerson')}</legend>
        {people.map((p) => (
          <Chip key={p.id} selected={p.id === person.id} onClick={() => setPick(p.id)}>
            {childName(p)}
          </Chip>
        ))}
      </fieldset>

      {/* Who, and what a doctor checks first. */}
      <Card className="!rounded-3xl p-5" data-testid="med-card">
        <div className="flex items-center gap-4">
          {person.photoUrl ? (
            <img src={person.photoUrl} alt="" className="size-16 shrink-0 rounded-full object-cover" />
          ) : (
            <div className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary-100 text-title2 font-bold text-primary-700 dark:bg-primary-500/20 dark:text-primary-200">
              {childName(person).slice(0, 1)}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-title2 font-bold text-ink dark:text-white">{childName(person)}</h2>
            <p className="text-footnote text-slate-600 dark:text-slate-300">
              {[
                age,
                now?.weightKg ? `${now.weightKg} kg${now.weighedOn ? ` (${now.weighedOn})` : ''}` : '',
                person.role !== 'Child' && card?.heightCm ? `${card.heightCm} cm` : '',
                bmi != null ? `${t('vitBmi')} ${bmi} · ${t(`vitBmi_${bmiLevel(bmi)}`)}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className={`rounded-2xl p-3 ${blood ? 'bg-red-50 dark:bg-red-500/10' : 'bg-amber-50 dark:bg-amber-500/10'}`}>
            <p className="flex items-center gap-1 text-caption font-medium text-slate-600 dark:text-slate-300">
              <Droplet size={13} className="text-red-500" aria-hidden="true" />
              {t('mcBlood')}
            </p>
            <p className={`text-title3 font-bold ${blood ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-300'}`}>
              {blood || t('mcNotRecorded')}
            </p>
          </div>
          <div className={`rounded-2xl p-3 ${allergies ? 'bg-red-600 text-white' : 'bg-amber-50 dark:bg-amber-500/10'}`}>
            <p className={`flex items-center gap-1 text-caption font-medium ${allergies ? 'text-red-50' : 'text-slate-600 dark:text-slate-300'}`}>
              <AlertTriangle size={13} aria-hidden="true" />
              {t('mcAllergies')}
            </p>
            <p className={`break-words text-body font-bold ${allergies ? '' : 'text-amber-800 dark:text-amber-300'}`}>{allergies || t('mcNotRecorded')}</p>
          </div>
        </div>

        {(now?.illness || (now?.medicines.length ?? 0) > 0) && (
          <div className="mt-3 rounded-2xl bg-orange-50 p-3 dark:bg-orange-500/10" data-testid="med-now">
            {now?.illness && (
              <p className="flex items-center gap-2 text-body font-semibold text-orange-900 dark:text-orange-200">
                <Thermometer size={16} aria-hidden="true" />
                {t('mcIllNow')}: {now.illness}
              </p>
            )}
            {(now?.medicines.length ?? 0) > 0 && (
              <p className="mt-1 flex items-start gap-2 text-footnote text-orange-900 dark:text-orange-200">
                <Pill size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                {now?.medicines.join(' · ')}
              </p>
            )}
          </div>
        )}

        {(card?.conditions || card?.medications || card?.surgeries || card?.note || now?.bp) && (
          <dl className="mt-2 divide-y divide-slate-100 dark:divide-white/[0.06]">
            {now?.bp && now.bpLevel && fact(t('mcLastBp'), `${now.bp} · ${t(`vitBp_${now.bpLevel}`)}`)}
            {fact(t('mcConditions'), card?.conditions)}
            {fact(t('mcMedications'), card?.medications)}
            {fact(t('mcSurgeries'), card?.surgeries)}
            {fact(t('mcNote'), card?.note)}
          </dl>
        )}
      </Card>

      {/* Whom to call. */}
      {(calls.doctor || calls.emergency || calls.family.length > 0) && (
        <Card className="!rounded-3xl px-5 py-2">
          <h3 className="pt-3 text-headline font-semibold text-ink dark:text-white">{t('mcWhomToCall')}</h3>
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {calls.emergency && <CallRow label={t('mcEmergency')} name={calls.emergency.name} phone={calls.emergency.phone} call={t('mcCall')} />}
            {calls.doctor && <CallRow label={t('medDoctor')} name={calls.doctor.name} phone={calls.doctor.phone} call={t('mcCall')} />}
            {calls.family.map((f) => (
              <CallRow key={f.name} label={t('mcFamily')} name={f.name} phone={f.phone} call={t('mcCall')} />
            ))}
          </ul>
          {calls.doctor && !calls.doctor.phone && <p className="pb-3 text-caption text-slate-500 dark:text-slate-400">{t('docAlertNoPhone')}</p>}
        </Card>
      )}

      {/* Where home is. */}
      {home && (
        <Card className="!rounded-3xl p-5">
          <h3 className="flex items-center gap-2 text-headline font-semibold text-ink dark:text-white">
            <MapPin size={18} aria-hidden="true" /> {t('mcHome')}
          </h3>
          {addressLines(home).map((line) => (
            <p key={line} className="mt-1 break-words text-body text-ink dark:text-white">
              {line}
            </p>
          ))}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={mapLinks(home).google}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-footnote font-semibold text-ink active:scale-[0.98] dark:bg-white/10 dark:text-white"
            >
              <MapPin size={16} aria-hidden="true" /> {t('mcOpenMap')}
            </a>
            <a
              href={mapLinks(home).directions}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-100 text-footnote font-semibold text-ink active:scale-[0.98] dark:bg-white/10 dark:text-white"
            >
              <Navigation size={16} aria-hidden="true" /> {t('mcDirections')}
            </a>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button icon={<Share2 />} onClick={share}>
          {t('mcShare')}
        </Button>
        <Button variant="secondary" icon={<Copy />} onClick={copy}>
          {t('medCopy')}
        </Button>
      </div>
      <Button variant="ghost" className="w-full" icon={<Pencil />} onClick={() => setEditing(true)}>
        {t('medEdit')}
      </Button>

      {(!blood || !allergies) && <p className="px-1 text-footnote text-amber-800 dark:text-amber-300">{t('medMissingHint')}</p>}
      <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('medTelegramHint')}</p>

      {editing && <MedicalSheet key={person.id} person={person} card={card} t={t} onClose={() => setEditing(false)} />}
    </div>
  );
};
