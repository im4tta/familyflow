import { type Block, clockOf, type Drug, type DrugStatus, dayOf } from '@shared/medicine';
import type { DraftWarning } from '@shared/medicineParse';
import type { TranslateFn } from '@shared/types';
import { uiLocale } from '../UI';

/** Puts values into the {name} gaps of a translated sentence. */
export const fill = (text: string, vars: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? String(vars[key]) : whole));

/** "7:30 AM" (or the Khmer morning/evening word) for a clock time like "07:30". */
export const timeLabel = (t: TranslateFn, time: string): string => {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${t(h < 12 ? 'medAm' : 'medPm')}`;
};

const shortDay = (d: Date) => new Intl.DateTimeFormat(uiLocale(), { month: 'short', day: 'numeric', timeZone: 'Asia/Phnom_Penh' }).format(d);

/** A day written short ("Nov 7") from YYYY-MM-DD. */
export const dayLabel = (iso: string): string => shortDay(new Date(`${iso}T12:00:00+07:00`));

/** "Today", "Yesterday", or the day written out ("Mon, Nov 2") for YYYY-MM-DD, compared with the Phnom Penh day `today`. */
export const dayTitle = (t: TranslateFn, iso: string, today: string): string => {
  if (iso === today) return t('today');
  if (iso === dayOf(new Date(new Date(`${today}T12:00:00+07:00`).getTime() - 86_400_000))) return t('medYesterday');
  return new Intl.DateTimeFormat(uiLocale(), { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'Asia/Phnom_Penh' }).format(
    new Date(`${iso}T12:00:00+07:00`),
  );
};

/** The time of an instant, with its day when that is not today ("Nov 3, 12:00 AM"). */
export const whenLabel = (t: TranslateFn, at: Date, now: Date): string =>
  dayOf(at) === dayOf(now) ? timeLabel(t, clockOf(at)) : `${shortDay(at)}, ${timeLabel(t, clockOf(at))}`;

/** Why a dose should wait, in a sentence. */
export const reasonText = (t: TranslateFn, block: Block, drug: Drug, drugs: readonly Drug[], now: Date): string => {
  switch (block.kind) {
    case 'gap':
      return fill(t('medReasonGap'), { drug: drug.name, time: whenLabel(t, block.lastAt, now), until: whenLabel(t, block.until, now) });
    case 'pair':
      return fill(t('medReasonPair'), {
        other: drugs.find((d) => d.id === block.otherId)?.name ?? '',
        time: whenLabel(t, block.lastAt, now),
        hours: block.hours,
        until: whenLabel(t, block.until, now),
      });
    case 'max':
      return fill(t('medReasonMax'), { n: block.count, until: whenLabel(t, block.until, now) });
    case 'ended':
      return fill(t('medReasonEnded'), { drug: drug.name });
  }
};

type LineTone = 'ok' | 'wait' | 'due' | 'done' | 'plain';

/** The few short facts shown under a medicine: where it stands and what it is waiting for. */
export const drugLine = (t: TranslateFn, drug: Drug, status: DrugStatus, now: Date): { text: string; tone: LineTone }[] => {
  const parts: { text: string; tone: LineTone }[] = [];
  if (status.ended) return [{ text: drug.kind === 'scheduled' ? t('medAllGiven') : t('medCourseDone'), tone: 'done' }];
  if (drug.kind === 'scheduled') {
    parts.push({ text: fill(t('medDoseOf'), { n: status.given, total: status.total ?? 0 }), tone: 'plain' });
    const next = status.next;
    if (next?.state === 'due') parts.push({ text: t('medDueNow'), tone: 'due' });
    else if (next?.state === 'late') parts.push({ text: fill(t('medLateBy'), { time: whenLabel(t, next.dueAt, now) }), tone: 'due' });
    else if (next) parts.push({ text: fill(t('medNextAt'), { time: whenLabel(t, next.dueAt, now) }), tone: 'ok' });
    return parts;
  }
  if (status.okFrom && status.okFrom.getTime() > now.getTime())
    parts.push({ text: fill(t('medNotBefore'), { time: whenLabel(t, status.okFrom, now) }), tone: 'wait' });
  else parts.push({ text: t('medOkNow'), tone: 'ok' });
  if (status.lastAt) parts.push({ text: fill(t('medLastAt'), { time: whenLabel(t, status.lastAt, now) }), tone: 'plain' });
  if (drug.maxPerDay && status.last24h > 0) parts.push({ text: fill(t('medMaxOf'), { n: status.last24h, max: drug.maxPerDay }), tone: 'plain' });
  return parts;
};

export const TONE_CLASS: Record<LineTone, string> = {
  ok: 'text-green-700 dark:text-green-400',
  wait: 'text-amber-700 dark:text-amber-400',
  due: 'text-red-600 dark:text-red-400 font-semibold',
  done: 'text-slate-500 dark:text-slate-400',
  plain: 'text-slate-500 dark:text-slate-400',
};

/** A warning from reading a prescription, in a sentence. */
export const warningText = (t: TranslateFn, w: DraftWarning): string => {
  const key = {
    noDays: 'medWarnNoDays',
    noDose: 'medWarnNoDose',
    noFrequency: 'medWarnNoFrequency',
    pairGap: 'medWarnPairGap',
    logDrug: 'medWarnLogDrug',
    noDrugs: 'medErrNothing',
  }[w.code];
  return fill(t(key), { drug: w.drug ?? '', other: w.other ?? '', text: w.text ?? '' });
};
