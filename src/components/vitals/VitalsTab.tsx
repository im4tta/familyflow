import { clockOf, dayOf } from '@shared/medicine';
import type { MedicalCard } from '@shared/records';
import type { Caregiver, TranslateFn } from '@shared/types';
import { bmiLevel, bmiOf, bpLevel, latestWith, pulseLevel, summarizeVitals, type VitalLog, vitalRows, waistLevel } from '@shared/vitals';
import { ChevronLeft, Download, HeartPulse, Plus } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRecords } from '../../hooks/useRecords';
import { exportToCSV } from '../../services/exportService';
import { dayTitle, fill, timeLabel } from '../medicine/format';
import { Skeleton } from '../Skeleton';
import { Avatar } from '../shell/Avatar';
import { Button, Card, EmptyState, List, ListRow, Section, Segmented, StatTile } from '../UI';
import { BMI_TONE, BP_TONE, PULSE_TONE, TONE_DOT, TONE_SOFT, TONE_TEXT, WAIST_TONE } from './tone';
import { VitalSheet, vitalSummary } from './VitalSheet';

const daysBefore = (today: string, n: number) => dayOf(new Date(new Date(`${today}T12:00:00+07:00`).getTime() - n * 86_400_000));
const PERIODS = [30, 90, 365] as const;
type Period = (typeof PERIODS)[number];

interface Props {
  t: TranslateFn;
  /** The grown-ups (a child's weight and height are on the growth chart). */
  members: Caregiver[];
  /** The member picked at the top of Health ('all' for the whole family). */
  memberId: string;
  userName: string;
  /** Changes when the new-reading form should open (from the Add sheet). */
  addRequest?: number;
}

type SheetState = { editing?: VitalLog; start?: { memberId?: string | null } } | null;

/**
 * Blood pressure, pulse, weight and waist for the grown-ups: a card per person with their last numbers, each coloured, and for one
 * person the averages, a blood pressure chart with the normal range shaded, the weight over time and every reading.
 */
export const VitalsTab: React.FC<Props> = ({ t, members, memberId, userName, addRequest = 0 }) => {
  const { data, isLoading } = useRecords(['vitalLog', 'medicalCard']);
  const logs = data?.vitalLog ?? [];
  const cards = data?.medicalCard ?? [];
  const [focus, setFocus] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(() => (addRequest ? { start: {} } : null));
  const handled = useRef(addRequest);
  useEffect(() => {
    if (!addRequest || handled.current === addRequest) return;
    handled.current = addRequest;
    setSheet({ start: { memberId: memberId !== 'all' ? memberId : null } });
  }, [addRequest, memberId]);
  const personId = memberId !== 'all' ? memberId : focus;
  const person = members.find((m) => m.id === personId);
  const today = dayOf(new Date());

  const sheetEl = sheet && (
    <VitalSheet t={t} members={members} cards={cards} userName={userName} editing={sheet.editing} start={sheet.start} onClose={() => setSheet(null)} />
  );

  if (isLoading)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-32 w-full !rounded-3xl" />
        <Skeleton className="h-48 w-full !rounded-3xl" />
      </div>
    );

  if (!person)
    return (
      <div className="space-y-4">
        <Button className="w-full" size="lg" icon={<Plus size={20} />} onClick={() => setSheet({ start: {} })}>
          {t('vitAdd')}
        </Button>
        <Section title={t('gluFamily')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {members.map((m) => {
              const mine = logs.filter((l) => l.memberId === m.id);
              return (
                <PersonCard
                  key={m.id}
                  t={t}
                  member={m}
                  logs={mine}
                  card={cards.find((c) => c.memberId === m.id)}
                  today={today}
                  onOpen={() => (mine.length ? setFocus(m.id) : setSheet({ start: { memberId: m.id } }))}
                  onAdd={() => setSheet({ start: { memberId: m.id } })}
                />
              );
            })}
          </div>
        </Section>
        <p className="px-1 text-caption text-slate-500 dark:text-slate-400">{t('vitDisclaimer')}</p>
        {sheetEl}
      </div>
    );

  return (
    <>
      <PersonView
        t={t}
        person={person}
        logs={logs.filter((l) => l.memberId === person.id)}
        card={cards.find((c) => c.memberId === person.id)}
        today={today}
        onBack={memberId === 'all' ? () => setFocus(null) : undefined}
        onAdd={() => setSheet({ start: { memberId: person.id } })}
        onEdit={(log) => setSheet({ editing: log })}
      />
      {sheetEl}
    </>
  );
};

/** The newest numbers, each coloured: blood pressure, pulse, weight with the BMI, waist. */
const Latest: React.FC<{ t: TranslateFn; logs: VitalLog[]; card?: MedicalCard; today: string; big?: boolean }> = ({ t, logs, card, today, big }) => {
  const bp = latestWith(logs, 'systolic');
  const pulse = latestWith(logs, 'pulse');
  const weight = latestWith(logs, 'weightKg');
  const waist = latestWith(logs, 'waistCm');
  const level = bp?.systolic != null && bp.diastolic != null ? bpLevel(bp.systolic, bp.diastolic) : null;
  const bmi = weight?.weightKg != null && card?.heightCm ? bmiOf(weight.weightKg, card.heightCm) : null;
  const chip = (key: string, label: string, tone: keyof typeof TONE_SOFT) => (
    <span key={key} className={`inline-flex h-7 items-center rounded-full px-2.5 text-caption font-semibold tabular-nums ${TONE_SOFT[tone]}`}>
      {label}
    </span>
  );
  return (
    <div>
      {bp && level ? (
        <>
          <p className={`${big ? 'text-[48px]' : 'text-large-title'} font-bold leading-none tabular-nums ${TONE_TEXT[BP_TONE[level]]}`}>
            {bp.systolic}/{bp.diastolic}
            <span className="ml-1.5 text-footnote font-medium text-slate-500 dark:text-slate-400">mmHg</span>
          </p>
          <p className={`mt-1.5 text-footnote font-semibold ${TONE_TEXT[BP_TONE[level]]}`}>
            {t(`vitBp_${level}`)}
            <span className="font-normal text-slate-500 dark:text-slate-400"> · {dayTitle(t, bp.day, today)}</span>
          </p>
        </>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {pulse?.pulse != null && chip('pulse', `♥ ${pulse.pulse}${t('vitPerMin')}`, PULSE_TONE[pulseLevel(pulse.pulse)])}
        {weight?.weightKg != null &&
          chip(
            'weight',
            bmi != null ? `${weight.weightKg} kg · ${t('vitBmi')} ${bmi}` : `${weight.weightKg} kg`,
            bmi != null ? BMI_TONE[bmiLevel(bmi)] : 'good',
          )}
        {waist?.waistCm != null && chip('waist', `${t('vitWaist')} ${waist.waistCm} cm`, WAIST_TONE[waistLevel(waist.waistCm, card?.sex)])}
      </div>
    </div>
  );
};

const PersonCard: React.FC<{
  t: TranslateFn;
  member: Caregiver;
  logs: VitalLog[];
  card?: MedicalCard;
  today: string;
  onOpen: () => void;
  onAdd: () => void;
}> = ({ t, member, logs, card, today, onOpen, onAdd }) => (
  <Card onClick={onOpen}>
    <div className="flex items-start gap-3">
      <Avatar name={member.name} src={member.photoUrl} size={40} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-headline text-slate-900 dark:text-white">{member.name}</p>
        {logs.length ? (
          <div className="mt-2">
            <Latest t={t} logs={logs} card={card} today={today} />
          </div>
        ) : (
          <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t('vitNoneYet')}</p>
        )}
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAdd();
        }}
        aria-label={`${t('vitAdd')}: ${member.name}`}
        className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition active:scale-95 dark:bg-primary/20"
      >
        <Plus size={20} aria-hidden="true" />
      </button>
    </div>
  </Card>
);

const PersonView: React.FC<{
  t: TranslateFn;
  person: Caregiver;
  logs: VitalLog[];
  card?: MedicalCard;
  today: string;
  onBack?: () => void;
  onAdd: () => void;
  onEdit: (log: VitalLog) => void;
}> = ({ t, person, logs, card, today, onBack, onAdd, onEdit }) => {
  const [period, setPeriod] = useState<Period>(90);
  const [shown, setShown] = useState(20);
  const from = daysBefore(today, period - 1);
  const inPeriod = useMemo(() => logs.filter((l) => l.day >= from).sort((a, b) => a.at.localeCompare(b.at)), [logs, from]);
  const stats = useMemo(() => summarizeVitals(logs, from), [logs, from]);
  const newestFirst = useMemo(() => [...logs].sort((a, b) => b.at.localeCompare(a.at)), [logs]);
  const bpPoints = inPeriod.filter((l) => l.systolic != null && l.diastolic != null);
  const weightPoints = inPeriod.filter((l) => l.weightKg != null);
  const change = stats.weightChange;

  return (
    <div className="space-y-5">
      <Card>
        {onBack && (
          <button type="button" onClick={onBack} className="-ml-1 mb-2 flex items-center gap-0.5 text-subhead font-medium text-primary">
            <ChevronLeft size={18} aria-hidden="true" />
            {t('gluFamily')}
          </button>
        )}
        <div className="flex items-start gap-3">
          <Avatar name={person.name} src={person.photoUrl} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-headline text-slate-900 dark:text-white">{person.name}</p>
            {logs.length ? (
              <div className="mt-2">
                <Latest t={t} logs={logs} card={card} today={today} big />
              </div>
            ) : (
              <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t('vitNoneYet')}</p>
            )}
          </div>
        </div>
        <Button className="mt-4 w-full" icon={<Plus size={18} />} onClick={onAdd}>
          {t('vitAdd')}
        </Button>
      </Card>

      {logs.length === 0 ? (
        <EmptyState icon={<HeartPulse />} title={t('vitEmptyTitle')} message={t('vitEmptyMessage')} />
      ) : (
        <>
          <Segmented
            value={String(period) as `${Period}`}
            onChange={(v) => setPeriod(Number(v) as Period)}
            options={PERIODS.map((p) => ({ value: String(p) as `${Period}`, label: fill(t('gluDays'), { n: p }) }))}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <StatTile
              label={t('vitAvgBp')}
              value={stats.bpAverage ? `${stats.bpAverage.systolic}/${stats.bpAverage.diastolic}` : '—'}
              hint={fill(t('gluReadings'), { n: stats.bpCount })}
            />
            <StatTile
              label={t('vitInRange')}
              value={stats.bpNormal == null ? '—' : `${stats.bpNormal}%`}
              hint={stats.bpHigh ? fill(t('vitHighN'), { n: stats.bpHigh }) : t('vitNoHigh')}
            />
            <StatTile label={t('vitAvgPulse')} value={stats.pulseAverage == null ? '—' : `${stats.pulseAverage}${t('vitPerMin')}`} />
            <StatTile
              label={t('vitWeightChange')}
              value={change == null ? (stats.weightLast != null ? `${stats.weightLast} kg` : '—') : `${change > 0 ? '+' : ''}${change} kg`}
              hint={weightPoints[0] && change != null ? fill(t('vitSince'), { date: dayTitle(t, weightPoints[0].day, today) }) : undefined}
            />
          </div>

          {bpPoints.length > 1 && (
            <Card>
              <p className="mb-2 text-headline text-slate-900 dark:text-white">{t('vitBp')}</p>
              <BpChart t={t} logs={bpPoints} from={from} today={today} />
            </Card>
          )}
          {weightPoints.length > 1 && (
            <Card>
              <p className="mb-2 text-headline text-slate-900 dark:text-white">{t('vitWeight')}</p>
              <WeightChart t={t} logs={weightPoints} from={from} today={today} heightCm={card?.heightCm} />
            </Card>
          )}

          <Section
            title={t('vitHistory')}
            action={
              <Button
                variant="ghost"
                size="sm"
                icon={<Download size={16} />}
                onClick={() =>
                  exportToCSV(
                    vitalRows(logs, () => person.name, card?.heightCm),
                    `vitals-${person.name.replace(/\s+/g, '-').toLowerCase()}-${today}`,
                  )
                }
              >
                {t('gluExport')}
              </Button>
            }
          >
            <List>
              {newestFirst.slice(0, shown).map((l) => {
                const level = l.systolic != null && l.diastolic != null ? bpLevel(l.systolic, l.diastolic) : null;
                return (
                  <ListRow
                    key={l.id}
                    onClick={() => onEdit(l)}
                    leading={
                      <span
                        className="mt-1 inline-block size-2.5 shrink-0 rounded-full"
                        style={{ background: level ? TONE_DOT[BP_TONE[level]] : '#94A3B8' }}
                        aria-hidden="true"
                      />
                    }
                    title={<span className="tabular-nums">{vitalSummary(t, l)}</span>}
                    subtitle={[`${dayTitle(t, l.day, today)} ${timeLabel(t, clockOf(new Date(l.at)))}`, level ? t(`vitBp_${level}`) : '', l.note ?? '']
                      .filter(Boolean)
                      .join(' · ')}
                  />
                );
              })}
            </List>
            {newestFirst.length > shown && (
              <Button variant="ghost" className="mt-2 w-full" onClick={() => setShown((n) => n + 20)}>
                {t('vitShowMore')}
              </Button>
            )}
          </Section>
        </>
      )}
      <p className="px-1 text-caption text-slate-500 dark:text-slate-400">{t('vitDisclaimer')}</p>
    </div>
  );
};

const W = 320;
const H = 150;
const PAD = { l: 30, r: 8, t: 8, b: 20 };
const xOf = (from: string, today: string) => {
  const start = new Date(`${from}T00:00:00+07:00`).getTime();
  const end = new Date(`${today}T23:59:59+07:00`).getTime();
  return (ms: number) => PAD.l + ((ms - start) / (end - start)) * (W - PAD.l - PAD.r);
};

/** Top and bottom numbers as two lines over the period, each dot coloured by the reading's group, over the normal range shaded. */
const BpChart: React.FC<{ t: TranslateFn; logs: VitalLog[]; from: string; today: string }> = ({ t, logs, from, today }) => {
  const x = xOf(from, today);
  const top = Math.max(170, ...logs.map((l) => (l.systolic ?? 0) + 10));
  const bottom = Math.min(50, ...logs.map((l) => (l.diastolic ?? 200) - 10));
  const y = (v: number) => PAD.t + (1 - (v - bottom) / (top - bottom)) * (H - PAD.t - PAD.b);
  const line = (k: 'systolic' | 'diastolic') => logs.map((l) => `${x(Date.parse(l.at))},${y(l[k] as number)}`).join(' ');
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={fill(t('vitChartLabel'), { n: logs.length })}>
        <rect x={PAD.l} width={W - PAD.l - PAD.r} y={y(120)} height={y(60) - y(120)} className="fill-green-500/10" />
        {[80, 120, 140].map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-slate-200 dark:stroke-white/10" strokeDasharray="3 3" />
            <text x={PAD.l - 4} y={y(v) + 3} textAnchor="end" className="fill-slate-400 text-[9px] tabular-nums">
              {v}
            </text>
          </g>
        ))}
        <polyline points={line('systolic')} fill="none" className="stroke-primary/60" strokeWidth={1.5} />
        <polyline points={line('diastolic')} fill="none" className="stroke-primary/30" strokeWidth={1.5} strokeDasharray="4 3" />
        {logs.map((l) => {
          const fillColour = TONE_DOT[BP_TONE[bpLevel(l.systolic as number, l.diastolic as number)]];
          return (
            <g key={l.id}>
              <circle cx={x(Date.parse(l.at))} cy={y(l.systolic as number)} r={3.5} fill={fillColour} />
              <circle cx={x(Date.parse(l.at))} cy={y(l.diastolic as number)} r={3} fill={fillColour} />
            </g>
          );
        })}
        <text x={PAD.l} y={H - 4} className="fill-slate-400 text-[9px]">
          {dayTitle(t, from, today)}
        </text>
        <text x={W - PAD.r} y={H - 4} textAnchor="end" className="fill-slate-400 text-[9px]">
          {t('today')}
        </text>
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-caption text-slate-500 dark:text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-4 rounded-sm bg-green-500/20" aria-hidden="true" />
          {t('vitNormalBand')}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-4 bg-primary/60" aria-hidden="true" />
          {t('vitTopLine')}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-primary/40" aria-hidden="true" />
          {t('vitBottomLine')}
        </span>
      </figcaption>
    </figure>
  );
};

/** Weight over the period, with the healthy weight for the person's height shaded when the height is known. */
const WeightChart: React.FC<{ t: TranslateFn; logs: VitalLog[]; from: string; today: string; heightCm?: number | null }> = ({
  t,
  logs,
  from,
  today,
  heightCm,
}) => {
  const x = xOf(from, today);
  const ws = logs.map((l) => l.weightKg as number);
  const band = heightCm ? [18.5, 22.9].map((b) => Math.round(b * (heightCm / 100) ** 2 * 10) / 10) : null;
  const top = Math.ceil(Math.max(...ws, band?.[1] ?? 0) + 2);
  const bottom = Math.floor(Math.min(...ws, band?.[0] ?? Number.POSITIVE_INFINITY) - 2);
  const y = (v: number) => PAD.t + (1 - (v - bottom) / (top - bottom)) * (H - PAD.t - PAD.b);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={fill(t('vitWeightChartLabel'), { n: logs.length })}>
        {band && <rect x={PAD.l} width={W - PAD.l - PAD.r} y={y(band[1])} height={y(band[0]) - y(band[1])} className="fill-green-500/10" />}
        {[bottom + 1, Math.round((top + bottom) / 2), top - 1].map((v) => (
          <text key={v} x={PAD.l - 4} y={y(v) + 3} textAnchor="end" className="fill-slate-400 text-[9px] tabular-nums">
            {v}
          </text>
        ))}
        <polyline
          points={logs.map((l) => `${x(Date.parse(l.at))},${y(l.weightKg as number)}`).join(' ')}
          fill="none"
          className="stroke-primary/60"
          strokeWidth={1.5}
        />
        {logs.map((l) => (
          <circle
            key={l.id}
            cx={x(Date.parse(l.at))}
            cy={y(l.weightKg as number)}
            r={3.5}
            fill={heightCm ? TONE_DOT[BMI_TONE[bmiLevel(bmiOf(l.weightKg as number, heightCm))]] : TONE_DOT.good}
          />
        ))}
        <text x={PAD.l} y={H - 4} className="fill-slate-400 text-[9px]">
          {dayTitle(t, from, today)}
        </text>
        <text x={W - PAD.r} y={H - 4} textAnchor="end" className="fill-slate-400 text-[9px]">
          {t('today')}
        </text>
      </svg>
      {band && heightCm && (
        <figcaption className="mt-1 flex items-center gap-1 text-caption text-slate-500 dark:text-slate-400">
          <span className="inline-block h-2.5 w-4 rounded-sm bg-green-500/20" aria-hidden="true" />
          {fill(t('vitHealthyWeight'), { h: heightCm, lo: Math.round(band[0]), hi: Math.round(band[1]) })}
        </figcaption>
      )}
    </figure>
  );
};
