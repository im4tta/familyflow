import { type Drug, defaultTimes } from '@shared/medicine';
import type { TranslateFn } from '@shared/types';
import { Plus, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { Button, IconButton, Input, Segmented, Switch, TextArea } from '../UI';

/** A number typed in a box: kept as text while it is being typed ("6." is on its way to "6.5"), handed up as a number or null. */
const NumField: React.FC<{ label: string; value: number | null | undefined; onChange: (n: number | null) => void; error?: string; hint?: string }> = ({
  label,
  value,
  onChange,
  error,
  hint,
}) => {
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <Input
      label={label}
      inputMode="decimal"
      value={text}
      placeholder={hint}
      error={error}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value.replace(',', '.'));
        onChange(e.target.value.trim() === '' || !Number.isFinite(n) ? null : n);
      }}
    />
  );
};

/** The fields of one medicine on a prescription. Everything is what the prescription says; nothing is filled in on its own. */
export const DrugFields: React.FC<{
  t: TranslateFn;
  drug: Drug;
  onChange: (drug: Drug) => void;
  onRemove?: () => void;
  /** Show what is missing (after a first try to save). */
  touched: boolean;
}> = ({ t, drug, onChange, onRemove, touched }) => {
  const set = (patch: Partial<Drug>) => onChange({ ...drug, ...patch });
  const scheduled = drug.kind === 'scheduled';
  const setTime = (i: number, value: string) => set({ times: drug.times.map((x, j) => (j === i ? value : x)) });
  return (
    <div className="space-y-1 rounded-2xl border border-slate-200 p-3 dark:border-white/10">
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('medName')}
          value={drug.name}
          maxLength={80}
          error={touched && !drug.name.trim() ? t('fieldRequired') : undefined}
          onChange={(e) => set({ name: e.target.value })}
        />
        <Input label={t('medGeneric')} value={drug.generic ?? ''} maxLength={80} onChange={(e) => set({ generic: e.target.value || null })} />
      </div>
      <Input label={t('medStrength')} value={drug.strength ?? ''} maxLength={200} onChange={(e) => set({ strength: e.target.value || null })} />
      <Input
        label={t('medDose')}
        value={drug.dose}
        maxLength={160}
        error={touched && !drug.dose.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => set({ dose: e.target.value })}
      />

      <div className="mb-4">
        <span className="block mb-1.5 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('medKind')}</span>
        <Segmented
          value={drug.kind}
          onChange={(kind) =>
            set({ kind, times: kind === 'scheduled' && !drug.times.length ? defaultTimes(drug.everyHours ? Math.round(24 / drug.everyHours) : 1) : drug.times })
          }
          options={[
            { value: 'scheduled' as const, label: t('medKindScheduled') },
            { value: 'asNeeded' as const, label: t('medKindAsNeeded') },
          ]}
        />
      </div>

      {scheduled ? (
        <div className="mb-4">
          <span className="block mb-1.5 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('medTimes')}</span>
          <div className="flex flex-wrap items-center gap-2">
            {drug.times.map((time, i) => (
              // The times are the list: a time is changed in place, so its position is its identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <span key={i} className="flex items-center gap-1">
                <Input aria-label={t('medTimes')} type="time" value={time} onChange={(e) => setTime(i, e.target.value)} />
                {drug.times.length > 1 && (
                  <IconButton
                    label={t('medDrugRemove')}
                    icon={<X />}
                    variant="plain"
                    size="sm"
                    onClick={() => set({ times: drug.times.filter((_, j) => j !== i) })}
                  />
                )}
              </span>
            ))}
            {drug.times.length < 8 && (
              <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => set({ times: [...drug.times, '12:00'] })}>
                {t('medTimeAdd')}
              </Button>
            )}
          </div>
          {touched && drug.times.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) && <p className="mt-1 text-caption text-red-600">{t('fieldRequired')}</p>}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <NumField
          label={t('medDays')}
          value={drug.days || null}
          onChange={(n) => set({ days: n && Number.isInteger(n) && n >= 1 && n <= 365 ? n : 0 })}
          error={touched && !(drug.days >= 1) ? t('fieldRequired') : undefined}
        />
        {scheduled ? (
          <NumField label={t('medEveryHours')} value={drug.everyHours} onChange={(n) => set({ everyHours: n })} />
        ) : (
          <NumField label={t('medMinGap')} value={drug.minGapHours} onChange={(n) => set({ minGapHours: n })} />
        )}
      </div>
      {!scheduled && (
        <NumField label={t('medMaxPer')} value={drug.maxPerDay} onChange={(n) => set({ maxPerDay: n && Number.isInteger(n) && n >= 1 ? n : null })} />
      )}
      {!scheduled && <Input label={t('medUseWhen')} value={drug.useWhen ?? ''} maxLength={200} onChange={(e) => set({ useWhen: e.target.value || null })} />}
      <TextArea
        label={t('medInstructions')}
        rows={2}
        value={drug.instructions ?? ''}
        maxLength={500}
        onChange={(e) => set({ instructions: e.target.value || null })}
      />
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="text-body">{t('medWithFood')}</span>
        <Switch label={t('medWithFood')} checked={!!drug.withFood} onChange={(withFood) => set({ withFood: withFood || null })} />
      </div>
      {onRemove && (
        <Button variant="ghost" size="sm" onClick={onRemove}>
          {t('medDrugRemove')}
        </Button>
      )}
    </div>
  );
};
