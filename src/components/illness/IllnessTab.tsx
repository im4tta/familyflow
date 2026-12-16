import { doctorReasons } from '@shared/doctorAlert';
import { homeCoursesOf, illnessDay, isCurrentIllness, planQuickGive, type SymptomLog, sameMedicineLogs } from '@shared/illness';
import { episodes, type HistoryIllness, recurrence } from '@shared/illnessHistory';
import { illnessReport } from '@shared/illnessReport';
import { clockOf, type DoseLog, type Drug, dayOf, drugStatus, type MedCourse, usualAmount } from '@shared/medicine';
import { doseRange, type FeverLevel, feverLevel, guideFor, latestWeight, monthsOld, parseStrength } from '@shared/medicineGuide';
import { missedDoseQuestions } from '@shared/missedDoses';
import type { Caregiver, GrowthRecord, MedicalRecord, TranslateFn } from '@shared/types';
import { AlertTriangle, CheckCircle2, ClipboardPaste, FileText, HeartPulse, Moon, Pill, Thermometer } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { DoseSheet } from '../medicine/DoseSheet';
import { dayLabel, dayTitle, drugLine, fill, TONE_CLASS, timeLabel, whenLabel } from '../medicine/format';
import { MedRow } from '../medicine/MedRow';
import { Skeleton } from '../Skeleton';
import { toast } from '../Toast';
import { Button, Card, EmptyState, List, uiLocale } from '../UI';
import { CareSheet } from './CareSheet';
import { DoctorBanner } from './DoctorBanner';
import { DoctorSheet } from './DoctorSheet';
import { rangeText } from './GuideBox';
import { HistorySection } from './HistorySection';
import { ImportSheet } from './ImportSheet';
import { NightMode } from './NightMode';
import { TempSheet } from './TempSheet';

const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim() || name;

const LEVEL_CLASS: Record<FeverLevel, string> = {
  normal: 'text-green-700 dark:text-green-400',
  raised: 'text-amber-600 dark:text-amber-400',
  fever: 'text-orange-600 dark:text-orange-400',
  high: 'text-red-600 dark:text-red-400',
  veryHigh: 'text-red-700 dark:text-red-300',
};

/** "in 1 h 20 min" / "in 15 min" until an instant. */
const inText = (t: TranslateFn, until: Date, now: Date): string => {
  const mins = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return fill(t('illIn'), { time: fill(t(h ? (m ? 'illDurHM' : 'illDurH') : 'illDurM'), { h, m }) });
};

/** A small line chart of the temperatures written down, oldest to newest, with the 38 °C fever line. */
const TempChart: React.FC<{ points: SymptomLog[]; label: string }> = ({ points, label }) => {
  const temps = points.filter((p) => p.celsius != null);
  if (temps.length < 2) return null;
  const w = 280;
  const h = 64;
  const lo = Math.min(36, ...temps.map((p) => p.celsius as number));
  const hi = Math.max(40, ...temps.map((p) => p.celsius as number));
  const t0 = Date.parse(temps[0].at);
  const span = Math.max(1, Date.parse(temps[temps.length - 1].at) - t0);
  const x = (p: SymptomLog) => 6 + ((Date.parse(p.at) - t0) / span) * (w - 12);
  const y = (c: number) => 6 + ((hi - c) / (hi - lo)) * (h - 12);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="mt-2 h-16 w-full text-orange-500">
      <line x1="0" x2={w} y1={y(38)} y2={y(38)} className="stroke-red-300 dark:stroke-red-500/40" strokeDasharray="4 4" strokeWidth="1" />
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        points={temps.map((p) => `${x(p)},${y(p.celsius as number)}`).join(' ')}
      />
      {temps.map((p) => (
        <circle key={p.id} cx={x(p)} cy={y(p.celsius as number)} r="3" fill="currentColor" />
      ))}
    </svg>
  );
};

type Entry = { kind: 'dose'; at: Date; log: DoseLog; course: MedCourse; drug: Drug } | { kind: 'check'; at: Date; log: SymptomLog };

interface CardProps {
  t: TranslateFn;
  userName: string;
  health: MedicalRecord[];
  illness: MedicalRecord;
  who: Caregiver | undefined;
  courses: MedCourse[];
  allCourses: MedCourse[];
  logs: DoseLog[];
  checks: SymptomLog[];
  growth: GrowthRecord[];
  kids: Caregiver[];
  now: Date;
  onGive: (medicine?: string, at?: Date) => void;
  onCheck: () => void;
  onBetter: () => void;
  onOpenDose: (course: MedCourse, drug: Drug, log: DoseLog) => void;
  onOpen: () => void;
}

/** One illness going on: the temperature, each medicine with when it may be given again, and everything written down, newest first. */
const IllnessCard: React.FC<CardProps> = ({
  t,
  userName,
  health,
  illness,
  who,
  courses,
  allCourses,
  logs,
  checks,
  growth,
  kids,
  now,
  onGive,
  onCheck,
  onBetter,
  onOpenDose,
  onOpen,
}) => {
  const [all, setAll] = useState(false);
  const [doctor, setDoctor] = useState<string | null>(null);
  const [night, setNight] = useState(false);
  const today = dayOf(now);
  // From 8 PM to 6 AM (Phnom Penh) the night screen is offered first.
  const hour = Number(clockOf(now).slice(0, 2));
  const isNight = hour >= 20 || hour < 6;
  const alarms = doctorReasons({ illness, checks, ageMonths: monthsOld(who?.dateOfBirth, today), now });
  const mine = checks.filter((c) => c.illnessId === illness.id).sort((a, b) => a.at.localeCompare(b.at));
  const lastTemp = [...mine].reverse().find((c) => c.celsius != null);
  const linked = courses.filter((c) => c.illnessId === illness.id && !c.stopped);
  const weight = illness.memberId ? latestWeight(growth, illness.memberId, kids) : null;
  // Which illness this is lately: the third in three months is worth telling the doctor.
  const history = episodes({ illnesses: health.filter((r) => r.memberId === illness.memberId) as HistoryIllness[], courses: allCourses, logs, checks, now });
  const repeat = recurrence(history, history.find((e) => e.illness.id === illness.id) ?? history[0]);

  // Every medicine for this illness, in the order it matters: due now, may be given now, the next planned one, waiting, finished.
  const ORDER = { due: 0, ok: 1, later: 2, wait: 3, done: 4 } as const;
  const meds = linked
    .flatMap((course) =>
      course.drugs.map((drug) => {
        // Home medicine counts every dose of it this child had; a prescription its own.
        const seen = course.home ? sameMedicineLogs(course, drug, allCourses, logs) : logs;
        const status = drugStatus(course, drug, seen, now);
        const waitUntil = status.okFrom && status.okFrom.getTime() > now.getTime() ? status.okFrom : null;
        const next = status.next;
        const state: keyof typeof ORDER = status.ended
          ? 'done'
          : drug.kind === 'scheduled'
            ? next && (next.state === 'due' || next.state === 'late')
              ? 'due'
              : 'later'
            : waitUntil
              ? 'wait'
              : 'ok';
        const at = state === 'later' ? (next?.dueAt ?? null) : state === 'wait' ? waitUntil : null;
        return { course, drug, seen, status, state, at };
      }),
    )
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));

  // Fever readings with no medicine written down near them: was it given? One tap answers.
  const actions = useRecordActions();
  const questions = missedDoseQuestions({ illnesses: [illness], courses: allCourses, logs, checks, now });
  const sayYes = (q: (typeof questions)[number]) => {
    const s = q.suggestion;
    if (!s) return onGive(undefined, new Date(q.check.at));
    const plan = planQuickGive(
      {
        memberId: q.check.memberId,
        illnessId: illness.id,
        illnessTitle: illness.title,
        name: s.drug.name,
        generic: s.drug.generic,
        amount: s.amount,
        strength: s.drug.strength ?? null,
        at: new Date(q.check.at),
        by: userName,
      },
      allCourses,
      newId,
      logs,
    );
    if (plan.changed) actions.save('medCourse', plan.course);
    actions.save('doseLog', plan.log);
    toast(fill(t('medGivenToast'), { drug: s.drug.name, time: timeLabel(t, clockOf(new Date(q.check.at))) }));
  };
  const sayNo = (q: (typeof questions)[number]) => actions.save('symptomLog', { ...q.check, noMedicine: true });

  // A summary to show or send the doctor: the phone's share sheet, or copied where there is none.
  const share = () => {
    const text = illnessReport({
      lang: uiLocale()?.startsWith('km') ? 'km' : 'en',
      illness,
      who: who ? shortName(who.name) : '',
      ageMonths: monthsOld(who?.dateOfBirth, dayOf(now)),
      weightKg: weight?.kg ?? null,
      courses: allCourses,
      logs,
      checks,
      now,
    });
    setDoctor(text);
  };

  const entries: Entry[] = [
    ...linked.flatMap((course) =>
      logs
        .filter((l) => l.courseId === course.id)
        .flatMap((log) => {
          const drug = course.drugs.find((d) => d.id === log.drugId);
          return drug ? [{ kind: 'dose' as const, at: new Date(log.givenAt), log, course, drug }] : [];
        }),
    ),
    ...mine.map((log) => ({ kind: 'check' as const, at: new Date(log.at), log })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const shown = all ? entries : entries.slice(0, 6);

  return (
    <Card className="!p-0 overflow-hidden" noPadding>
      <button type="button" onClick={onOpen} className="w-full px-4 pt-4 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-headline font-semibold text-slate-900 dark:text-white">{illness.title}</p>
            <p className="text-footnote text-slate-500 dark:text-slate-400">
              {[who ? shortName(who.name) : '', fill(t('illDayN'), { n: illnessDay(illness, today) }), fill(t('illSince'), { date: dayLabel(illness.date) })]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {lastTemp?.celsius != null && (
            <div className="text-right">
              <p className={`text-title3 font-bold tabular-nums ${LEVEL_CLASS[feverLevel(lastTemp.celsius)]}`}>{lastTemp.celsius.toFixed(1)}°</p>
              <p className="text-caption text-slate-500 dark:text-slate-400">{timeLabel(t, clockOf(new Date(lastTemp.at)))}</p>
            </div>
          )}
        </div>
        <TempChart points={mine.slice(-12)} label={t('illTempChart')} />
        {repeat.nth > 1 && (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-footnote text-amber-900 dark:bg-amber-500/10 dark:text-amber-200" data-testid="recurrence">
            {fill(t('histNth'), { n: repeat.nth })} {repeat.previous.map((p) => `${p.illness.title} (${dayLabel(p.start)})`).join(', ')}
          </p>
        )}
      </button>

      {alarms.length > 0 && <DoctorBanner t={t} reasons={alarms} who={who} />}

      {questions.length > 0 && (
        <div className="mx-3 mt-3 space-y-2" data-testid="missed-doses">
          {questions.map((q) => (
            <div key={q.key} className="rounded-2xl bg-amber-50 p-3 text-footnote text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <p className="mb-2 font-semibold">
                {fill(t('illAskGiven'), { c: (q.check.celsius as number).toFixed(1), time: timeLabel(t, clockOf(new Date(q.check.at))) })}
              </p>
              <div className="flex flex-wrap gap-2">
                {q.suggestion && (
                  <Button size="sm" icon={<Pill />} onClick={() => sayYes(q)}>
                    {fill(t('illAskYes'), { what: `${q.suggestion.drug.name} ${q.suggestion.amount}`.trim() })}
                  </Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => onGive(q.suggestion?.drug.name, new Date(q.check.at))}>
                  {t('illAskOther')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => sayNo(q)}>
                  {t('illAskNo')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {meds.length > 0 && (
        <List className="mx-3 mt-3">
          {meds.map(({ course, drug, seen, status, state, at }) => {
            const guide = course.home ? guideFor(drug.name, drug.generic) : null;
            const range = guide && weight ? doseRange(guide, weight.kg, parseStrength(drug.strength)) : null;
            const badge =
              state === 'due'
                ? { text: t('medsDue'), cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' }
                : state === 'ok'
                  ? { text: t('medsOk'), cls: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300' }
                  : state === 'later'
                    ? {
                        text: fill(t('medsNext'), { time: whenLabel(t, at as Date, now) }),
                        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
                      }
                    : state === 'wait'
                      ? {
                          text: `⚠️ ${fill(t('medsWait'), { time: whenLabel(t, at as Date, now) })}`,
                          cls: 'bg-amber-200 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200',
                        }
                      : { text: t('medsDone'), cls: 'bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400' };
            return (
              <MedRow
                key={`${course.id}-${drug.id}`}
                tone={state === 'wait' || state === 'later' ? 'warn' : undefined}
                leading={
                  state === 'wait' || state === 'later' ? (
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  ) : (
                    <Pill size={18} className={course.home ? 'text-sky-600 dark:text-sky-400' : 'text-emerald-600 dark:text-emerald-400'} aria-hidden="true" />
                  )
                }
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {drug.name}
                    <span className={`rounded-full px-2 py-0.5 text-caption font-semibold ${badge.cls}`}>{badge.text}</span>
                  </span>
                }
                lines={[
                  [
                    usualAmount(drug, seen) || drug.dose,
                    course.home ? t('illHomeMedicine') : t('illPrescribed'),
                    range ? fill(t('illGuideShort'), { amount: rangeText(range) }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  <span key="status">
                    {drugLine(t, drug, status, now).map((p, i) => (
                      <span key={p.text} className={TONE_CLASS[p.tone]}>
                        {i > 0 ? ' · ' : ''}
                        {p.text}
                      </span>
                    ))}
                    {state === 'wait' && at && <span className="font-semibold text-amber-700 dark:text-amber-400"> · {inText(t, at, now)}</span>}
                  </span>,
                ]}
                trailing={
                  state !== 'done' &&
                  (state === 'due' || state === 'ok' ? (
                    // Give opens the care sheet at the time now, so the real time can be picked; it fills in the amount and checks the
                    // spacing and the allergy list.
                    <Button size="sm" onClick={() => onGive(drug.name)}>
                      {t('medGive')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="!bg-amber-100 !text-amber-900 dark:!bg-amber-500/20 dark:!text-amber-100"
                      onClick={() => onGive(drug.name)}
                    >
                      {state === 'wait' ? t('medsTooSoon') : t('medsGiveEarly')}
                    </Button>
                  ))
                }
              />
            );
          })}
        </List>
      )}

      <div className="flex flex-wrap gap-2 px-4 py-3">
        <Button size="sm" icon={<Pill />} onClick={() => onGive()}>
          {t('qgGiveShort')}
        </Button>
        <Button size="sm" variant="secondary" icon={<Thermometer />} onClick={onCheck}>
          {t('illCheckShort')}
        </Button>
        <Button size="sm" variant="ghost" icon={<FileText />} onClick={share}>
          {t('illForDoctor')}
        </Button>
        <Button size="sm" variant="ghost" icon={<CheckCircle2 />} onClick={onBetter}>
          {t('illBetter')}
        </Button>
        {meds.length > 0 && (
          <Button size="sm" variant={isNight ? 'secondary' : 'ghost'} icon={<Moon />} onClick={() => setNight(true)}>
            {t('nightButton')}
          </Button>
        )}
      </div>
      {night && (
        <NightMode
          t={t}
          title={illness.title}
          who={who ? shortName(who.name) : ''}
          clock={clockOf(now)}
          lastTemp={lastTemp?.celsius != null ? { celsius: lastTemp.celsius, clock: clockOf(new Date(lastTemp.at)) } : null}
          meds={meds
            .filter((m) => m.state !== 'done')
            .map((m) => ({
              key: `${m.course.id}-${m.drug.id}`,
              name: m.drug.name,
              amount: usualAmount(m.drug, m.seen) || m.drug.dose || '',
              ready: m.state === 'ok' || m.state === 'due',
              until: m.at ? whenLabel(t, m.at, now) : null,
            }))}
          onGive={(key) => {
            const m = meds.find((x) => `${x.course.id}-${x.drug.id}` === key);
            if (!m) return;
            setNight(false);
            onGive(m.drug.name);
          }}
          onCheck={onCheck}
          onClose={() => setNight(false)}
        />
      )}

      {entries.length > 0 && (
        <div className="border-t border-slate-100 px-4 py-3 dark:border-white/[0.06]">
          <p className="mb-2 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('illTimeline')}</p>
          <ul className="space-y-2">
            {shown.map((e, i) => {
              const newDay = i === 0 || dayOf(shown[i - 1].at) !== dayOf(e.at);
              return (
                <li key={`${e.kind}-${e.log.id}`}>
                  {newDay && <p className="mb-1 mt-2 text-caption font-semibold text-slate-500 dark:text-slate-400">{dayTitle(t, dayOf(e.at), today)}</p>}
                  {e.kind === 'dose' ? (
                    <button
                      type="button"
                      className="flex w-full items-baseline gap-2 text-left text-footnote"
                      onClick={() => onOpenDose(e.course, e.drug, e.log)}
                    >
                      <span className="w-16 shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{timeLabel(t, clockOf(e.at))}</span>
                      <Pill size={13} className="shrink-0 self-center text-sky-600 dark:text-sky-400" aria-hidden="true" />
                      <span className="text-slate-900 dark:text-white">
                        {e.log.skipped ? `${e.drug.name} · ${t('medStateSkipped')}` : `${e.drug.name} ${e.log.dose || e.drug.dose}`}
                        {e.log.by ? <span className="text-slate-500 dark:text-slate-400"> · {e.log.by}</span> : null}
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-baseline gap-2 text-footnote">
                      <span className="w-16 shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{timeLabel(t, clockOf(e.at))}</span>
                      <Thermometer size={13} className="shrink-0 self-center text-orange-500" aria-hidden="true" />
                      <span className="text-slate-900 dark:text-white">
                        {e.log.celsius != null && (
                          <span className={`font-semibold ${LEVEL_CLASS[feverLevel(e.log.celsius)]}`}>{e.log.celsius.toFixed(1)} °C </span>
                        )}
                        {e.log.symptoms.map((s) => t(`sym_${s}`)).join(', ')}
                        {e.log.note ? ` · ${e.log.note}` : ''}
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {entries.length > shown.length && (
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll(true)}>
              {fill(t('illShowAll'), { n: entries.length })}
            </Button>
          )}
        </div>
      )}
      {doctor !== null && (
        <DoctorSheet
          t={t}
          illnessId={illness.id}
          fileName={[illness.title, who ? shortName(who.name) : '', illness.date].filter(Boolean).join('-')}
          title={illness.title}
          text={doctor}
          onClose={() => setDoctor(null)}
        />
      )}
    </Card>
  );
};

interface Props {
  t: TranslateFn;
  userName: string;
  members: Caregiver[];
  /** The person chosen in Health, or 'all'. */
  memberId: string;
  health: MedicalRecord[];
  growth: GrowthRecord[];
  onHealthChanged: () => void;
  onOpenIllness: (illness: MedicalRecord) => void;
  /** On Home: only the illnesses going on (nothing at all when no one is sick), without the history and the paste button. */
  home?: boolean;
  /** Opens straight on giving medicine or taking a temperature (the app icon's shortcuts, the ➕ button). */
  start?: 'give' | 'check' | null;
  /** Changes each time the same kind of start is asked for again while this is already open. */
  startKey?: number;
  /** The give or temperature sheet was closed. */
  onSheetClosed?: () => void;
}

/**
 * The Illness tab of Health: whoever is ill now, each illness with its temperature, the medicine being given (home medicine and
 * prescriptions) with when the next dose is safe, and a timeline of everything written down; buttons to give medicine, write down a
 * temperature, or say they are better. Below, the illnesses that are over.
 */
export const IllnessTab: React.FC<Props> = ({
  t,
  userName,
  members,
  memberId,
  health,
  growth,
  onHealthChanged,
  onOpenIllness,
  home = false,
  start = null,
  startKey,
  onSheetClosed,
}) => {
  const { data, isPending, isError, refetch } = useRecords(['medCourse', 'doseLog', 'symptomLog']);
  const actions = useRecordActions();
  const now = new Date(useNow(30_000));
  const [sheet, setSheet] = useState<{ mode: 'give' | 'check'; illnessId?: string; medicine?: string; memberId?: string; at?: Date } | null>(
    start ? { mode: start, memberId: memberId !== 'all' ? memberId : undefined } : null,
  );
  const [pasting, setPasting] = useState(false);
  // Asked again (the ➕ button) while already on screen: only a new ask opens it, not a change of who is chosen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on a new ask (startKey) only
  useEffect(() => {
    if (startKey && start) setSheet({ mode: start, memberId: memberId !== 'all' ? memberId : undefined });
  }, [startKey]);
  const closeSheet = () => {
    setSheet(null);
    onSheetClosed?.();
  };
  const [dose, setDose] = useState<{ course: MedCourse; drug: Drug; log: DoseLog } | null>(null);

  const courses = useMemo(() => data?.medCourse ?? [], [data]);
  const logs = useMemo(() => data?.doseLog ?? [], [data]);
  const checks = useMemo(() => data?.symptomLog ?? [], [data]);
  const children = members.filter((m) => m.role === 'Child');
  const forWho = (r: MedicalRecord) => memberId === 'all' || r.memberId === memberId;
  const current = health.filter((r) => isCurrentIllness(r) && forWho(r)).sort((a, b) => b.date.localeCompare(a.date));
  const personOf = (id?: string) => members.find((m) => m.id === id);
  const single = memberId !== 'all' ? memberId : undefined;

  const better = async (illness: MedicalRecord) => {
    if (!(await ask({ title: fill(t('illBetterTitle'), { name: illness.title }), message: t('illBetterMsg'), confirm: t('illBetter'), cancel: t('cancel') })))
      return;
    try {
      await saveHealthRecord({ ...illness, status: 'Recovered', endDate: dayOf(new Date()) });
    } catch (e) {
      return void toast(e instanceof Error ? e.message : t('networkError'), 'error');
    }
    for (const c of homeCoursesOf(courses, illness.id)) actions.save('medCourse', { ...c, stopped: true });
    onHealthChanged();
    toast(fill(t('illBetterToast'), { name: illness.title }));
  };

  if (home && current.length === 0 && !sheet) return null;
  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-40 w-full !rounded-3xl" />
        <Skeleton className="h-32 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  return (
    <div className="space-y-5">
      {!home && (
        <div className="flex flex-wrap items-center gap-2 px-1">
          <p className="mr-auto text-footnote text-slate-500 dark:text-slate-400">{t('illSubtitle')}</p>
          <Button size="sm" icon={<Pill />} onClick={() => setSheet({ mode: 'give', memberId: single })}>
            {t('qgGiveShort')}
          </Button>
          <Button size="sm" variant="secondary" icon={<Thermometer />} onClick={() => setSheet({ mode: 'check', memberId: single })}>
            {t('illCheckShort')}
          </Button>
          <Button size="sm" variant="ghost" icon={<ClipboardPaste />} onClick={() => setPasting(true)}>
            {t('impButton')}
          </Button>
        </div>
      )}

      {current.length === 0 && <EmptyState icon={<HeartPulse />} title={t('illNoneTitle')} message={t('illNoneMsg')} />}

      {current.map((illness) => (
        <IllnessCard
          key={illness.id}
          t={t}
          userName={userName}
          health={health}
          illness={illness}
          who={personOf(illness.memberId)}
          courses={courses}
          allCourses={courses}
          logs={logs}
          checks={checks}
          growth={growth}
          kids={children}
          now={now}
          onGive={(medicine, at) => setSheet({ mode: 'give', illnessId: illness.id, medicine, at })}
          onCheck={() => setSheet({ mode: 'check', illnessId: illness.id })}
          onBetter={() => better(illness)}
          onOpenDose={(course, drug, log) => setDose({ course, drug, log })}
          onOpen={() => onOpenIllness(illness)}
        />
      ))}

      {!home && (
        <HistorySection
          t={t}
          members={members}
          memberId={memberId}
          health={health}
          courses={courses}
          logs={logs}
          checks={checks}
          growthKg={(id) => latestWeight(growth, id, children)?.kg ?? null}
          now={now}
          onOpenIllness={onOpenIllness}
        />
      )}

      {!home && <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('guideDisclaimer')}</p>}

      {pasting && (
        <ImportSheet
          t={t}
          members={members}
          userName={userName}
          health={health}
          growth={growth}
          courses={courses}
          logs={logs}
          checks={checks}
          memberId={single}
          onHealthChanged={onHealthChanged}
          onClose={() => setPasting(false)}
        />
      )}
      {sheet?.mode === 'check' && (
        <TempSheet
          t={t}
          members={members}
          userName={userName}
          health={health}
          checks={checks}
          memberId={sheet.memberId ?? health.find((r) => r.id === sheet.illnessId)?.memberId ?? null}
          onHealthChanged={onHealthChanged}
          onClose={closeSheet}
        />
      )}
      {sheet?.mode === 'give' && (
        <CareSheet
          t={t}
          mode={sheet.mode}
          members={members}
          userName={userName}
          health={health}
          growth={growth}
          courses={courses}
          logs={logs}
          memberId={sheet.memberId}
          illnessId={sheet.illnessId}
          medicine={sheet.medicine}
          at={sheet.at}
          onHealthChanged={onHealthChanged}
          onClose={closeSheet}
        />
      )}
      {dose && (
        <DoseSheet
          key={dose.log.id}
          t={t}
          course={dose.course}
          drug={dose.drug}
          logs={logs.filter((l) => l.courseId === dose.course.id)}
          userName={userName}
          log={dose.log}
          onClose={() => setDose(null)}
        />
      )}
    </div>
  );
};
