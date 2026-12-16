import { childName } from '@shared/children';
import { todayISO } from '@shared/dates';
import { type GoalLinks, goalProgress, looksDone, sortGoals } from '@shared/goals';
import { daysUntil } from '@shared/leadTimes';
import { loanState } from '@shared/loans';
import type { Goal } from '@shared/records';
import { balanceOf, targetOf } from '@shared/savings';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { Check, Landmark, PiggyBank, Target } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useLoans } from '../../hooks/useLoans';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { useSavings } from '../../hooks/useSavings';
import { navigate } from '../../router';
import { shortDate } from '../education/shared';
import { blankGoal, GOAL_CATEGORY_KEY, GoalSheet } from '../goals/GoalSheet';
import { Skeleton } from '../Skeleton';
import { AddButton, Badge, Button, Card, EmptyState, IconTile, List, ListRow, PageHero, ProgressBar, Section } from '../UI';

/**
 * Family goals: the ones the family sets (with steps or a figure typed in), and the progress of the savings goals and loans the app
 * already tracks, so what the family is working towards is in one place.
 */
export const GoalsView: React.FC<{ caregivers: Caregiver[]; t: TranslateFn; onNavigate: (category: Category, id?: string, type?: string) => void }> = ({
  caregivers,
  t,
  onNavigate,
}) => {
  const { data, isPending, isError, refetch } = useRecords(['goal']);
  const { data: savingsDoc } = useSavings();
  const { data: loanDoc } = useLoans();
  const actions = useRecordActions();
  const today = todayISO();
  const [sheet, setSheet] = useState<{ goal: Goal; isNew: boolean } | null>(null);

  const savings = savingsDoc?.goals ?? [];
  const loans = loanDoc?.loans ?? [];
  const links = (g: Goal): GoalLinks => {
    const s = g.savingsGoalId ? savings.find((x) => x.id === g.savingsGoalId) : undefined;
    const l = g.loanId ? loans.find((x) => x.id === g.loanId) : undefined;
    return {
      savings: s ? { balance: balanceOf(s.entries), target: targetOf(s, savingsDoc?.monthlySpending ?? null) } : null,
      loanProgress: l ? loanState(l, loanDoc?.payments ?? [], today).progress : null,
    };
  };
  const goals = useMemo(() => sortGoals(data?.goal ?? []), [data]);
  const open = loans.filter((l) => !loanState(l, loanDoc?.payments ?? [], today).closed);

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-24 w-full !rounded-3xl" />
        <Skeleton className="h-24 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  const finish = (g: Goal) => actions.save('goal', { ...g, status: 'done', completedOn: today });

  return (
    <div className="space-y-5">
      <PageHero
        title={t('goals')}
        subtitle={t('goalsSubtitle')}
        action={<AddButton text={t('add')} label={t('goalAdd')} onClick={() => setSheet({ goal: blankGoal(), isNew: true })} />}
      />

      <Section title={t('goalsOurs')}>
        {goals.length === 0 ? (
          <EmptyState
            icon={<Target />}
            title={t('goalNone')}
            message={t('goalNoneHint')}
            action={<AddButton text={t('goalAdd')} onClick={() => setSheet({ goal: blankGoal(), isNew: true })} />}
          />
        ) : (
          <div className="space-y-3">
            {goals.map((g) => {
              const p = goalProgress(g, links(g));
              const who = g.childId ? childName(caregivers.find((c) => c.id === g.childId) ?? { name: '' }) : '';
              const left = g.targetDate ? daysUntil(g.targetDate, today) : null;
              return (
                <Card key={g.id} className={`!rounded-3xl ${g.status === 'done' ? 'opacity-80' : ''}`} onClick={() => setSheet({ goal: g, isNew: false })}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-headline text-slate-900 dark:text-white">{g.title}</p>
                      <p className="truncate text-footnote text-slate-600 dark:text-slate-300">
                        {[t(GOAL_CATEGORY_KEY[g.category]), who].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {g.status === 'done' ? (
                      <Badge color="green">{t('goalStDone')}</Badge>
                    ) : g.status === 'paused' ? (
                      <Badge color="gray">{t('goalStPaused')}</Badge>
                    ) : left !== null ? (
                      <Badge color={left < 0 ? 'red' : left <= 30 ? 'yellow' : 'blue'}>
                        {left < 0 ? t('eduOverdue') : left === 0 ? t('datesToday') : t('datesInDays').replace('{n}', String(left))}
                      </Badge>
                    ) : null}
                  </div>
                  <ProgressBar
                    className="mt-3"
                    value={p.percent}
                    tone={g.status === 'done' ? 'green' : 'primary'}
                    striped={false}
                    label={`${g.title}: ${p.percent}%`}
                  />
                  <div className="mt-2 flex items-center justify-between gap-3 text-footnote text-slate-600 dark:text-slate-300">
                    <span>
                      {p.percent}%{p.total ? ` · ${t('goalStepsDone').replace('{a}', String(p.done)).replace('{b}', String(p.total))}` : ''}
                      {g.targetDate ? ` · ${shortDate(g.targetDate)}` : ''}
                    </span>
                    {looksDone(g, p) && (
                      <Button size="sm" variant="secondary" icon={<Check />} onClick={() => finish(g)}>
                        {t('goalMarkDone')}
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </Section>

      {savings.length > 0 && (
        <Section title={t('goalsSavings')}>
          <List>
            {savings.map((s) => {
              const balance = balanceOf(s.entries);
              const target = targetOf(s, savingsDoc?.monthlySpending ?? null);
              return (
                <ListRow
                  key={s.id}
                  leading={<IconTile icon={<PiggyBank />} tone="green" size="sm" />}
                  title={s.title}
                  subtitle={target ? `$${balance.toLocaleString()} / $${target.toLocaleString()}` : `$${balance.toLocaleString()}`}
                  trailing={target ? `${Math.min(100, Math.round((balance / target) * 100))}%` : undefined}
                  onClick={() => navigate('/board?tab=plan&view=savings')}
                />
              );
            })}
          </List>
        </Section>
      )}

      {open.length > 0 && (
        <Section title={t('goalsLoans')}>
          <List>
            {open.map((l) => {
              const s = loanState(l, loanDoc?.payments ?? [], today);
              return (
                <ListRow
                  key={l.id}
                  leading={<IconTile icon={<Landmark />} tone="blue" size="sm" />}
                  title={t('goalPayOff').replace('{name}', l.name)}
                  subtitle={s.payoffDate ? t('goalByDate').replace('{date}', shortDate(s.payoffDate)) : undefined}
                  trailing={`${Math.round(s.progress)}%`}
                  onClick={() => onNavigate(Category.Loans, l.id)}
                />
              );
            })}
          </List>
        </Section>
      )}

      {sheet && (
        <GoalSheet
          key={sheet.goal.id}
          initial={sheet.goal}
          isNew={sheet.isNew}
          caregivers={caregivers}
          savings={savings}
          loans={loans}
          t={t}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
};
