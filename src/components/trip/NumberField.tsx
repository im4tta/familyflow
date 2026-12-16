import type React from 'react';
import { useEffect, useState } from 'react';
import { Input } from '../UI';

/**
 * A number the family can change. It keeps what is being typed as text (so clearing the box or typing "1." does not jump), and
 * hands over a number when it is a valid one in range; an invalid entry goes back to the last good value when the box is left.
 */
export const NumberField: React.FC<{
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Shown under the box with a Reset button when the value differs from it. */
  initial?: { value: number; resetLabel: string; hint: string };
  integer?: boolean;
}> = ({ label, value, onCommit, min = 0, max = 1_000_000, step = 1, initial, integer }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const parsed = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max && (!integer || Number.isInteger(parsed));
  return (
    <div>
      <Input
        label={label}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={text}
        error={valid ? undefined : `${min}–${max}`}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))) onCommit(n);
        }}
        onBlur={() => !valid && setText(String(value))}
      />
      {initial && initial.value !== value && (
        <p className="-mt-2 mb-3 flex items-center gap-2 text-footnote text-slate-600 dark:text-slate-300">
          <span>{initial.hint}</span>
          <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => onCommit(initial.value)}>
            {initial.resetLabel}
          </button>
        </p>
      )}
    </div>
  );
};
