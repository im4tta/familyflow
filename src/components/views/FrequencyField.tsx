import {
  FREQUENCY_PRESETS,
  FREQUENCY_UNIT_KEYS,
  FREQUENCY_UNITS,
  type FrequencyUnit,
  frequencyLabel,
  frequencyValue,
  MAX_EVERY,
  parseFrequency,
} from '@shared/frequency';
import type { TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { Input, Select } from '../UI';

const CUSTOM = 'custom';

/**
 * "How often does it bill?" for a subscription: Weekly, Monthly, Every 6 months, Yearly, or Custom (every N days, weeks,
 * months or years). `aside` sits next to the picker, so the form keeps its two-column row; the Custom number and unit
 * open on a row of their own below.
 */
export const FrequencyField: React.FC<{
  value?: string | null;
  onChange: (value: string) => void;
  aside?: React.ReactNode;
  t: TranslateFn;
  /** The picker's label (default "Frequency"). */
  label?: string;
  /** Adds a first choice with this label that means "no period" (an empty value), for things that need not repeat. */
  noneLabel?: string;
}> = ({ value, onChange, aside, t, label, noneLabel }) => {
  const none = !!noneLabel && !value;
  const current = value || (noneLabel ? '' : 'Monthly');
  const cycle = parseFrequency(current);
  // Chosen from the list, or already a period the list does not name. Stays open while typing, even if what is typed
  // ("6 months") happens to match a named choice.
  const [picked, setPicked] = useState(false);
  const custom = !none && (picked || !(FREQUENCY_PRESETS as readonly string[]).includes(current));
  // What is being typed in the number box, until it is left.
  const [draft, setDraft] = useState<string | null>(null);
  const max = MAX_EVERY[cycle.unit];
  const typed = Number(draft);
  const invalid = draft !== null && !(Number.isInteger(typed) && typed >= 1 && typed <= max);

  return (
    <div className="grid grid-cols-2 gap-3">
      <Select
        label={label ?? t('frequency')}
        options={[
          ...(noneLabel ? [{ value: '', label: noneLabel }] : []),
          ...FREQUENCY_PRESETS.map((f) => ({ value: f, label: frequencyLabel(f, t) })),
          { value: CUSTOM, label: t('freqCustom') },
        ]}
        value={custom ? CUSTOM : current}
        onChange={(e) => {
          setDraft(null);
          if (e.target.value === CUSTOM) {
            setPicked(true);
            if (!custom) onChange(frequencyValue({ every: 2, unit: 'month' }));
          } else {
            setPicked(false);
            onChange(e.target.value);
          }
        }}
      />
      {aside}
      {custom && (
        <div className="col-span-2 grid grid-cols-2 gap-3">
          <Input
            label={t('freqEvery')}
            type="number"
            inputMode="numeric"
            min={1}
            max={max}
            value={draft ?? cycle.every}
            error={invalid ? `1 – ${max}` : undefined}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 1 && n <= max) onChange(frequencyValue({ every: n, unit: cycle.unit }));
            }}
            onBlur={() => setDraft(null)}
          />
          <Select
            label={t('freqUnit')}
            options={FREQUENCY_UNITS.map((u) => ({ value: u, label: t(FREQUENCY_UNIT_KEYS[u]) }))}
            value={cycle.unit}
            onChange={(e) => {
              const unit = e.target.value as FrequencyUnit;
              setDraft(null);
              onChange(frequencyValue({ every: Math.min(cycle.every, MAX_EVERY[unit]), unit }));
            }}
          />
        </div>
      )}
    </div>
  );
};
