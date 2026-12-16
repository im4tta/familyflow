import { formatAmount, rielOf } from '@shared/constants';
import { type Insight, spendingInsights } from '@shared/insights';
import { lastMonthSameDaysSpent, monthSpent, payments, percentChange } from '@shared/spending';
import type { BankStatement, Expense, TranslateFn } from '@shared/types';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Flame, Gauge, PiggyBank, Receipt, Sparkles, TrendingDown, TrendingUp, Zap } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { CATEGORY_META } from '../../expenseCategories';
import { uiLocale } from '../UI';

/**
 * The top of the Finance overview, after the fintech reference: a black card with this month's spending and its daily
 * curve, four big action tiles, a row of account cards (from the bank statements, plus riel and dollar spending), and
 * smart insights worked out from what is already recorded.
 */

interface Props {
  expenses: Expense[];
  statements: BankStatement[];
  monthlyBudget: number;
  userName: string;
  today: string;
  t: TranslateFn;
  onAdd: () => void;
  onImport: () => void;
  onBills: () => void;
  onBudget: () => void;
  onDetails: () => void;
  onSubscriptions: () => void;
  onView: (e: Expense) => void;
}

const usd = (n: number, digits = 2) => `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), template);
const shortDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });

/** The month's running total, one point per day so far, as a small white line. */
const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? 120 / (values.length - 1) : 120;
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(36 - (v / max) * 32).toFixed(1)}`);
  return (
    <svg viewBox="0 0 120 40" className="w-full h-10" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

const Tile: React.FC<{ title: string; hint: string; icon: React.ReactNode; dark?: boolean; onClick: () => void; className?: string }> = ({
  title,
  hint,
  icon,
  dark,
  onClick,
  className = '',
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative flex flex-col justify-between gap-3 min-h-[104px] p-4 rounded-3xl bg-raised text-left ring-1 ring-ink/[0.06] dark:ring-white/[0.08] shadow-[0_8px_24px_rgba(17,17,19,0.05)] transition active:scale-[0.98] ${className}`}
  >
    <span className="pr-10 text-headline leading-snug text-slate-900 dark:text-white">{title}</span>
    <span className="pr-10 text-caption text-slate-500 dark:text-slate-400 line-clamp-2">{hint}</span>
    <span
      className={`absolute right-3.5 bottom-3.5 size-9 rounded-full flex items-center justify-center [&_svg]:size-[18px] ${
        dark ? 'bg-ink text-white dark:bg-white dark:text-ink' : 'ring-[1.5px] ring-ink/80 text-ink dark:ring-white/70 dark:text-white'
      }`}
      aria-hidden="true"
    >
      {icon}
    </span>
  </button>
);

const groups = (digits: string) => digits.replace(/\D/g, '').replace(/(\d{3})(?=\d)/g, '$1 ');

export const FinanceHero: React.FC<Props> = ({
  expenses,
  statements,
  monthlyBudget,
  userName,
  today,
  t,
  onAdd,
  onImport,
  onBills,
  onBudget,
  onDetails,
  onSubscriptions,
  onView,
}) => {
  const month = today.slice(0, 7);
  const day = Number(today.slice(8, 10));

  const data = useMemo(() => {
    const made = payments(expenses, today);
    const thisMonth = made.filter((e) => e.date.startsWith(month));
    const spent = monthSpent(expenses, today);
    // The same days of last month, for a fair comparison early in the month.
    const prevSpent = lastMonthSameDaysSpent(expenses, today);
    const daily = Array.from({ length: day }, (_, i) => thisMonth.filter((e) => Number(e.date.slice(8, 10)) === i + 1).reduce((s, e) => s + e.amount, 0));
    let sum = 0;
    const running = daily.map((v) => {
      sum += v;
      return sum;
    });
    const riel = thisMonth.filter((e) => e.currency === 'KHR');
    const dollars = thisMonth.filter((e) => e.currency !== 'KHR');
    return {
      spent,
      change: percentChange(spent, prevSpent),
      running,
      riel: { total: riel.reduce((s, e) => s + rielOf(e), 0), count: riel.length },
      dollars: { total: dollars.reduce((s, e) => s + e.amount, 0), count: dollars.length },
      bills: thisMonth.filter((e) => e.category === 'Electricity' || e.category === 'Water' || e.category === 'Bills').length,
      last: made[0],
    };
  }, [expenses, today, month, day]);

  const insights = useMemo(() => spendingInsights(expenses, today, monthlyBudget), [expenses, today, monthlyBudget]);

  // The newest statement of each account: its closing balance is the account's balance as far as the app knows.
  const accounts = useMemo(() => {
    const latest = new Map<string, BankStatement>();
    for (const s of [...statements].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))) {
      const key = `${s.bank}|${s.account ?? ''}`;
      if (!latest.has(key)) latest.set(key, s);
    }
    return [...latest.values()];
  }, [statements]);
  const lastStatement = accounts[0];
  const budgetPct = monthlyBudget > 0 ? Math.round((data.spent / monthlyBudget) * 100) : undefined;

  const category = (c: string) => t(CATEGORY_META[c as keyof typeof CATEGORY_META]?.label ?? c.toLowerCase());
  const insightRow = (i: Insight): { icon: React.ReactNode; tone: string; title: string; sub?: string; onClick?: () => void } => {
    switch (i.kind) {
      case 'pace': {
        const over = i.budget !== undefined && i.projected > i.budget;
        return {
          icon: <Gauge />,
          tone: over ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
          title: fill(t('insightPace'), { amount: usd(i.projected, 0) }),
          sub:
            i.budget === undefined
              ? undefined
              : over
                ? fill(t('insightPaceOver'), { amount: usd(i.projected - i.budget, 0) })
                : fill(t('insightPaceUnder'), { amount: usd(i.budget, 0) }),
          onClick: onBudget,
        };
      }
      case 'categoryUp':
        return {
          icon: <TrendingUp />,
          tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
          title: fill(t('insightCategoryUp'), { category: category(i.category), amount: usd(i.now - i.before, 0) }),
          sub: fill(t('insightCategoryUpSub'), { now: usd(i.now, 0), before: usd(i.before, 0) }),
          onClick: onDetails,
        };
      case 'unusual':
        return {
          icon: <Sparkles />,
          tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
          title: fill(t('insightUnusual'), { title: i.expense.title, times: i.times, category: category(i.expense.category) }),
          sub: `${formatAmount(i.expense)} · ${shortDay(i.expense.date)}`,
          onClick: () => onView(i.expense),
        };
      case 'renewals':
        return {
          icon: <CalendarClock />,
          tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
          title: fill(t('insightRenewals'), { count: i.count }),
          sub: usd(i.total),
          onClick: onSubscriptions,
        };
      case 'gasDue':
        return {
          icon: <Flame />,
          tone: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
          title: fill(t('insightGasDue'), { date: shortDay(i.date) }),
          onClick: onBills,
        };
      case 'billDue':
        return {
          icon: <Zap />,
          tone: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
          title: fill(t('insightBillDue'), { category: category(i.category), date: shortDay(i.date) }),
          onClick: onBills,
        };
    }
  };

  const Trend = data.change !== undefined && data.change < 0 ? TrendingDown : TrendingUp;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3">
        {/* This month's spending: the reference's "Total balance" card. */}
        <button
          type="button"
          onClick={onDetails}
          className="row-span-2 flex flex-col justify-between gap-3 p-4 rounded-3xl bg-[#111113] text-white text-left ring-1 ring-white/[0.06] shadow-[0_16px_34px_rgba(17,17,19,0.28)] transition active:scale-[0.98]"
        >
          <span className="flex items-start justify-between gap-2">
            <span className="text-footnote text-white/90">{t('monthSpending')}</span>
            <ArrowUpRight size={18} className="shrink-0 text-white/85" aria-hidden="true" />
          </span>
          <span>
            <span className="block text-[30px] leading-tight font-bold tabular-nums tracking-tight">{usd(data.spent, data.spent >= 1000 ? 0 : 2)}</span>
            <span className="mt-2 flex items-end gap-2">
              <span className="flex-1 min-w-0 text-white/90">
                <Sparkline values={data.running.length ? data.running : [0, 0]} />
              </span>
              {data.change !== undefined && (
                <span className="shrink-0 inline-flex items-center gap-0.5 text-caption font-semibold text-white/85 tabular-nums" title={t('vsLastMonth')}>
                  <Trend size={13} aria-hidden="true" />
                  {data.change > 0 ? '+' : ''}
                  {data.change}%
                </span>
              )}
            </span>
          </span>
          <span className="text-caption text-white/90 underline underline-offset-2 decoration-white/30">{t('seeDetails')}</span>
        </button>
        <Tile
          title={t('addExpense')}
          hint={data.last ? fill(t('lastEntry'), { title: data.last.title }) : t('noExpenseYet')}
          icon={<ArrowUpRight />}
          onClick={onAdd}
        />
        <Tile
          title={t('importStatement')}
          hint={lastStatement ? fill(t('lastEntry'), { title: shortDay(lastStatement.periodEnd) }) : t('noStatementYet')}
          icon={<ArrowDownLeft />}
          dark
          onClick={onImport}
        />
        <Tile title={t('utilities')} hint={fill(t('billsHint'), { count: data.bills })} icon={<Receipt />} onClick={onBills} />
        <Tile
          title={t('budget')}
          hint={budgetPct === undefined ? t('budgetSet') : fill(t('budgetUsedPct'), { pct: budgetPct })}
          icon={<PiggyBank />}
          onClick={onBudget}
        />
      </div>

      {/* Accounts and wallets: the reference's "Manage cards". A wallet shows once it has a payment this month, and the row
          only when there is a card in it, so a new family never sees "$0.00 · 0 payments". */}
      {(accounts.length > 0 || data.riel.count > 0 || data.dollars.count > 0) && (
        <section>
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-title text-slate-900 dark:text-white">{t('myCards')}</h2>
            <button type="button" onClick={onImport} className="text-footnote font-medium text-slate-600 dark:text-slate-300 underline underline-offset-2">
              {t('addAccount')}
            </button>
          </div>
          <div className="-mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {accounts.map((s) => (
              <WalletCard
                key={s.id}
                color="bg-[#5B57C6]"
                label={s.bank}
                number={s.account ? groups(s.account) : '••• •••'}
                name={userName}
                footLabel={t('asOf')}
                foot={shortDay(s.periodEnd)}
                amount={
                  s.closingBalance === undefined
                    ? undefined
                    : s.currency === 'KHR'
                      ? `${Math.round(s.closingBalance).toLocaleString('en-US')}៛`
                      : usd(s.closingBalance)
                }
                amountLabel={t('balance')}
                onClick={onImport}
              />
            ))}
            {data.riel.count > 0 && (
              <WalletCard
                color="bg-[#A63D4B]"
                label={t('rielWallet')}
                number={`${data.riel.total.toLocaleString('en-US')}៛`}
                name={fill(t(data.riel.count === 1 ? 'paymentCountOne' : 'paymentsCount'), { count: data.riel.count })}
                footLabel={t('thisMonth')}
                foot={new Date(`${month}-01T00:00:00`).toLocaleDateString(uiLocale(), { month: 'long' })}
                onClick={onDetails}
              />
            )}
            {data.dollars.count > 0 && (
              <WalletCard
                color="bg-[#2F6F62]"
                label={t('dollarWallet')}
                number={usd(data.dollars.total)}
                name={fill(t(data.dollars.count === 1 ? 'paymentCountOne' : 'paymentsCount'), { count: data.dollars.count })}
                footLabel={t('thisMonth')}
                foot={new Date(`${month}-01T00:00:00`).toLocaleDateString(uiLocale(), { month: 'long' })}
                onClick={onDetails}
              />
            )}
          </div>
        </section>
      )}

      {/* Smart insights, once there is spending to look at. */}
      {expenses.length > 0 && (
        <section>
          <h2 className="text-title text-slate-900 dark:text-white mb-3">{t('smartInsights')}</h2>
          <ul className="rounded-3xl bg-raised ring-1 ring-ink/[0.06] dark:ring-white/[0.08] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden">
            {insights.length === 0 ? (
              <li className="flex items-center gap-3 px-4 py-4 text-footnote text-slate-600 dark:text-slate-300">
                <Sparkles size={18} className="shrink-0 text-primary" aria-hidden="true" />
                {t('noInsights')}
              </li>
            ) : (
              insights.map((i) => {
                const row = insightRow(i);
                return (
                  <li key={i.kind}>
                    <button
                      type="button"
                      onClick={row.onClick}
                      className="w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50 dark:active:bg-white/5"
                    >
                      <span className={`size-10 shrink-0 rounded-full flex items-center justify-center [&_svg]:size-[18px] ${row.tone}`} aria-hidden="true">
                        {row.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-slate-900 dark:text-white">{row.title}</span>
                        {row.sub && <span className="block text-footnote text-slate-500 dark:text-slate-400">{row.sub}</span>}
                      </span>
                      <ArrowUpRight size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </section>
      )}
    </div>
  );
};

const WalletCard: React.FC<{
  color: string;
  label: string;
  number: string;
  name: string;
  footLabel: string;
  foot: string;
  amount?: string;
  amountLabel?: string;
  onClick: () => void;
}> = ({ color, label, number, name, footLabel, foot, amount, amountLabel, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`snap-start shrink-0 w-[78%] max-w-[320px] h-[172px] p-4 rounded-3xl ${color} text-white text-left flex flex-col justify-between shadow-[0_14px_30px_rgba(17,17,19,0.18)] transition active:scale-[0.98]`}
  >
    <span className="flex items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2 min-w-0">
        <span className="size-7 shrink-0 rounded-lg border-2 border-white/80 grid grid-cols-2 gap-px p-0.5" aria-hidden="true">
          <span className="rounded-[2px] bg-white/70" />
          <span className="rounded-[2px] bg-white/40" />
          <span className="rounded-[2px] bg-white/40" />
          <span className="rounded-[2px] bg-white/70" />
        </span>
        <span className="text-footnote font-semibold text-white/90 truncate">{label}</span>
      </span>
      {amount && (
        <span className="text-right leading-tight">
          <span className="block text-caption text-white/90">{amountLabel}</span>
          <span className="block text-body font-bold tabular-nums">{amount}</span>
        </span>
      )}
    </span>
    <span className="text-[22px] font-bold tracking-[0.06em] tabular-nums truncate">{number}</span>
    <span className="flex items-end justify-between gap-2">
      <span className="min-w-0">
        <span className="block text-body font-semibold truncate">{name}</span>
        <span className="block text-caption text-white/90">
          {footLabel} · {foot}
        </span>
      </span>
      <span className="relative shrink-0 w-11 h-7" aria-hidden="true">
        <span className="absolute left-0 top-0 size-7 rounded-full bg-white/45" />
        <span className="absolute right-0 top-0 size-7 rounded-full bg-white/25" />
      </span>
    </span>
  </button>
);
