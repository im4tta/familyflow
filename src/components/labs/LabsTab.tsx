import { flaggedItems, LAB_TESTS, type LabResult, type LabTestKey, showMain, type TestPoint, testHistory, testsTaken } from '@shared/labs';
import type { Caregiver, TranslateFn } from '@shared/types';
import { ChevronLeft, FlaskConical, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRecords } from '../../hooks/useRecords';
import { fill } from '../medicine/format';
import { Skeleton } from '../Skeleton';
import { Avatar } from '../shell/Avatar';
import { Button, Card, EmptyState, List, ListRow, Modal, Section, uiLocale } from '../UI';
import { labLevelKey, labTone, TONE_DOT, TONE_SOFT, TONE_TEXT } from '../vitals/tone';
import { LabSheet } from './LabSheet';

interface Props {
  t: TranslateFn;
  /** The grown-ups. */
  members: Caregiver[];
  /** The member picked at the top of Health ('all' for the whole family). */
  memberId: string;
  userName: string;
  /** Changes when the new-result form should open (from the Add sheet). */
  addRequest?: number;
}

/** A lab day with its year ("Nov 10, 2025"): tests are often a year apart. */
const labDay = (iso: string) =>
  new Intl.DateTimeFormat(uiLocale(), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Phnom_Penh' }).format(
    new Date(`${iso}T12:00:00+07:00`),
  );

type SheetState = { editing?: LabResult; start?: { memberId?: string | null } } | null;

/**
 * Lab results for the grown-ups: a card per person with their last test and what was out of range; for one person, each key number
 * with its newest value coloured and how it moved since the test before (tap for its history), then every lab sheet.
 */
export const LabsTab: React.FC<Props> = ({ t, members, memberId, userName, addRequest = 0 }) => {
  const { data, isLoading } = useRecords(['labResult', 'medicalCard']);
  const results = data?.labResult ?? [];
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
  const sexOf = (id: string) => cards.find((c) => c.memberId === id)?.sex;

  const sheetEl = sheet && (
    <LabSheet t={t} members={members} cards={cards} userName={userName} editing={sheet.editing} start={sheet.start} onClose={() => setSheet(null)} />
  );

  if (isLoading)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-32 w-full !rounded-3xl" />
      </div>
    );

  if (!person)
    return (
      <div className="space-y-4">
        <Button className="w-full" size="lg" icon={<Plus size={20} />} onClick={() => setSheet({ start: {} })}>
          {t('labAdd')}
        </Button>
        <Section title={t('gluFamily')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {members.map((m) => {
              const mine = results.filter((r) => r.memberId === m.id).sort((a, b) => b.date.localeCompare(a.date));
              const last = mine[0];
              const flagged = last ? flaggedItems(last, sexOf(m.id)) : [];
              return (
                <Card key={m.id} onClick={() => (last ? setFocus(m.id) : setSheet({ start: { memberId: m.id } }))}>
                  <div className="flex items-start gap-3">
                    <Avatar name={m.name} src={m.photoUrl} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-headline text-slate-900 dark:text-white">{m.name}</p>
                      {last ? (
                        <>
                          <p className="mt-1 text-footnote text-slate-600 dark:text-slate-300">{fill(t('labLast'), { date: labDay(last.date) })}</p>
                          <p className={`mt-1 text-footnote font-semibold ${flagged.length ? TONE_TEXT.bad : TONE_TEXT.good}`}>
                            {flagged.length ? fill(t('labNFlagged'), { n: flagged.length }) : t('labAllNormal')}
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t('labNoneYet')}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSheet({ start: { memberId: m.id } });
                      }}
                      aria-label={`${t('labAdd')}: ${m.name}`}
                      className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition active:scale-95 dark:bg-primary/20"
                    >
                      <Plus size={20} aria-hidden="true" />
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        </Section>
        <p className="px-1 text-caption text-slate-500 dark:text-slate-400">{t('labDisclaimer')}</p>
        {sheetEl}
      </div>
    );

  return (
    <>
      <PersonView
        t={t}
        person={person}
        results={results.filter((r) => r.memberId === person.id)}
        sex={sexOf(person.id)}
        onBack={memberId === 'all' ? () => setFocus(null) : undefined}
        onAdd={() => setSheet({ start: { memberId: person.id } })}
        onEdit={(r) => setSheet({ editing: r })}
      />
      {sheetEl}
    </>
  );
};

const PersonView: React.FC<{
  t: TranslateFn;
  person: Caregiver;
  results: LabResult[];
  sex?: 'male' | 'female' | null;
  onBack?: () => void;
  onAdd: () => void;
  onEdit: (r: LabResult) => void;
}> = ({ t, person, results, sex, onBack, onAdd, onEdit }) => {
  const [open, setOpen] = useState<LabTestKey | null>(null);
  const tests = useMemo(() => testsTaken(results), [results]);
  const sheets = useMemo(() => [...results].sort((a, b) => b.date.localeCompare(a.date)), [results]);

  return (
    <div className="space-y-5">
      <Card>
        {onBack && (
          <button type="button" onClick={onBack} className="-ml-1 mb-2 flex items-center gap-0.5 text-subhead font-medium text-primary">
            <ChevronLeft size={18} aria-hidden="true" />
            {t('gluFamily')}
          </button>
        )}
        <div className="flex items-center gap-3">
          <Avatar name={person.name} src={person.photoUrl} size={44} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-headline text-slate-900 dark:text-white">{person.name}</p>
            <p className="text-footnote text-slate-500 dark:text-slate-400">
              {sheets[0] ? fill(t('labLast'), { date: labDay(sheets[0].date) }) : t('labNoneYet')}
            </p>
          </div>
        </div>
        <Button className="mt-4 w-full" icon={<Plus size={18} />} onClick={onAdd}>
          {t('labAdd')}
        </Button>
      </Card>

      {results.length === 0 ? (
        <EmptyState icon={<FlaskConical />} title={t('labEmptyTitle')} message={t('labEmptyMessage')} />
      ) : (
        <>
          {tests.length > 0 && (
            <Section title={t('labKey')}>
              <List>
                {tests.map((k) => {
                  const points = testHistory(results, k, sex);
                  const last = points.at(-1) as TestPoint;
                  const before = points.at(-2);
                  const tone = labTone(last.judgement);
                  const up = before && last.value > before.value;
                  const down = before && last.value < before.value;
                  return (
                    <ListRow
                      key={k}
                      onClick={() => setOpen(k)}
                      title={t(`labTest_${k}`)}
                      subtitle={[labDay(last.date), before ? fill(t('labBefore'), { value: showMain(k, before.value) }) : ''].filter(Boolean).join(' · ')}
                      trailing={
                        <span className="flex flex-col items-end">
                          <span className={`flex items-center gap-1 text-headline font-bold tabular-nums ${TONE_TEXT[tone]}`}>
                            {up && <TrendingUp size={14} aria-hidden="true" />}
                            {down && <TrendingDown size={14} aria-hidden="true" />}
                            {showMain(k, last.value)}
                          </span>
                          <span className="text-caption text-slate-500 dark:text-slate-400">{LAB_TESTS[k].unit}</span>
                        </span>
                      }
                    />
                  );
                })}
              </List>
            </Section>
          )}

          <Section title={t('labSheets')}>
            <List>
              {sheets.map((r) => {
                const flagged = flaggedItems(r, sex);
                return (
                  <ListRow
                    key={r.id}
                    onClick={() => onEdit(r)}
                    title={`${labDay(r.date)}${r.lab ? ` · ${r.lab}` : ''}`}
                    subtitle={fill(t('labNItems'), { n: r.items.length })}
                    trailing={
                      <span
                        className={`inline-flex h-7 items-center rounded-full px-2.5 text-caption font-semibold ${TONE_SOFT[flagged.length ? 'bad' : 'good']}`}
                      >
                        {flagged.length ? fill(t('labNFlagged'), { n: flagged.length }) : t('labAllNormal')}
                      </span>
                    }
                  />
                );
              })}
            </List>
          </Section>
        </>
      )}
      <p className="px-1 text-caption text-slate-500 dark:text-slate-400">{t('labDisclaimer')}</p>
      {open && <TestHistory t={t} test={open} points={testHistory(results, open, sex)} sex={sex} onClose={() => setOpen(null)} />}
    </div>
  );
};

/** One test over the years: a chart with the usual range and each result, newest first. */
const TestHistory: React.FC<{
  t: TranslateFn;
  test: LabTestKey;
  points: TestPoint[];
  sex?: 'male' | 'female' | null;
  onClose: () => void;
}> = ({ t, test, points, sex, onClose }) => {
  const spec = LAB_TESTS[test];
  const W = 320;
  const H = 140;
  const pad = { l: 34, r: 10, t: 10, b: 20 };
  const vs = points.map((p) => p.value);
  const top = Math.max(...vs) * 1.15;
  const bottom = Math.max(0, Math.min(...vs) * 0.8);
  const span = top - bottom || 1;
  const x = (i: number) => (points.length === 1 ? (W + pad.l - pad.r) / 2 : pad.l + (i / (points.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - (v - bottom) / span) * (H - pad.t - pad.b);
  return (
    <Modal isOpen onClose={onClose} title={t(`labTest_${test}`)}>
      <p className="mb-3 text-footnote text-slate-500 dark:text-slate-400">{fill(t('labUsual'), { range: `${spec.range(sex)} ${spec.unit}` })}</p>
      {points.length > 1 && (
        <svg viewBox={`0 0 ${W} ${H}`} className="mb-3 w-full" role="img" aria-label={fill(t('labChartLabel'), { n: points.length })}>
          {[bottom, (top + bottom) / 2, top].map((v) => (
            <text key={v} x={pad.l - 4} y={y(v) + 3} textAnchor="end" className="fill-slate-400 text-[9px] tabular-nums">
              {showMain(test, v)}
            </text>
          ))}
          <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" className="stroke-primary/50" strokeWidth={1.5} />
          {points.map((p, i) => (
            <circle key={p.resultId} cx={x(i)} cy={y(p.value)} r={4} fill={TONE_DOT[labTone(p.judgement)]} />
          ))}
          <text x={pad.l} y={H - 4} className="fill-slate-400 text-[9px]">
            {points[0].date.slice(0, 7)}
          </text>
          <text x={W - pad.r} y={H - 4} textAnchor="end" className="fill-slate-400 text-[9px]">
            {(points.at(-1) as TestPoint).date.slice(0, 7)}
          </text>
        </svg>
      )}
      <List>
        {[...points].reverse().map((p) => (
          <ListRow
            key={p.resultId}
            title={labDay(p.date)}
            trailing={
              <span className="flex items-center gap-2">
                <span className={`text-headline font-bold tabular-nums ${TONE_TEXT[labTone(p.judgement)]}`}>
                  {showMain(test, p.value)} <span className="text-caption font-normal text-slate-500">{spec.unit}</span>
                </span>
                <span className={`inline-flex h-6 items-center rounded-full px-2 text-caption font-semibold ${TONE_SOFT[labTone(p.judgement)]}`}>
                  {t(labLevelKey(p.judgement))}
                </span>
              </span>
            }
          />
        ))}
      </List>
    </Modal>
  );
};
