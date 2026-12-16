import type { BankStatement, Expense, TranslateFn } from '@shared/types';
import { FileSpreadsheet, Upload } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { Button, Card, EmptyState, IconTile, List, Section, uiLocale } from '../UI';
import { DuplicateReview } from './DuplicateReview';
import { StatementImport } from './StatementImport';

interface Props {
  statements: BankStatement[];
  expenses: Expense[];
  familyNames: string[];
  t: TranslateFn;
}

const usd = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money = (n: number, currency: 'USD' | 'KHR') => (currency === 'KHR' ? `${Math.round(n).toLocaleString()}៛` : usd(n));
const period = (s: BankStatement) => {
  const f = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  return `${f(s.periodStart)} – ${f(s.periodEnd)}`;
};

/** The family's imported bank statements: what came in, what went out, and how many lines became expenses. */
export const StatementsTab: React.FC<Props> = ({ statements, expenses, familyNames, t }) => {
  const [importing, setImporting] = useState(false);
  return (
    <div className="space-y-5">
      <DuplicateReview expenses={expenses} t={t} />
      <Card>
        <div className="flex items-start gap-3">
          <IconTile icon={<FileSpreadsheet />} tone="primary" />
          <p className="flex-1 text-footnote text-slate-600 dark:text-slate-300">{t('importStatementDesc')}</p>
        </div>
        <Button size="md" className="mt-4 w-full" icon={<Upload />} onClick={() => setImporting(true)}>
          {t('importStatement')}
        </Button>
      </Card>

      <Section title={t('statements')}>
        {statements.length === 0 ? (
          <List>
            <EmptyState icon={<FileSpreadsheet />} title={t('statements')} message={t('noStatements')} />
          </List>
        ) : (
          <div className="space-y-3">
            {statements.map((s) => {
              const net = s.moneyIn - s.moneyOut;
              return (
                <Card key={s.id}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-headline text-slate-900 dark:text-white">{s.bank}</p>
                    <p className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums text-right">{period(s)}</p>
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-3">
                    <div>
                      <dt className="text-footnote text-slate-500 dark:text-slate-400">{t('moneyIn')}</dt>
                      <dd className="text-body font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{money(s.moneyIn, s.currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-footnote text-slate-500 dark:text-slate-400">{t('moneyOut')}</dt>
                      <dd className="text-body font-semibold tabular-nums text-slate-900 dark:text-white">{money(s.moneyOut, s.currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-footnote text-slate-500 dark:text-slate-400">{t('net')}</dt>
                      <dd
                        className={`text-body font-semibold tabular-nums ${net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}
                      >
                        {net >= 0 ? '+' : '−'}
                        {money(Math.abs(net), s.currency)}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-3 pt-3 border-t border-slate-100 dark:border-white/[0.06] text-footnote text-slate-500 dark:text-slate-400">
                    {s.closingBalance !== undefined && `${t('closingBalance')} ${money(s.closingBalance, s.currency)} · `}
                    {t('expensesAdded').replace('{count}', String(s.imported))}
                    {s.importedBy ? ` · ${t('importedBy').replace('{name}', s.importedBy)}` : ''}
                  </p>
                </Card>
              );
            })}
          </div>
        )}
      </Section>

      <StatementImport isOpen={importing} onClose={() => setImporting(false)} expenses={expenses} familyNames={familyNames} statements={statements} t={t} />
    </div>
  );
};
