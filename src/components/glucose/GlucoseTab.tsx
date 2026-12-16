import {
  BOOK_SLOTS,
  type BookDay,
  bookDays,
  type GlucoseLog,
  type GlucoseSlot,
  type GlucoseUnit,
  glucoseLevel,
  glucoseRows,
  METER,
  METER_RECORD_ID,
  showGlucose,
  showReading,
  summarize,
} from '@shared/glucose';
import { clockOf, dayOf } from '@shared/medicine';
import type { Caregiver, TranslateFn } from '@shared/types';
import { ChevronLeft, Download, Droplet, Plus, Settings2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { exportToCSV } from '../../services/exportService';
import { dayTitle, fill, timeLabel } from '../medicine/format';
import { Skeleton } from '../Skeleton';
import { Avatar } from '../shell/Avatar';
import { Badge, Button, Card, EmptyState, Modal, Section, Segmented, StatTile } from '../UI';
import { GlucoseSheet } from './GlucoseSheet';
import { LEVEL_CELL, LEVEL_DOT, LEVEL_TEXT } from './level';

const UNIT_KEY = 'glucose_unit';
const readUnit = (): GlucoseUnit => {
  try {
    return localStorage.getItem(UNIT_KEY) === 'mmol' ? 'mmol' : 'mgdl';
  } catch {
    return 'mgdl';
  }
};
const daysBefore = (today: string, n: number) => dayOf(new Date(new Date(`${today}T12:00:00+07:00`).getTime() - n * 86_400_000));
const PERIODS = [7, 30, 90] as const;
type Period = (typeof PERIODS)[number];
/** The log book's meal headings over its columns, like the paper book. */
const MEALS: { key: string; slots: GlucoseSlot[] }[] = [
  { key: 'gluMeal_breakfast', slots: ['fasting', 'afterBreakfast'] },
  { key: 'gluMeal_lunch', slots: ['beforeLunch', 'afterLunch'] },
  { key: 'gluMeal_dinner', slots: ['beforeDinner', 'afterDinner'] },
  { key: 'gluMeal_night', slots: ['bedtime'] },
];

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  /** The member picked at the top of Health ('all' for the whole family). */
  memberId: string;
  userName: string;
  /** Changes when the new-reading form should open (from the Add sheet). */
  addRequest?: number;
}

type SheetState = { editing?: GlucoseLog; start?: { memberId?: string | null; day?: string; slot?: GlucoseSlot } } | null;

/**
 * Blood sugar for everyone in the family: a card per person with their last reading, and for one person their averages, a chart with
 * the normal range shaded, and the log book laid out like the paper one (a row per day, a column per moment), each reading coloured.
 */
export const GlucoseTab: React.FC<Props> = ({ t, members, memberId, userName, addRequest = 0 }) => {
  const { data, isLoading } = useRecords(['glucoseLog', 'glucoseMeter']);
  const logs = data?.glucoseLog ?? [];
  const meterIds = data?.glucoseMeter?.find((m) => m.id === METER_RECORD_ID)?.userIds ?? {};
  const [meterOpen, setMeterOpen] = useState(false);
  const [unit, setUnitState] = useState<GlucoseUnit>(readUnit);
  const setUnit = (u: GlucoseUnit) => {
    setUnitState(u);
    try {
      localStorage.setItem(UNIT_KEY, u);
    } catch {
      // Private mode: the choice lasts until the app is closed.
    }
  };
  const [focus, setFocus] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(() => (addRequest ? { start: {} } : null));
  // Each new request opens the form once (changing the person afterwards does not reopen it).
  const handled = useRef(addRequest);
  useEffect(() => {
    if (!addRequest || handled.current === addRequest) return;
    handled.current = addRequest;
    setSheet({ start: { memberId: memberId !== 'all' ? memberId : null } });
  }, [addRequest, memberId]);
  const personId = memberId !== 'all' ? memberId : focus;
  const person = members.find((m) => m.id === personId);
  const today = dayOf(new Date());
  const u = t(`gluUnit_${unit}`);

  const sheetEl = sheet && (
    <GlucoseSheet
      t={t}
      members={members}
      userName={userName}
      unit={unit}
      onUnit={setUnit}
      editing={sheet.editing}
      start={sheet.start}
      meterIds={meterIds}
      onClose={() => setSheet(null)}
    />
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
          {t('gluAdd')}
        </Button>
        <Section title={t('gluFamily')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {members.map((m) => (
              <PersonCard
                key={m.id}
                t={t}
                member={m}
                logs={logs.filter((l) => l.memberId === m.id)}
                unit={unit}
                today={today}
                meterId={meterIds[m.id]}
                onOpen={() => setFocus(m.id)}
                onAdd={() => setSheet({ start: { memberId: m.id } })}
              />
            ))}
          </div>
        </Section>
        <MeterCard t={t} onEdit={() => setMeterOpen(true)} />
        <p className="px-1 text-caption text-slate-500 dark:text-slate-400">{t('gluDisclaimer')}</p>
        {sheetEl}
        {meterOpen && <MeterSheet t={t} members={members} ids={meterIds} onClose={() => setMeterOpen(false)} />}
      </div>
    );

  return (
    <>
      <PersonView
        t={t}
        person={person}
        logs={logs.filter((l) => l.memberId === person.id)}
        unit={unit}
        unitLabel={u}
        today={today}
        nameOf={(id) => members.find((m) => m.id === id)?.name ?? ''}
        onBack={memberId === 'all' ? () => setFocus(null) : undefined}
        onAdd={(start) => setSheet({ start: { memberId: person.id, ...start } })}
        onEdit={(log) => setSheet({ editing: log })}
      />
      {sheetEl}
    </>
  );
};

/** The last reading, as "99 mg/dL" coloured, with its moment and time. */
const LastReading: React.FC<{ t: TranslateFn; log: GlucoseLog; unit: GlucoseUnit; today: string; big?: boolean }> = ({ t, log, unit, today, big }) => {
  const level = glucoseLevel(log.mgdl, log.slot);
  return (
    <div>
      <p className={`${big ? 'text-[52px]' : 'text-large-title'} font-bold leading-none tabular-nums ${LEVEL_TEXT[level]}`}>
        {showReading(log, unit)}
        {!log.beyond && <span className="ml-1.5 text-footnote font-medium text-slate-500 dark:text-slate-400">{t(`gluUnit_${unit}`)}</span>}
      </p>
      <p className={`mt-1.5 text-footnote font-semibold ${LEVEL_TEXT[level]}`}>{t(`gluLevel_${level}`)}</p>
      <p className="text-footnote text-slate-500 dark:text-slate-400">
        {t(`gluSlot_${log.slot}`)} · {dayTitle(t, log.day, today)} {timeLabel(t, clockOf(new Date(log.at)))}
      </p>
    </div>
  );
};

const PersonCard: React.FC<{
  t: TranslateFn;
  member: Caregiver;
  logs: GlucoseLog[];
  unit: GlucoseUnit;
  today: string;
  meterId?: number;
  onOpen: () => void;
  onAdd: () => void;
}> = ({ t, member, logs, unit, today, meterId, onOpen, onAdd }) => {
  const last = [...logs].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  const week = summarize(logs, daysBefore(today, 6));
  return (
    <Card onClick={logs.length ? onOpen : onAdd}>
      <div className="flex items-start gap-3">
        <Avatar name={member.name} src={member.photoUrl} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-headline text-slate-900 dark:text-white">{member.name}</p>
            {meterId != null && <Badge color="gray">{fill(t('gluMeterId'), { n: meterId })}</Badge>}
          </div>
          {last ? (
            <div className="mt-2">
              <LastReading t={t} log={last} unit={unit} today={today} />
              {week.count > 1 && week.average != null && (
                <p className="mt-2 text-caption text-slate-500 dark:text-slate-400">
                  {fill(t('gluWeekLine'), { avg: showGlucose(week.average, unit), n: week.count, pct: week.inRange ?? 0 })}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t('gluNoneYet')}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onAdd}
          aria-label={`${t('gluAdd')}: ${member.name}`}
          className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition active:scale-95 dark:bg-primary/20"
        >
          <Plus size={20} aria-hidden="true" />
        </button>
      </div>
    </Card>
  );
};

const PersonView: React.FC<{
  t: TranslateFn;
  person: Caregiver;
  logs: GlucoseLog[];
  unit: GlucoseUnit;
  unitLabel: string;
  today: string;
  nameOf: (id: string) => string;
  onBack?: () => void;
  onAdd: (start?: { day?: string; slot?: GlucoseSlot }) => void;
  onEdit: (log: GlucoseLog) => void;
}> = ({ t, person, logs, unit, unitLabel, today, nameOf, onBack, onAdd, onEdit }) => {
  const [period, setPeriod] = useState<Period>(30);
  const from = daysBefore(today, period - 1);
  const stats = useMemo(() => summarize(logs, from), [logs, from]);
  const last = useMemo(() => [...logs].sort((a, b) => a.at.localeCompare(b.at)).at(-1), [logs]);
  const inPeriod = useMemo(() => logs.filter((l) => l.day >= from), [logs, from]);
  const [shown, setShown] = useState(14);
  const days = useMemo(() => {
    const list = bookDays(inPeriod);
    // Today is always the first row, so its empty cells can be filled in.
    return list[0]?.day === today ? list : [{ day: today, slots: {} }, ...list];
  }, [inPeriod, today]);
  const value = (n: number | null) => (n == null ? '—' : showGlucose(n, unit));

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
            {last ? (
              <div className="mt-2">
                <LastReading t={t} log={last} unit={unit} today={today} big />
              </div>
            ) : (
              <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t('gluNoneYet')}</p>
            )}
          </div>
        </div>
        <Button className="mt-4 w-full" icon={<Plus size={18} />} onClick={() => onAdd()}>
          {t('gluAdd')}
        </Button>
      </Card>

      {logs.length === 0 ? (
        <EmptyState icon={<Droplet />} title={t('gluEmptyTitle')} message={t('gluEmptyMessage')} />
      ) : (
        <>
          <Segmented
            value={String(period) as `${Period}`}
            onChange={(v) => setPeriod(Number(v) as Period)}
            options={PERIODS.map((p) => ({ value: String(p) as `${Period}`, label: fill(t('gluDays'), { n: p }) }))}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <StatTile label={fill(t('gluAverage'), { unit: unitLabel })} value={value(stats.average)} hint={fill(t('gluReadings'), { n: stats.count })} />
            <StatTile label={t('gluInRange')} value={stats.inRange == null ? '—' : `${stats.inRange}%`} hint={lowHigh(t, stats)} />
            <StatTile label={t('gluFastingAvg')} value={value(stats.fastingAverage)} hint={t('gluFastingHint')} />
            <StatTile label={t('gluAfterAvg')} value={value(stats.afterAverage)} hint={t('gluAfterHint')} />
          </div>

          {inPeriod.length > 1 && (
            <Card>
              <p className="mb-2 text-headline text-slate-900 dark:text-white">{t('gluTrend')}</p>
              <TrendChart t={t} logs={inPeriod} from={from} today={today} unit={unit} />
            </Card>
          )}

          <Section
            title={t('gluBook')}
            action={
              <Button
                variant="ghost"
                size="sm"
                icon={<Download size={16} />}
                onClick={() =>
                  exportToCSV(
                    glucoseRows(logs, nameOf, (s) => t(`gluSlot_${s}`)),
                    `glucose-${person.name.replace(/\s+/g, '-').toLowerCase()}-${today}`,
                  )
                }
              >
                {t('gluExport')}
              </Button>
            }
          >
            <LogBook t={t} days={days.slice(0, shown)} unit={unit} today={today} onAdd={onAdd} onEdit={onEdit} />
            {days.length > shown && (
              <Button variant="ghost" className="mt-2 w-full" onClick={() => setShown((n) => n + 14)}>
                {t('gluShowMore')}
              </Button>
            )}
          </Section>
        </>
      )}
      <p className="px-1 text-caption text-slate-500 dark:text-slate-400">{t('gluDisclaimer')}</p>
    </div>
  );
};

const lowHigh = (t: TranslateFn, s: { lows: number; elevated: number; highs: number }) => {
  const parts = [
    s.lows ? fill(t('gluLows'), { n: s.lows }) : '',
    s.elevated ? fill(t('gluElevatedN'), { n: s.elevated }) : '',
    s.highs ? fill(t('gluHighs'), { n: s.highs }) : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('gluNoLowHigh');
};

/** The paper log book: a row per day, the meal headings over the columns, each reading a coloured cell to open; an empty cell adds one. */
const LogBook: React.FC<{
  t: TranslateFn;
  days: BookDay[];
  unit: GlucoseUnit;
  today: string;
  onAdd: (start: { day: string; slot: GlucoseSlot }) => void;
  onEdit: (log: GlucoseLog) => void;
}> = ({ t, days, unit, today, onAdd, onEdit }) => {
  const hasOther = days.some((d) => d.slots.other?.length);
  const cols: GlucoseSlot[] = hasOther ? [...BOOK_SLOTS, 'other'] : [...BOOK_SLOTS];
  return (
    <div className="glass-panel overflow-x-auto rounded-2xl">
      <table className={`w-full table-fixed border-collapse text-center ${hasOther ? 'min-w-[400px]' : ''}`}>
        <caption className="sr-only">{t('gluBook')}</caption>
        <thead>
          <tr className="text-caption font-semibold uppercase tracking-wide text-primary">
            <th rowSpan={2} scope="col" className="sticky left-0 z-10 w-[68px] bg-white/90 py-2 pr-1 pl-3 text-left backdrop-blur dark:bg-slate-900/90">
              {t('date')}
            </th>
            {MEALS.map((m) => (
              <th
                key={m.key}
                colSpan={m.slots.length}
                scope="colgroup"
                className="truncate border-b border-slate-100 px-0.5 pt-2 pb-1 text-[10px] dark:border-white/[0.06]"
              >
                {t(m.key)}
              </th>
            ))}
            {hasOther && <th rowSpan={2} scope="col" className="px-2 py-2" />}
          </tr>
          <tr className="text-[10px] leading-tight text-slate-500 dark:text-slate-400">
            {BOOK_SLOTS.map((s) => (
              <th key={s} scope="col" className="px-0.5 pt-1 pb-2 font-medium break-words">
                {t(`gluCol_${s}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
          {days.map((d) => (
            <tr key={d.day}>
              <th
                scope="row"
                className="sticky left-0 z-10 bg-white/90 py-2 pr-1 pl-3 text-left text-caption font-medium leading-tight text-slate-700 backdrop-blur dark:bg-slate-900/90 dark:text-slate-200"
              >
                {dayTitle(t, d.day, today)}
              </th>
              {cols.map((s) => {
                const here = d.slots[s] ?? [];
                return (
                  <td key={s} className="px-0.5 py-1.5 align-top">
                    <div className="flex flex-col items-center gap-1">
                      {here.map((l) => (
                        <Cell key={l.id} t={t} log={l} unit={unit} onClick={() => onEdit(l)} />
                      ))}
                      {!here.length && s !== 'other' && (
                        <button
                          type="button"
                          onClick={() => onAdd({ day: d.day, slot: s })}
                          aria-label={`${t('gluAdd')}: ${t(`gluSlot_${s}`)}, ${dayTitle(t, d.day, today)}`}
                          className="h-10 w-full rounded-lg border border-dashed border-slate-200 text-slate-300 transition hover:border-primary/40 hover:text-primary active:scale-95 dark:border-white/10 dark:text-white/20"
                        >
                          <Plus size={14} className="mx-auto" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Cell: React.FC<{ t: TranslateFn; log: GlucoseLog; unit: GlucoseUnit; onClick: () => void }> = ({ t, log, unit, onClick }) => {
  const level = glucoseLevel(log.mgdl, log.slot);
  const extra = [log.insulin != null ? fill(t('gluUnitsShort'), { n: log.insulin }) : '', log.carbs != null ? `${log.carbs}g` : ''].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      onClick={onClick}
      title={log.note ?? undefined}
      aria-label={`${log.beyond ? showReading(log, unit) : `${showGlucose(log.mgdl, unit)} ${t(`gluUnit_${unit}`)}`}, ${t(`gluLevel_${level}`)}, ${timeLabel(t, clockOf(new Date(log.at)))}${log.note ? `, ${log.note}` : ''}`}
      className={`relative flex h-10 w-full flex-col items-center justify-center rounded-lg px-0.5 transition active:scale-95 ${LEVEL_CELL[level]}`}
    >
      <span className="block text-subhead font-bold tabular-nums leading-tight">{showReading(log, unit)}</span>
      {extra && <span className="block max-w-full truncate text-[9px] leading-tight opacity-80 tabular-nums">{extra}</span>}
      {log.note && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-current opacity-60" aria-hidden="true" />}
    </button>
  );
};

/** Readings over the period as dots on a time line, coloured by level, over the normal range (70–140 mg/dL) shaded green. */
const TrendChart: React.FC<{ t: TranslateFn; logs: GlucoseLog[]; from: string; today: string; unit: GlucoseUnit }> = ({ t, logs, from, today, unit }) => {
  const W = 320;
  const H = 150;
  const pad = { l: 30, r: 8, t: 8, b: 20 };
  const start = new Date(`${from}T00:00:00+07:00`).getTime();
  const end = new Date(`${today}T23:59:59+07:00`).getTime();
  const top = Math.max(220, ...logs.map((l) => l.mgdl + 20));
  const bottom = Math.min(40, ...logs.map((l) => l.mgdl - 10));
  const x = (ms: number) => pad.l + ((ms - start) / (end - start)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - bottom) / (top - bottom)) * (H - pad.t - pad.b);
  const sorted = [...logs].sort((a, b) => a.at.localeCompare(b.at));
  const fasting = sorted.filter((l) => l.slot === 'fasting');
  const ticks = [70, 140, 200].filter((v) => v > bottom && v < top);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={fill(t('gluChartLabel'), { n: logs.length })}>
        <rect x={pad.l} width={W - pad.l - pad.r} y={y(140)} height={y(70) - y(140)} className="fill-green-500/10" />
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="stroke-slate-200 dark:stroke-white/10" strokeDasharray="3 3" />
            <text x={pad.l - 4} y={y(v) + 3} textAnchor="end" className="fill-slate-400 text-[9px] tabular-nums">
              {showGlucose(v, unit)}
            </text>
          </g>
        ))}
        {fasting.length > 1 && (
          <polyline points={fasting.map((l) => `${x(Date.parse(l.at))},${y(l.mgdl)}`).join(' ')} fill="none" className="stroke-primary/50" strokeWidth={1.5} />
        )}
        {sorted.map((l) => (
          <circle key={l.id} cx={x(Date.parse(l.at))} cy={y(l.mgdl)} r={3.5} fill={LEVEL_DOT[glucoseLevel(l.mgdl, l.slot)]} />
        ))}
        <text x={pad.l} y={H - 4} className="fill-slate-400 text-[9px]">
          {dayTitle(t, from, today)}
        </text>
        <text x={W - pad.r} y={H - 4} textAnchor="end" className="fill-slate-400 text-[9px]">
          {t('today')}
        </text>
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-caption text-slate-500 dark:text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-4 rounded-sm bg-green-500/20" aria-hidden="true" />
          {t('gluNormalBand')}
        </span>
        {fasting.length > 1 && (
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 bg-primary/50" aria-hidden="true" />
            {t('gluFastingLine')}
          </span>
        )}
      </figcaption>
    </figure>
  );
};

/** The family's meter, as printed on its box, and a way to say whose user ID is whose. */
const MeterCard: React.FC<{ t: TranslateFn; onEdit: () => void }> = ({ t, onEdit }) => (
  <Section
    title={t('gluMeter')}
    action={
      <Button variant="ghost" size="sm" icon={<Settings2 size={16} />} onClick={onEdit}>
        {t('gluMeterIds')}
      </Button>
    }
  >
    <Card>
      <p className="text-headline text-slate-900 dark:text-white">{METER.name}</p>
      <p className="text-footnote text-slate-500 dark:text-slate-400">
        {METER.maker} · REF {METER.ref}
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-footnote text-slate-700 dark:text-slate-300">
        <li>{fill(t('gluMeterSeconds'), { n: METER.seconds })}</li>
        <li>{fill(t('gluMeterBlood'), { n: METER.bloodUl })}</li>
        <li>{fill(t('gluMeterMemory'), { n: METER.memory })}</li>
        <li>{fill(t('gluMeterUsers'), { n: METER.userIds })}</li>
      </ul>
      <p className="mt-3 text-caption text-slate-500 dark:text-slate-400">{t('gluMeterTips')}</p>
    </Card>
  </Section>
);

/** Which user ID on the meter each person uses (1–100), shared with the whole family. */
const MeterSheet: React.FC<{ t: TranslateFn; members: Caregiver[]; ids: Record<string, number>; onClose: () => void }> = ({ t, members, ids, onClose }) => {
  const actions = useRecordActions();
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(members.map((m, i) => [m.id, String(ids[m.id] ?? (Object.keys(ids).length ? '' : i + 1))])),
  );
  const parsed = Object.entries(draft).filter(([, v]) => v.trim() !== '');
  const bad = parsed.some(([, v]) => !/^\d{1,3}$/.test(v.trim()) || Number(v) < 1 || Number(v) > METER.userIds);
  const numbers = parsed.map(([, v]) => Number(v));
  const twice = new Set(numbers).size !== numbers.length;
  const save = () => {
    if (bad || twice) return;
    actions.save('glucoseMeter', { id: METER_RECORD_ID, model: METER.name, userIds: Object.fromEntries(parsed.map(([k, v]) => [k, Number(v)])) });
    onClose();
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('gluMeterIds')}
      footer={
        <Button className="w-full" size="lg" disabled={bad || twice} onClick={save}>
          {t('save')}
        </Button>
      }
    >
      <p className="mb-4 text-footnote text-slate-600 dark:text-slate-300">{fill(t('gluMeterIdsHelp'), { n: METER.userIds })}</p>
      <div className="space-y-2">
        {members.map((m) => (
          <label key={m.id} className="flex items-center gap-3">
            <Avatar name={m.name} src={m.photoUrl} size={32} />
            <span className="min-w-0 flex-1 truncate text-body text-slate-900 dark:text-white">{m.name}</span>
            <span className="text-footnote text-slate-500 dark:text-slate-400">ID</span>
            <input
              inputMode="numeric"
              aria-label={`${m.name}: ${t('gluMeterIds')}`}
              value={draft[m.id] ?? ''}
              onChange={(e) => setDraft((d) => ({ ...d, [m.id]: e.target.value.replace(/\D/g, '').slice(0, 3) }))}
              className="w-16 rounded-xl border border-slate-200 bg-white px-2 py-2 text-center text-body tabular-nums text-slate-900 dark:border-white/10 dark:bg-white/[0.06] dark:text-white"
            />
          </label>
        ))}
      </div>
      {(bad || twice) && (
        <p className="mt-3 text-footnote text-red-600 dark:text-red-400">{twice ? t('gluMeterIdTwice') : fill(t('gluMeterIdRange'), { n: METER.userIds })}</p>
      )}
    </Modal>
  );
};
