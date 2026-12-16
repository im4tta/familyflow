import { rielOf } from '@shared/constants';
import type { Expense, TranslateFn, WaterBill } from '@shared/types';
import { applyScan, billDates, billLines, fillLastStep, nextBillFrom, payableOf, rielPerM3, roundingOf, stepsGap, unpaidBill, usedM3 } from '@shared/water';
import { AlertCircle, Camera, ChevronDown, Droplet, Loader2 } from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { ApiError, scanWaterPhoto } from '../../services/api';
import { processImageUpload } from '../../services/imageUpload';
import { DatePicker, Input, Switch, uiLocale } from '../UI';

interface Props {
  /** The expense being typed (its readings, date, amount in riel and bill). */
  value: Partial<Expense>;
  onChange: (next: Partial<Expense>) => void;
  /** The newest earlier water bill: its rates and meter fee are the starting point, and its reading is the new previous one. */
  last?: Expense;
  t: TranslateFn;
}

const riel = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} ៛`;
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const numberOf = (e: React.ChangeEvent<HTMLInputElement>): number | undefined => (e.target.value === '' ? undefined : Number(e.target.value));
// Number boxes sit in rows here, so the roomy spacing under a normal field is taken out.
const ROW = 'grid gap-3 [&>div]:mb-0';

/**
 * A Phnom Penh water bill, typed in the order it is printed: the meter, the usage steps (each with its own rate), the
 * sewage share and the meter's upkeep. Rates and fees start from the last bill, the last step fills itself from the
 * meter, and the amount to pay is worked out (it can still be typed over, for a bill that says something else).
 */
export const WaterBillForm: React.FC<Props> = ({ value, onChange, last, t }) => {
  const [showDetails, setShowDetails] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const date = value.date || '';
  const bill: WaterBill = value.bill ?? nextBillFrom(last);
  const readingsKnown = value.currentReading !== undefined;
  const used = readingsKnown ? usedM3(value.previousReading, value.currentReading) : bill.tiers.reduce((sum, s) => sum + s.m3, 0);
  const lines = billLines(bill);
  const paid = Number.parseFloat(String(value.amount ?? '')) || 0;
  const calc = payableOf(bill);
  const dates = billDates(bill, date);
  const gap = used > 0 ? stepsGap(bill.tiers, used) : 0;
  const invalid = readingsKnown && value.previousReading !== undefined && (value.currentReading ?? 0) < value.previousReading;
  const stepsUsed = lines.steps.filter((s) => s.m3 > 0);

  /** Applies a change: the last step follows the meter, and the amount follows the lines while it still equals what they said before. */
  const apply = (patch: { previousReading?: number; currentReading?: number; bill?: WaterBill }) => {
    const previousReading = 'previousReading' in patch ? patch.previousReading : value.previousReading;
    const currentReading = 'currentReading' in patch ? patch.currentReading : value.currentReading;
    let next = patch.bill ?? bill;
    if (currentReading !== undefined) next = { ...next, tiers: fillLastStep(next.tiers, usedM3(previousReading, currentReading)) };
    const following = value.amount === undefined || String(value.amount) === '' || paid === calc;
    const payable = payableOf(next);
    onChange({
      ...value,
      previousReading,
      currentReading,
      bill: next,
      ...(following && payable > 0 && next.tiers.some((s) => s.m3 > 0) ? { amount: payable } : {}),
    });
  };
  const setBill = (patch: Partial<WaterBill>) => apply({ bill: { ...bill, ...patch } });
  const setStep = (i: number, patch: Partial<WaterBill['tiers'][number]>) => setBill({ tiers: bill.tiers.map((s, at) => (at === i ? { ...s, ...patch } : s)) });

  /** Reads a photo of the bill (or the meter) and fills the form in; the person checks it before saving. */
  const scanPhoto = async (file: File) => {
    setScanning(true);
    setNote(null);
    try {
      const scan = await scanWaterPhoto(await processImageUpload(file, { maxDimension: 1600, quality: 0.8 }));
      if (scan.kind === 'unreadable') {
        setNote({ tone: 'error', text: t('wbScanUnreadable') });
        return;
      }
      if (scan.kind === 'meter') {
        apply({ currentReading: scan.currentReading });
        setNote({ tone: 'ok', text: t('wbScanMeter').replace('{n}', String(scan.currentReading)) });
        return;
      }
      onChange(applyScan(value, scan, last));
      const warnings = scan.warnings.map((w) => t(w === 'total' ? 'wbWarnTotal' : w === 'steps' ? 'wbWarnSteps' : 'wbWarnReadings'));
      setNote(warnings.length ? { tone: 'warn', text: warnings.join(' ') } : { tone: 'ok', text: t('wbScanDone') });
    } catch (e) {
      const text =
        e instanceof ApiError && e.code === 'no_ai'
          ? t('wbScanNoAi')
          : e instanceof ApiError && e.code === 'busy'
            ? t('wbScanBusy')
            : e instanceof ApiError && e.code === 'ai_unavailable'
              ? t('wbScanUnavailable')
              : e instanceof ApiError && e.code === 'offline'
                ? e.message
                : t('wbScanFailed');
      setNote({ tone: 'error', text });
    } finally {
      setScanning(false);
    }
  };

  const lastIndex = bill.tiers.length - 1;
  const rounding = paid > 0 ? roundingOf(bill, paid) : 0;

  return (
    <div className="mb-4 space-y-4 rounded-2xl bg-slate-50 p-4 dark:bg-white/[0.04]">
      <p className="flex items-center gap-2 text-sm font-bold text-cyan-800 dark:text-cyan-300">
        <Droplet size={16} className="text-cyan-500 dark:text-cyan-400" aria-hidden="true" /> {t('waterUsageDetails')}
      </p>

      <section>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void scanPhoto(file);
          }}
        />
        <button
          type="button"
          disabled={scanning}
          onClick={() => picker.current?.click()}
          className="pop flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-fill px-4 text-body font-semibold text-on-fill transition active:scale-[0.98] disabled:opacity-60"
        >
          {scanning ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}
          {scanning ? t('wbScanning') : t('wbScan')}
        </button>
        <p className="mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('wbScanHint')}</p>
        {note && (
          <p
            role="status"
            className={`mt-2 flex items-start gap-2 rounded-xl p-2.5 text-footnote ${
              note.tone === 'ok'
                ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                : note.tone === 'warn'
                  ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  : 'bg-red-50 text-red-600 dark:bg-red-950/20 dark:text-red-300'
            }`}
          >
            <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{note.text}</span>
          </p>
        )}
      </section>

      <section>
        <p className="mb-2 text-footnote font-semibold text-slate-500 dark:text-slate-400">{t('wbMeter')}</p>
        <div className={`${ROW} grid-cols-2`}>
          <Input
            label={t('previousReadingWater')}
            type="number"
            inputMode="decimal"
            placeholder="0"
            value={value.previousReading ?? ''}
            onChange={(e) => apply({ previousReading: numberOf(e) })}
          />
          <Input
            label={t('currentReadingWater')}
            type="number"
            inputMode="decimal"
            placeholder="0"
            value={value.currentReading ?? ''}
            onChange={(e) => apply({ currentReading: numberOf(e) })}
          />
        </div>
        {invalid ? (
          <p className="mt-2 flex items-center gap-2 rounded-xl bg-red-50 p-2.5 text-footnote font-medium text-red-600 dark:bg-red-950/20 dark:text-red-300">
            <AlertCircle size={14} aria-hidden="true" /> {t('currentReadingWater')} &lt; {t('previousReadingWater')}
          </p>
        ) : (
          readingsKnown && <p className="mt-2 text-callout font-semibold text-cyan-700 dark:text-cyan-300">{t('wbUsed').replace('{n}', String(used))}</p>
        )}
      </section>

      <section>
        <p className="text-footnote font-semibold text-slate-500 dark:text-slate-400">{t('wbSteps')}</p>
        <p className="mb-2 text-footnote text-slate-500 dark:text-slate-400">{t('wbStepsHint')}</p>
        <ul className="space-y-2">
          {bill.tiers.map((step, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the steps have no id of their own, and their position is their identity
            <li key={i} className="rounded-xl bg-white p-3 dark:bg-white/[0.06]">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-footnote font-semibold text-slate-700 dark:text-slate-200">{t('wbStep').replace('{n}', String(i + 1))}</span>
                <span className="text-footnote font-semibold tabular-nums text-slate-900 dark:text-white">{riel(lines.steps[i]?.amount ?? 0)}</span>
              </div>
              <div className={`${ROW} grid-cols-2 items-end`}>
                <Input
                  label={`${t('m3Unit')}${i === lastIndex && readingsKnown ? ` · ${t('wbAuto')}` : ''}`}
                  type="number"
                  inputMode="decimal"
                  placeholder="0"
                  value={step.m3 || ''}
                  onChange={(e) => setStep(i, { m3: numberOf(e) ?? 0 })}
                />
                <Input label={t('wbRate')} type="number" inputMode="decimal" value={step.rate || ''} onChange={(e) => setStep(i, { rate: numberOf(e) ?? 0 })} />
              </div>
            </li>
          ))}
        </ul>
        {gap !== 0 && stepsUsed.length > 0 && (
          <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-500/10 p-2.5 text-footnote text-amber-800 dark:text-amber-300">
            <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {t('wbGap')
                .replace('{steps}', String(Math.round((used - gap) * 100) / 100))
                .replace('{used}', String(used))}
            </span>
          </p>
        )}
      </section>

      <section className={`${ROW} grid-cols-2 items-end`}>
        <Input
          label={`${t('wbSewage')} (%)`}
          type="number"
          inputMode="decimal"
          value={bill.sewagePct ?? ''}
          onChange={(e) => setBill({ sewagePct: numberOf(e) })}
        />
        <p className="pb-3 text-right text-callout font-semibold tabular-nums text-slate-900 dark:text-white">{riel(lines.sewage)}</p>
        <Input
          label={`${t('wbMeterFee')} · ${t('wbMonths')}`}
          type="number"
          inputMode="decimal"
          value={bill.meterMonths ?? ''}
          onChange={(e) => setBill({ meterMonths: numberOf(e) })}
        />
        <Input label={t('wbPerMonth')} type="number" inputMode="decimal" value={bill.meterRate ?? ''} onChange={(e) => setBill({ meterRate: numberOf(e) })} />
      </section>

      <section className="rounded-xl bg-white p-3 text-callout dark:bg-white/[0.06]">
        <dl className="space-y-1.5 tabular-nums text-slate-700 dark:text-slate-200">
          <Row label={t('wbWater')} value={riel(lines.water)} />
          <Row label={t('wbSewage')} value={riel(lines.sewage)} />
          <Row label={t('wbMeterFee')} value={riel(lines.meter)} />
          {paid > 0 && rounding !== 0 && <Row label={t('wbRounding')} value={riel(rounding)} />}
          {(bill.carried ?? 0) !== 0 && <Row label={t('wbCarried')} value={riel(bill.carried ?? 0)} />}
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-2 text-headline text-slate-900 dark:border-white/10 dark:text-white">
            <dt>{t('wbToPay')}</dt>
            <dd>{riel(paid)}</dd>
          </div>
        </dl>
        {calc > 0 && paid !== calc && (
          <button
            type="button"
            onClick={() => onChange({ ...value, amount: calc })}
            className="mt-3 h-9 w-full rounded-full bg-cyan-500 text-footnote font-semibold text-white transition active:scale-95"
          >
            {t('wbUseCalc').replace('{amount}', riel(calc))}
          </button>
        )}
        <p className="mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('wbAmountHint')}</p>
      </section>

      <section className="flex items-center justify-between gap-3 rounded-xl bg-white p-3 dark:bg-white/[0.06]">
        <div className="min-w-0">
          <p className="text-body font-semibold text-slate-900 dark:text-white">{t('wbPaid')}</p>
          <p className="text-footnote text-slate-500 dark:text-slate-400">
            {bill.paid === false ? t('wbPaidOff').replace('{date}', dayLabel(dates.dueDate)) : t('wbPaidHint')}
          </p>
        </div>
        <Switch checked={bill.paid !== false} onChange={(paid) => setBill({ paid, paidOn: paid ? bill.paidOn : undefined })} label={t('wbPaid')} />
      </section>

      <section>
        <button
          type="button"
          aria-expanded={showDetails}
          onClick={() => setShowDetails(!showDetails)}
          className="flex min-h-[40px] w-full items-center justify-between text-footnote font-semibold text-slate-600 dark:text-slate-300"
        >
          {t('wbBillDetails')}
          <ChevronDown size={16} className={`transition ${showDetails ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {showDetails && (
          <div className="mt-2 space-y-3 [&>div]:mb-0">
            <Input label={t('wbInvoice')} value={bill.invoiceNo ?? ''} onChange={(e) => setBill({ invoiceNo: e.target.value })} placeholder="PPWSA…" />
            <div className={`${ROW} grid-cols-2`}>
              <DatePicker label={t('wbPayBy')} value={dates.dueDate} onChange={(e) => setBill({ dueDate: e.target.value })} />
              <DatePicker label={`${t('wbPeriod')} · ${t('end')}`} value={dates.periodEnd} onChange={(e) => setBill({ periodEnd: e.target.value })} />
            </div>
            <DatePicker label={`${t('wbPeriod')} · ${t('start')}`} value={bill.periodStart || ''} onChange={(e) => setBill({ periodStart: e.target.value })} />
            <Input
              label={t('wbCarried')}
              type="number"
              inputMode="decimal"
              value={bill.carried ?? ''}
              onChange={(e) => setBill({ carried: numberOf(e) })}
              placeholder="0"
            />
            <p className="text-footnote text-slate-500 dark:text-slate-400">{t('wbCarriedHint')}</p>
          </div>
        )}
      </section>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-baseline justify-between">
    <dt className="text-slate-600 dark:text-slate-300">{label}</dt>
    <dd>{value}</dd>
  </div>
);

/** The bill as a receipt, line by line, for an expense that kept its lines. */
export const WaterReceipt: React.FC<{ expense: Expense; t: TranslateFn; today: string; onMarkPaid?: () => void }> = ({ expense, t, today, onMarkPaid }) => {
  const bill = expense.bill;
  if (!bill) return null;
  const unpaid = unpaidBill(expense, today);
  const lines = billLines(bill);
  const paid = rielOf(expense);
  const rounding = roundingOf(bill, paid);
  const used = usedM3(expense.previousReading, expense.currentReading);
  const perM3 = rielPerM3(paid, used);
  const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <section className="mt-4 rounded-2xl bg-slate-50 p-4 dark:bg-white/[0.04]">
      {bill.invoiceNo && (
        <p className="mb-2 text-footnote font-semibold text-slate-500 dark:text-slate-400">{t('wbInvoiceNo').replace('{no}', bill.invoiceNo)}</p>
      )}
      <dl className="space-y-1.5 text-callout tabular-nums text-slate-700 dark:text-slate-200">
        {lines.steps
          .filter((s) => s.m3 > 0)
          .map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a bill's steps have no id; their position is their identity
            <div key={i} className="flex items-baseline justify-between gap-3">
              <dt className="min-w-0 text-slate-600 dark:text-slate-300">
                {t('wbStep').replace('{n}', String(i + 1))} · {s.m3} {t('m3Unit')} × {s.rate.toLocaleString()}
              </dt>
              <dd>{riel(s.amount)}</dd>
            </div>
          ))}
        {(bill.sewagePct ?? 0) > 0 && <Row label={t('wbSewageLine').replace('{pct}', String(bill.sewagePct))} value={riel(lines.sewage)} />}
        {lines.meter > 0 && (
          <Row
            label={t('wbMeterLine')
              .replace('{n}', String(bill.meterMonths))
              .replace('{rate}', (bill.meterRate ?? 0).toLocaleString())}
            value={riel(lines.meter)}
          />
        )}
        {rounding !== 0 && <Row label={t('wbRounding')} value={riel(rounding)} />}
        {(bill.carried ?? 0) !== 0 && <Row label={t('wbCarried')} value={riel(bill.carried ?? 0)} />}
        <div className="flex items-baseline justify-between border-t border-slate-200 pt-2 text-headline text-slate-900 dark:border-white/10 dark:text-white">
          <dt>{t('wbToPay')}</dt>
          <dd>{riel(paid)}</dd>
        </div>
      </dl>
      {unpaid && (
        <div
          className={`mt-3 flex items-center justify-between gap-3 rounded-xl p-3 ${unpaid.days < 0 ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'}`}
        >
          <p className="min-w-0 text-callout font-semibold">
            {unpaid.days < 0 ? t('wbLate').replace('{n}', String(-unpaid.days)) : t('wbDueOn').replace('{date}', dayLabel(unpaid.due))}
          </p>
          {onMarkPaid && (
            <button
              type="button"
              onClick={onMarkPaid}
              className="h-9 shrink-0 rounded-full bg-primary px-4 text-footnote font-semibold text-on-primary transition active:scale-95"
            >
              {t('wbMarkPaid')}
            </button>
          )}
        </div>
      )}
      {bill.paid && bill.paidOn && (
        <p className="mt-3 text-footnote font-semibold text-emerald-700 dark:text-emerald-300">{t('wbPaidOn').replace('{date}', dayLabel(bill.paidOn))}</p>
      )}
      <p className="mt-2 text-footnote text-slate-500 dark:text-slate-400">
        {[
          perM3 !== null ? t('wbPerM3').replace('{n}', perM3.toLocaleString()) : '',
          bill.dueDate && !unpaid ? t('wbDueOn').replace('{date}', day(bill.dueDate)) : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </section>
  );
};
