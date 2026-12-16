import {
  findDuplicates,
  findManualMatches,
  isFamilyTransfer,
  learnCategories,
  lineId,
  type ParsedStatement,
  parseStatement,
  type StatementLine,
  statementId,
  statementLink,
  suggestCategory,
  toExpense,
} from '@shared/statement';
import type { BankStatement, Expense, ExpenseCategory, TranslateFn } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import { Check, FileSpreadsheet, ShieldCheck, Upload } from 'lucide-react';
import type React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { CATEGORY_META, EXPENSE_CATEGORIES } from '../../expenseCategories';
import { BOOTSTRAP_KEY, refreshAll } from '../../hooks';
import { ApiError, type Bootstrap, importStatement } from '../../services/api';
import { ask } from '../Dialog';
import { MerchantIcon } from '../MerchantIcon';
import { toast } from '../Toast';
import { Button, Modal, Segmented, uiLocale } from '../UI';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  expenses: Expense[];
  familyNames: string[];
  /** Statements imported before, to warn when this one covers the same days. */
  statements?: BankStatement[];
  t: TranslateFn;
}

type Filter = 'add' | 'skip' | 'matched' | 'all';

interface Row {
  line: StatementLine;
  id: string;
  already: boolean;
  family: boolean;
  /** The same payment someone already entered by hand. */
  match?: Expense;
}

const money = (n: number, currency: 'USD' | 'KHR') =>
  currency === 'KHR' ? `${Math.round(n).toLocaleString()}៛` : `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });

/** Read a statement, review what becomes an expense (and under which category), then add it all in one request. */
export const StatementImport: React.FC<Props> = ({ isOpen, onClose, expenses, familyNames, statements = [], t }) => {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<Filter>('add');
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [categories, setCategories] = useState<Record<string, ExpenseCategory>>({});

  // An expense already counts when it has the same id (imported before) or the same bank reference (forwarded to the bot).
  const existingIds = useMemo(() => new Set(expenses.map((e) => e.id)), [expenses]);
  const existingRefs = useMemo(() => new Set(expenses.flatMap((e) => (e.ref ? [e.ref] : []))), [expenses]);
  const seen = useCallback((line: StatementLine) => existingIds.has(lineId(line)) || (!!line.ref && existingRefs.has(line.ref)), [existingIds, existingRefs]);
  const learned = useMemo(() => learnCategories(expenses), [expenses]);

  const matchesFor = useCallback(
    (statement: ParsedStatement) =>
      findManualMatches(
        statement.lines.filter((l) => !seen(l) && !isFamilyTransfer(l, familyNames)),
        statement.currency,
        expenses,
        learned,
      ),
    [seen, expenses, learned, familyNames],
  );
  const matches = useMemo(() => (parsed ? matchesFor(parsed) : new Map<string, Expense>()), [parsed, matchesFor]);

  const rows: Row[] = useMemo(
    () =>
      (parsed?.lines ?? [])
        .filter((l) => l.moneyOut > 0)
        .map((line) => ({
          line,
          id: lineId(line),
          already: seen(line),
          family: isFamilyTransfer(line, familyNames),
          match: matches.get(lineId(line)),
        })),
    [parsed, seen, familyNames, matches],
  );

  const reset = () => {
    setParsed(null);
    setError('');
    setFileName('');
    setIncluded(new Set());
    setCategories({});
    setFilter('add');
    if (fileRef.current) fileRef.current.value = '';
  };

  const close = () => {
    if (saving) return;
    reset();
    onClose();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    reset();
    setFileName(file.name);
    setReading(true);
    try {
      const { readStatementFile } = await import('../../services/spreadsheet');
      const statement = parseStatement(await readStatementFile(file));
      const lines = statement.lines.filter((l) => l.moneyOut > 0);
      const entered = matchesFor(statement);
      const nextCategories: Record<string, ExpenseCategory> = {};
      const nextIncluded = new Set<string>();
      for (const line of lines) {
        const id = lineId(line);
        nextCategories[id] = suggestCategory(line, learned);
        // Spending is added by default. Not added: money moved between the family's own accounts, lines already
        // imported, and payments someone already entered by hand (those get linked to the bank line instead).
        if (!seen(line) && !isFamilyTransfer(line, familyNames) && !entered.has(id)) nextIncluded.add(id);
      }
      setCategories(nextCategories);
      setIncluded(nextIncluded);
      setParsed(statement);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  };

  const toggle = (id: string) =>
    setIncluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const chosen = rows.filter((r) => included.has(r.id));
  // Left out because it was entered by hand: that entry takes the bank's reference, so it is recognised next time.
  const links = rows.flatMap((r) =>
    r.match && r.line.ref && !included.has(r.id) && parsed ? [statementLink({ ...r.line, ref: r.line.ref }, r.match, parsed.currency)] : [],
  );
  const chosenTotal = chosen.reduce((sum, r) => sum + r.line.moneyOut, 0);
  const visible = rows.filter((r) =>
    filter === 'all' ? true : filter === 'add' ? included.has(r.id) : filter === 'matched' ? !!r.match : !included.has(r.id),
  );
  // The duplicate check, spelled out: what was recognised and why it won't be added twice.
  const check = {
    imported: rows.filter((r) => r.already).length,
    typed: rows.filter((r) => r.match && !included.has(r.id)).length,
    family: rows.filter((r) => r.family && !r.already && !included.has(r.id)).length,
    overlap: parsed
      ? statements
          .filter((s) => s.periodStart <= parsed.periodEnd && s.periodEnd >= parsed.periodStart)
          .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0]
      : undefined,
  };

  const save = async () => {
    if (!parsed) return;
    setSaving(true);
    try {
      const result = await importStatement(
        {
          id: statementId(parsed.bank, parsed.periodStart, parsed.periodEnd),
          bank: parsed.bank,
          periodStart: parsed.periodStart,
          periodEnd: parsed.periodEnd,
          openingBalance: parsed.openingBalance,
          closingBalance: parsed.closingBalance,
          moneyIn: parsed.moneyIn,
          moneyOut: parsed.moneyOut,
          currency: parsed.currency,
          transactions: parsed.lines.length,
          imported: chosen.length,
          fileName: fileName.slice(0, 200),
        },
        chosen.map((r) => toExpense(r.line, categories[r.id] ?? 'Other', parsed.currency)),
        links,
      );
      await refreshAll(qc);
      // Re-check everything now saved: payments typed by hand days away from the bank date, or imported before the
      // check existed, show up here and in the "saved twice" card on Finance.
      const fresh = qc.getQueryData<Bootstrap>(BOOTSTRAP_KEY)?.data.expenses;
      const leftover = fresh ? findDuplicates(fresh).length : 0;
      if (leftover)
        void ask({
          title: t('possibleDuplicates').replace('{count}', String(leftover)),
          message: t('possibleDuplicatesAfterImport'),
          confirm: t('done'),
          tone: 'duplicate',
        });
      toast(
        result.added
          ? t('statementImported').replace('{count}', String(result.added))
          : links.length
            ? t('statementLinked').replace('{count}', String(links.length))
            : t('statementNothingNew'),
        'info',
      );
      reset();
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const footer = parsed ? (
    <Button size="lg" className="w-full" disabled={saving || (chosen.length === 0 && links.length === 0)} onClick={save} icon={<Check size={18} />}>
      {saving
        ? t('importingStatement')
        : chosen.length === 0 && links.length
          ? t('statementLinkOnly').replace('{count}', String(links.length))
          : `${t('addExpensesCount').replace('{count}', String(chosen.length))} · ${money(chosenTotal, parsed.currency)}`}
    </Button>
  ) : undefined;

  return (
    <Modal isOpen={isOpen} onClose={close} title={t('importStatement')} size="lg" footer={footer}>
      {!parsed ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{t('importStatementDesc')}</p>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            className="hidden"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={reading}
            className="w-full flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 py-10 text-slate-600 dark:text-slate-300 active:scale-[0.99] transition hover:border-primary hover:text-primary"
          >
            {reading ? <FileSpreadsheet size={28} className="animate-pulse" /> : <Upload size={28} />}
            <span className="text-sm font-semibold">{reading ? t('readingFile') : t('chooseFile')}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">.xlsx · .csv</span>
          </button>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <section className="rounded-2xl bg-slate-50 dark:bg-white/[0.04] p-4">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{parsed.bank}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {shortDate(parsed.periodStart)} – {shortDate(parsed.periodEnd)}, {parsed.periodEnd.slice(0, 4)}
              </p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <Stat label={t('moneyIn')} value={money(parsed.moneyIn, parsed.currency)} tone="text-emerald-600 dark:text-emerald-400" />
              <Stat label={t('moneyOut')} value={money(parsed.moneyOut, parsed.currency)} tone="text-rose-600 dark:text-rose-400" />
              {parsed.openingBalance !== undefined && <Stat label={t('openingBalance')} value={money(parsed.openingBalance, parsed.currency)} />}
              {parsed.closingBalance !== undefined && <Stat label={t('closingBalance')} value={money(parsed.closingBalance, parsed.currency)} />}
            </dl>
          </section>

          <section className="rounded-2xl bg-tint-mint dark:bg-tint-mint-dark p-4" aria-live="polite">
            <p className="flex items-center gap-2 text-headline text-ink dark:text-white">
              <ShieldCheck size={20} className="text-emerald-600 dark:text-emerald-400" /> {t('duplicateCheckTitle')}
            </p>
            <ul className="mt-2 space-y-1 text-footnote text-ink/80 dark:text-slate-200">
              <li>• {t('dupCheckImported').replace('{n}', String(check.imported))}</li>
              <li>• {t('dupCheckTyped').replace('{n}', String(check.typed))}</li>
              {check.family > 0 && <li>• {t('dupCheckFamily').replace('{n}', String(check.family))}</li>}
              {check.overlap && (
                <li className="font-semibold text-amber-800 dark:text-amber-300">
                  • {t('dupCheckOverlap').replace('{period}', `${shortDate(check.overlap.periodStart)} – ${shortDate(check.overlap.periodEnd)}`)}
                </li>
              )}
            </ul>
            {check.typed > 0 && (
              <button type="button" onClick={() => setFilter('matched')} className="mt-2 text-footnote font-semibold text-primary">
                {t('dupCheckReview')}
              </button>
            )}
          </section>

          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'add' as const, label: `${t('toAdd')} ${chosen.length}` },
              { value: 'skip' as const, label: `${t('skipped')} ${rows.length - chosen.length}` },
              ...(rows.some((r) => r.match) ? [{ value: 'matched' as const, label: `${t('typedByHand')} ${rows.filter((r) => r.match).length}` }] : []),
              { value: 'all' as const, label: `${t('all')} ${rows.length}` },
            ]}
          />

          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] -mx-1">
            {visible.map((r) => {
              const category = categories[r.id] ?? 'Other';
              const on = included.has(r.id);
              return (
                <li key={r.id} className={`flex items-center gap-3 px-1 py-2.5 min-h-[60px] ${on ? '' : 'opacity-60'}`}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={r.line.counterparty}
                    disabled={r.already}
                    onClick={() => toggle(r.id)}
                    className={`shrink-0 size-[22px] rounded-full border-2 flex items-center justify-center transition ${on ? 'bg-primary border-primary text-on-primary' : 'border-edge dark:border-edge-dark'} disabled:opacity-40`}
                  >
                    {on && <Check size={14} strokeWidth={3} />}
                  </button>
                  <MerchantIcon title={r.line.counterparty} category={category} />
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-medium text-slate-900 dark:text-white truncate">{r.line.counterparty}</p>
                    <p className="text-footnote text-slate-500 dark:text-slate-400 truncate">
                      {shortDate(r.line.date)}
                      {r.line.time ? ` · ${r.line.time}` : ''}
                      {r.already ? ` · ${t('alreadyAdded')}` : r.family ? ` · ${t('familyTransfer')}` : ''}
                    </p>
                    {r.match && (
                      <p className="text-footnote text-amber-700 dark:text-amber-400 truncate">
                        {t('matchesYourEntry').replace('{title}', r.match.title).replace('{date}', shortDate(r.match.date))}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <span className="text-body font-semibold tabular-nums text-slate-900 dark:text-white">{money(r.line.moneyOut, parsed.currency)}</span>
                    <select
                      aria-label={t('category')}
                      value={category}
                      disabled={r.already}
                      onChange={(e) => setCategories((prev) => ({ ...prev, [r.id]: e.target.value as ExpenseCategory }))}
                      className="text-footnote bg-transparent text-primary text-right focus:outline-none max-w-[8.5rem]"
                    >
                      {EXPENSE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(CATEGORY_META[c].label)}
                        </option>
                      ))}
                    </select>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Modal>
  );
};

const Stat: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone = 'text-slate-900 dark:text-white' }) => (
  <div>
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className={`font-semibold tabular-nums ${tone}`}>{value}</dd>
  </div>
);
