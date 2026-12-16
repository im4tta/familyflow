import { type DoseRange, doseRange, type Guide, type GuideIssue, type Strength, unitsText } from '@shared/medicineGuide';
import type { TranslateFn } from '@shared/types';
import { AlertTriangle, Scale, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { fill } from '../medicine/format';

const mg = (n: number) => `${Math.round(n * 10) / 10} mg`;

/** "6–8.5 mL" (or one amount when the two ends meet) for a range in the bottle's units, or the milligrams when the strength is not known. */
export const rangeText = (r: DoseRange): string => {
  if (r.unit && r.low != null && r.high != null)
    return r.low === r.high ? unitsText(r.high, r.unit) : `${unitsText(r.low, r.unit).replace(/ (mL|tablets?)$/, '')}–${unitsText(r.high, r.unit)}`;
  return r.mgLow === r.mgHigh ? mg(r.mgHigh) : `${Math.round(r.mgLow)}–${mg(r.mgHigh)}`;
};

/** What the guide has to say, in a sentence. */
export const issueText = (t: TranslateFn, issue: GuideIssue, name: string): string => {
  switch (issue.kind) {
    case 'noWeight':
      return t('guideNoWeight');
    case 'oldWeight':
      return fill(t('guideOldWeight'), { days: issue.days });
    case 'tooYoung':
      return fill(t('guideTooYoung'), { name, months: issue.minMonths });
    case 'tooLight':
      return fill(t('guideTooLight'), { name, kg: issue.minKg });
    case 'overDose':
      return fill(t('guideOverDose'), { mg: mg(issue.mg), max: mg(issue.maxMg) });
    case 'overDay':
      return fill(t('guideOverDay'), { mg: mg(issue.mg), max: mg(issue.maxMg) });
    case 'unknownAmount':
      return t('guideUnknownAmount');
  }
};

/** A guide issue that should stop and ask before the dose is written down (the others are only worth knowing). */
export const isSerious = (issue: GuideIssue): boolean => ['tooYoung', 'tooLight', 'overDose', 'overDay'].includes(issue.kind);

interface Props {
  t: TranslateFn;
  guide: Guide;
  weight: { kg: number; date: string } | null;
  strength: Strength | null;
  /** Doses of it, and their milligrams (when known), in the last 24 hours. */
  given24: number;
  givenMg24: number | null;
  issues: GuideIssue[];
}

/**
 * The children's dose guide for one medicine and this child's weight: how much a dose (in mL of their bottle when its strength is
 * known), how far apart, and the most in a day, with what has been given in the last 24 hours, and anything to watch out for. It says
 * plainly that it is a guide and a doctor's advice comes first.
 */
export const GuideBox: React.FC<Props> = ({ t, guide, weight, strength, given24, givenMg24, issues }) => {
  const range = weight ? doseRange(guide, weight.kg, strength) : null;
  const notes = issues.filter((i) => i.kind !== 'overDose' && i.kind !== 'overDay');
  return (
    <div className="mb-4 rounded-2xl bg-sky-50 p-3 text-footnote text-sky-950 dark:bg-sky-500/10 dark:text-sky-100" data-testid="dose-guide">
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold">
        <ShieldCheck size={16} aria-hidden="true" />
        {fill(t('guideTitle'), { name: guide.name })}
      </p>
      {range && weight ? (
        <ul className="space-y-0.5">
          <li className="flex items-center gap-1.5">
            <Scale size={14} aria-hidden="true" className="shrink-0 opacity-70" />
            {fill(t('guideForWeight'), { kg: weight.kg })}
          </li>
          <li>
            <span className="font-semibold">{fill(t('guidePerDose'), { amount: rangeText(range) })}</span>
            {range.unit ? ` (${Math.round(range.mgLow)}–${mg(range.mgHigh)})` : strength ? '' : ` · ${t('guideAddStrength')}`}
          </li>
          <li>{fill(t('guideSpacing'), { hours: range.minGapHours, max: range.maxPerDay, mg: mg(range.maxDayMg) })}</li>
          <li>
            {givenMg24 != null && given24 > 0
              ? fill(t('guideGivenMg'), { n: given24, max: range.maxPerDay, mg: mg(givenMg24) })
              : fill(t('guideGiven'), { n: given24, max: range.maxPerDay })}
          </li>
        </ul>
      ) : (
        <p>{fill(t('guideSpacingOnly'), { hours: guide.minGapHours, max: guide.maxPerDay })}</p>
      )}
      {(notes.length > 0 || guide.caution) && (
        <ul className="mt-2 space-y-1 text-amber-800 dark:text-amber-300">
          {notes.map((i) => (
            <li key={i.kind} className="flex gap-1.5">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{issueText(t, i, guide.name)}</span>
            </li>
          ))}
          {guide.caution && (
            <li className="flex gap-1.5">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{t(guide.caution)}</span>
            </li>
          )}
        </ul>
      )}
      <p className="mt-2 text-caption opacity-80">{t('guideDisclaimer')}</p>
    </div>
  );
};
