import { Check, ChevronDown } from 'lucide-react';
import type React from 'react';
import { useId, useState } from 'react';
import { Button, Modal } from './UI';

/**
 * Filters that scale: a single pill on the page ("Type · All ▾") that opens a bottom sheet with every option as a large
 * tap target (radio buttons to pick one, checkboxes to pick several) and an Apply button, the way Shopee, Grab and Google
 * Maps do it. A row of chips stops working at around five options; this takes any number and uses one line of the page.
 */

interface FilterOption<T extends string> {
  value: T;
  label: string;
  /** An avatar or icon at the start of the row. */
  leading?: React.ReactNode;
  /** A short note at the end, such as how many records match. */
  hint?: string;
}

interface Texts {
  apply: string;
  reset: string;
  /** The pill's words while nothing is chosen. */
  all: string;
}

interface Common<T extends string> {
  /** What is being filtered ("Type", "Period"), shown on the pill and as the sheet's title. */
  label: string;
  options: FilterOption<T>[];
  texts: Texts;
  className?: string;
}

interface SingleProps<T extends string> extends Common<T> {
  value: T;
  /** The option that means "no filter"; Reset goes back to it and the pill is not highlighted while it is chosen. */
  defaultValue: T;
  onApply: (value: T) => void;
}

interface MultiProps<T extends string> extends Common<T> {
  /** The chosen options; none chosen means no filter. */
  value: T[];
  onApply: (value: T[]) => void;
}

/** One row: a big tap target around a real radio button (pick one) or checkbox (pick several). */
const Row: React.FC<{ option: FilterOption<string>; checked: boolean; multi: boolean; group: string; onChange: () => void }> = ({
  option,
  checked,
  multi,
  group,
  onChange,
}) => (
  <label
    className={`flex min-h-[56px] w-full cursor-pointer items-center gap-3 rounded-2xl px-3 transition active:scale-[0.99] has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-primary/30 ${
      checked ? 'bg-primary/10' : 'active:bg-slate-100 dark:active:bg-white/5'
    }`}
  >
    <input type={multi ? 'checkbox' : 'radio'} name={group} checked={checked} onChange={onChange} className="sr-only" />
    {option.leading && <span className="shrink-0">{option.leading}</span>}
    <span className={`min-w-0 flex-1 text-body ${checked ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-800 dark:text-slate-100'}`}>
      {option.label}
    </span>
    {option.hint && <span className="shrink-0 text-footnote tabular-nums text-slate-500 dark:text-slate-400">{option.hint}</span>}
    <span
      aria-hidden="true"
      className={`flex size-6 shrink-0 items-center justify-center border-2 transition ${multi ? 'rounded-md' : 'rounded-full'} ${
        checked ? 'border-primary bg-primary text-on-primary' : 'border-edge dark:border-edge-dark'
      }`}
    >
      {checked && <Check size={14} strokeWidth={3} />}
    </span>
  </label>
);

const Pill: React.FC<{ label: string; summary: string; active: boolean; onClick: () => void; className?: string }> = ({
  label,
  summary,
  active,
  onClick,
  className = '',
}) => (
  <button
    type="button"
    aria-haspopup="dialog"
    onClick={onClick}
    className={`inline-flex h-9 max-w-full shrink-0 items-center gap-1.5 rounded-full pl-3.5 pr-2.5 text-footnote font-semibold whitespace-nowrap transition active:scale-[0.97] ${
      active ? 'bg-primary text-on-primary' : 'border border-slate-200 bg-white text-slate-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200'
    } ${className}`}
  >
    <span className={active ? 'opacity-80' : 'text-slate-500 dark:text-slate-400'}>{label}</span>
    <span className="min-w-0 truncate">{summary}</span>
    <ChevronDown size={16} aria-hidden="true" className="shrink-0" />
  </button>
);

const SheetFooter: React.FC<{ texts: Texts; onReset: () => void; onApply: () => void }> = ({ texts, onReset, onApply }) => (
  <div className="grid grid-cols-[auto_1fr] gap-3">
    <Button variant="secondary" size="lg" onClick={onReset}>
      {texts.reset}
    </Button>
    <Button size="lg" onClick={onApply}>
      {texts.apply}
    </Button>
  </div>
);

/** Pick one option (period, type, family member). */
export function FilterPicker<T extends string>({ label, options, texts, value, defaultValue, onApply, className }: SingleProps<T>) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const group = useId();
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Pill
        label={label}
        summary={current?.label ?? ''}
        active={value !== defaultValue}
        className={className}
        onClick={() => {
          setDraft(value);
          setOpen(true);
        }}
      />
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={label}
        footer={
          <SheetFooter
            texts={texts}
            onReset={() => setDraft(defaultValue)}
            onApply={() => {
              onApply(draft);
              setOpen(false);
            }}
          />
        }
      >
        <fieldset className="min-w-0 space-y-1 pb-2">
          <legend className="sr-only">{label}</legend>
          {options.map((o) => (
            <Row key={o.value} option={o} multi={false} group={group} checked={draft === o.value} onChange={() => setDraft(o.value)} />
          ))}
        </fieldset>
      </Modal>
    </>
  );
}

/** Pick any number of options (categories, tags); choosing none means no filter. */
export function MultiFilterPicker<T extends string>({ label, options, texts, value, onApply, className }: MultiProps<T>) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<T[]>(value);
  const group = useId();
  const toggle = (v: T) => setDraft((d) => (d.includes(v) ? d.filter((x) => x !== v) : [...d, v]));
  const first = options.find((o) => o.value === value[0]);
  return (
    <>
      <Pill
        label={label}
        summary={value.length === 0 ? texts.all : value.length === 1 ? (first?.label ?? '') : `${value.length}`}
        active={value.length > 0}
        className={className}
        onClick={() => {
          setDraft(value);
          setOpen(true);
        }}
      />
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={label}
        footer={
          <SheetFooter
            texts={texts}
            onReset={() => setDraft([])}
            onApply={() => {
              onApply(draft);
              setOpen(false);
            }}
          />
        }
      >
        <fieldset className="min-w-0 space-y-1 pb-2">
          <legend className="sr-only">{label}</legend>
          {options.map((o) => (
            <Row key={o.value} option={o} multi group={group} checked={draft.includes(o.value)} onChange={() => toggle(o.value)} />
          ))}
        </fieldset>
      </Modal>
    </>
  );
}
