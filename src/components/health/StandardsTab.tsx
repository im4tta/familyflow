import { latestWeight, monthsOld } from '@shared/medicineGuide';
import { cups, doseTable, growthBand, sexOf, waterNeed } from '@shared/standards';
import type { Caregiver, GrowthRecord, TranslateFn } from '@shared/types';
import { Droplets, Info, Pill, Ruler, Scale } from 'lucide-react';
import type React from 'react';
import { rangeText } from '../illness/GuideBox';
import { fill } from '../medicine/format';
import { Card, EmptyState } from '../UI';

const todayIso = () => new Date().toISOString().slice(0, 10);
const shortName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim() || name;

/** A low–median–high bar with a dot where the child is. */
const RangeBar: React.FC<{ minus2: number; median: number; plus2: number; value: number | null; unit: string }> = ({ minus2, median, plus2, value, unit }) => {
  const lo = minus2 - (plus2 - minus2) * 0.25;
  const hi = plus2 + (plus2 - minus2) * 0.25;
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  return (
    <div className="mt-3">
      <div className="relative h-3 rounded-full bg-amber-100 dark:bg-amber-500/15">
        <div className="absolute inset-y-0 rounded-full bg-green-200 dark:bg-green-500/25" style={{ left: pos(minus2), right: `calc(100% - ${pos(plus2)})` }} />
        <div className="absolute inset-y-0 w-0.5 bg-green-600/60" style={{ left: pos(median) }} />
        {value != null && (
          <div className="absolute -top-1 size-5 -translate-x-1/2 rounded-full border-2 border-white bg-primary-600 shadow" style={{ left: pos(value) }} />
        )}
      </div>
      <div className="mt-1 flex justify-between text-caption tabular-nums text-slate-500 dark:text-slate-400">
        <span>
          {minus2} {unit}
        </span>
        <span>
          {median} {unit}
        </span>
        <span>
          {plus2} {unit}
        </span>
      </div>
    </div>
  );
};

/**
 * Health → Standards: for the chosen child, how much to drink a day (and with a fever), the usual dose of the fever medicines for
 * their weight in each bottle, and whether their weight and height are in the WHO healthy range for their age. For an adult, how
 * much to drink. All of it guidance, said so at the bottom: the doctor's advice comes first.
 */
export const StandardsTab: React.FC<{ t: TranslateFn; person?: Caregiver; kids: Caregiver[]; growth: GrowthRecord[] }> = ({
  t,
  person,
  kids: children,
  growth,
}) => {
  if (!person) return <EmptyState icon={<Info />} title={t('stdPickPerson')} />;
  const today = todayIso();
  const child = person.role === 'Child';
  const months = monthsOld(person.dateOfBirth, today);
  const weight = child ? latestWeight(growth, person.id, children) : null;
  const height = child
    ? [...growth].filter((g) => g.heightCm > 0 && (g.childId ? g.childId === person.id : children.length <= 1)).sort((a, b) => b.date.localeCompare(a.date))[0]
    : undefined;
  const water = waterNeed({ ageMonths: child ? months : null, weightKg: weight?.kg });
  const feverWater = waterNeed({ ageMonths: child ? months : null, weightKg: weight?.kg, celsius: 38.5 });
  const sex = sexOf(person.name);
  const wBand = child && months != null ? growthBand('weight', sex, months, weight?.kg) : null;
  const hBand = child && months != null ? growthBand('height', sex, months, height?.heightCm) : null;
  const verdictText = (v: 'low' | 'ok' | 'high' | null) =>
    v === 'ok' ? (
      <span className="font-semibold text-green-700 dark:text-green-400">✓ {t('stdInRange')}</span>
    ) : v ? (
      <span className="font-semibold text-amber-700 dark:text-amber-300">⚠️ {t(v === 'low' ? 'stdLow' : 'stdHigh')}</span>
    ) : (
      <span className="text-slate-500 dark:text-slate-400">{t('stdNoMeasure')}</span>
    );

  return (
    <div className="space-y-4">
      {/* Water */}
      <Card className="!rounded-3xl p-5">
        <h3 className="flex items-center gap-2 text-headline font-semibold text-ink dark:text-white">
          <Droplets size={20} className="text-sky-500" aria-hidden="true" /> {t('stdWater')}
        </h3>
        <p className="mt-2 text-title2 font-bold tabular-nums text-sky-700 dark:text-sky-300">
          {water.low === water.high ? water.low : `${water.low}–${water.high}`} L
        </p>
        <p className="text-footnote text-slate-600 dark:text-slate-300">
          {fill(t('stdCups'), { n: `${cups(water.low)}–${cups(water.high)}` })}
          {water.byWeight && weight ? ` · ${fill(t('stdForWeight'), { kg: weight.kg })}` : ''}
        </p>
        <div className="mt-3 rounded-2xl bg-orange-50 p-3 text-footnote text-orange-900 dark:bg-orange-500/10 dark:text-orange-200">
          🌡 {fill(t('stdFeverWater'), { l: `${feverWater.low}–${feverWater.high}` })}
        </div>
        <p className="mt-2 text-caption text-slate-500 dark:text-slate-400">{t(child ? 'stdWaterChildNote' : 'stdWaterAdultNote')}</p>
      </Card>

      {/* Medicine doses */}
      {child && (
        <Card className="!rounded-3xl p-5">
          <h3 className="flex items-center gap-2 text-headline font-semibold text-ink dark:text-white">
            <Pill size={20} className="text-primary-600" aria-hidden="true" /> {t('stdDoses')}
          </h3>
          {!weight ? (
            <p className="mt-2 text-footnote text-amber-800 dark:text-amber-300">{t('guideNoWeight')}</p>
          ) : (
            <>
              <p className="mt-1 text-footnote text-slate-600 dark:text-slate-300">{fill(t('stdDosesFor'), { name: shortName(person.name), kg: weight.kg })}</p>
              {doseTable(weight.kg).map(({ guide, mgPerKg, rows }) => (
                <div key={guide.key} className="mt-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-body font-semibold text-ink dark:text-white">{guide.name}</p>
                    <p className="text-caption text-slate-500 dark:text-slate-400">
                      {mgPerKg[0]}–{mgPerKg[1]} mg/kg
                    </p>
                  </div>
                  {months != null && months < guide.minAgeMonths ? (
                    <p className="mt-1 text-footnote font-semibold text-red-700 dark:text-red-300">{fill(t('stdTooYoung'), { months: guide.minAgeMonths })}</p>
                  ) : (
                    <>
                      <ul className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-2xl bg-slate-50 dark:divide-white/[0.06] dark:bg-white/[0.04]">
                        {rows.map((r) => (
                          <li key={r.strength} className="flex items-center justify-between gap-3 px-3 py-2.5">
                            <span className="text-footnote text-slate-600 dark:text-slate-300">{r.strength}</span>
                            <span className="text-body font-semibold tabular-nums text-ink dark:text-white">{rangeText(r.range)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1.5 text-caption text-slate-500 dark:text-slate-400">
                        {fill(t('stdDoseRule'), { h: guide.minGapHours, n: guide.maxPerDay, mg: Math.round(rows[0]?.range.maxDayMg ?? 0) })}
                      </p>
                      {guide.caution && <p className="mt-1 text-caption text-amber-800 dark:text-amber-300">{t(guide.caution)}</p>}
                    </>
                  )}
                </div>
              ))}
            </>
          )}
        </Card>
      )}

      {/* Growth */}
      {child && (wBand || hBand) && (
        <Card className="!rounded-3xl p-5">
          <h3 className="flex items-center gap-2 text-headline font-semibold text-ink dark:text-white">
            <Scale size={20} className="text-green-600" aria-hidden="true" /> {t('stdGrowth')}
          </h3>
          <p className="mt-1 text-footnote text-slate-600 dark:text-slate-300">{t(sex === 'girl' ? 'stdGirls' : 'stdBoys')}</p>
          {wBand && (
            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-2">
                <p className="flex items-center gap-1.5 text-body font-semibold text-ink dark:text-white">
                  <Scale size={16} aria-hidden="true" /> {t('stdWeight')} {weight ? `· ${weight.kg} kg` : ''}
                </p>
                <p className="text-footnote">{verdictText(wBand.verdict)}</p>
              </div>
              <RangeBar {...wBand} value={weight?.kg ?? null} unit="kg" />
            </div>
          )}
          {hBand && (
            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="flex items-center gap-1.5 text-body font-semibold text-ink dark:text-white">
                  <Ruler size={16} aria-hidden="true" /> {t('stdHeight')} {height ? `· ${height.heightCm} cm` : ''}
                </p>
                <p className="text-footnote">{verdictText(hBand.verdict)}</p>
              </div>
              <RangeBar {...hBand} value={height?.heightCm ?? null} unit="cm" />
            </div>
          )}
          <p className="mt-3 text-caption text-slate-500 dark:text-slate-400">{t('stdGrowthNote')}</p>
        </Card>
      )}

      <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('stdDisclaimer')}</p>
    </div>
  );
};
