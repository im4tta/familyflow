import { formatAmount } from '@shared/constants';
import { findDuplicates } from '@shared/statement';
import type { Expense, TranslateFn } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Landmark, PenLine } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { refreshAll } from '../../hooks';
import { ApiError, mergeExpenses } from '../../services/api';
import { toast } from '../Toast';
import { Button, Card, IconTile, uiLocale } from '../UI';

const DISMISSED_KEY = 'ff-duplicates-kept';

// Pairs someone marked "not the same" stay hidden on this device (a convenience; nothing is lost if storage is cleared).
const readDismissed = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};
const writeDismissed = (keys: Set<string>) => {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...keys].slice(-500)));
  } catch {
    // storage unavailable: the pair just shows again next time
  }
};

const pairKey = (bank: Expense, manual: Expense) => `${bank.id}|${manual.id}`;
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });
const amount = formatAmount;

/**
 * Payments saved twice, once typed in and once from the bank. Merging keeps the typed entry (its title, category,
 * litres and place) and gives it the bank's reference, then deletes the bank copy.
 */
export const DuplicateReview: React.FC<{ expenses: Expense[]; t: TranslateFn }> = ({ expenses, t }) => {
  const qc = useQueryClient();
  const [dismissed, setDismissed] = useState(readDismissed);
  const [busy, setBusy] = useState(false);
  const pairs = useMemo(() => findDuplicates(expenses).filter((p) => !dismissed.has(pairKey(p.bank, p.manual))), [expenses, dismissed]);
  if (!pairs.length) return null;

  const merge = async (list: typeof pairs) => {
    setBusy(true);
    let merged = 0;
    try {
      for (const p of list) {
        await mergeExpenses(p.manual.id, p.bank.id);
        merged++;
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
    } finally {
      await refreshAll(qc);
      setBusy(false);
      if (merged) toast(t('duplicatesMerged').replace('{count}', String(merged)), 'info');
    }
  };

  const keepBoth = (p: (typeof pairs)[number]) => {
    const next = new Set(dismissed).add(pairKey(p.bank, p.manual));
    writeDismissed(next);
    setDismissed(next);
  };

  return (
    <Card>
      <div className="flex items-start gap-3">
        <IconTile icon={<Copy />} tone="amber" />
        <div className="min-w-0 flex-1">
          <p className="text-headline text-slate-900 dark:text-white">{t('possibleDuplicates').replace('{count}', String(pairs.length))}</p>
          <p className="mt-0.5 text-footnote text-slate-500 dark:text-slate-400">{t('possibleDuplicatesDesc')}</p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-white/[0.06]">
        {pairs.map((p) => (
          <li key={pairKey(p.bank, p.manual)} className="py-3 space-y-1.5">
            <Side icon={<PenLine size={14} />} label={t('enteredByHand')} e={p.manual} />
            <Side icon={<Landmark size={14} />} label={t('fromBank')} e={p.bank} />
            <div className="flex gap-2 pt-1">
              <Button size="sm" disabled={busy} onClick={() => merge([p])}>
                {t('mergeDuplicate')}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => keepBoth(p)}>
                {t('keepBoth')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {pairs.length > 1 && (
        <Button size="md" variant="secondary" className="mt-2 w-full" disabled={busy} onClick={() => merge(pairs)}>
          {t('mergeAllDuplicates').replace('{count}', String(pairs.length))}
        </Button>
      )}
    </Card>
  );
};

const Side: React.FC<{ icon: React.ReactNode; label: string; e: Expense }> = ({ icon, label, e }) => (
  <div className="flex items-center gap-2 text-footnote">
    <span className="shrink-0 text-slate-500">{icon}</span>
    <span className="shrink-0 w-16 text-slate-500 dark:text-slate-400">{label}</span>
    <span className="min-w-0 flex-1 truncate text-slate-900 dark:text-white">{e.title}</span>
    <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{shortDate(e.date)}</span>
    <span className="shrink-0 w-20 text-right tabular-nums font-semibold text-slate-900 dark:text-white">{amount(e)}</span>
  </div>
);
