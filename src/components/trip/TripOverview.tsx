import { balanceOf } from '@shared/savings';
import type { SavingsGoal } from '@shared/schemas';
import { compareScenarios, type Estimate, monthsBefore, RULES, SCENARIO_AGES, type TripPlan } from '@shared/tripPlan';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Check, ExternalLink, PiggyBank, Plane } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useNow } from '../../hooks/useNow';
import { useSavings, useSavingsActions } from '../../hooks/useSavings';
import { newId } from '../../services/id';
import { Countdown } from '../Countdown';
import { Badge, Button, Card, IconTile, List, ListRow, Section } from '../UI';
import { dateText, fill, monthYear, usd } from './format';

interface Props {
  plan: TripPlan;
  est: Estimate;
  today: string;
  caregivers: Caregiver[];
  t: TranslateFn;
  change: (next: TripPlan) => void;
  onNavigate: (category: any, id?: string, type?: string, extra?: Record<string, string>) => void;
}

const childOf = (plan: TripPlan, caregivers: Caregiver[]) => {
  const traveller = plan.travellers.find((x) => x.id === plan.childId);
  return { name: traveller?.name ?? '', memberId: traveller?.memberId, caregiver: caregivers.find((c) => c.id === traveller?.memberId) };
};

/** The trip at a glance: the countdown, which year to go, what it costs and what to save, the visas, and the trip fund. */
export const TripOverview: React.FC<Props> = ({ plan, est, today, caregivers, t, change, onNavigate }) => {
  const now = useNow(1000);
  const birthOf = useMemo(() => {
    const byId = new Map(caregivers.map((c) => [c.id, c.dateOfBirth]));
    return (id: string) => byId.get(id) || undefined;
  }, [caregivers]);
  const scenarios = useMemo(
    () =>
      compareScenarios(
        plan,
        today,
        birthOf,
        [...new Set([...SCENARIO_AGES, plan.scenarioAge])].sort((a, b) => a - b),
      ),
    [plan, today, birthOf],
  );
  const child = childOf(plan, caregivers);
  const days = Math.max(0, Math.round((Date.parse(`${est.departure}T00:00:00+07:00`) - now) / 86_400_000));
  const nameOf = (id: string) => plan.travellers.find((x) => x.id === id)?.name ?? '';

  return (
    <div className="space-y-5">
      <Card tone="lavender" className="!rounded-3xl p-5">
        <div className="flex items-center gap-3">
          <IconTile icon={<Plane />} tone="indigo" size="lg" />
          <div className="min-w-0">
            <h2 className="text-title text-ink dark:text-white truncate">{plan.title || t('tripplan')}</h2>
            <p className="text-footnote text-ink/70 dark:text-slate-300">
              {fill(t('tripDeparture'), { date: dateText(est.departure) })} · {fill(t('tripDaysCount'), { n: est.days })}
            </p>
          </div>
        </div>
        <p className="mt-4 text-footnote font-semibold text-ink/70 dark:text-slate-300">{t('tripCountdown')}</p>
        <Countdown className="mt-2" date={est.departure} now={now} t={t} spoken={fill(t('datesInDays'), { n: days })} />
        {est.needsChildBirth && <p className="mt-3 text-footnote text-ink/80 dark:text-slate-200">{fill(t('tripNeedsBirth'), { name: child.name })}</p>}
      </Card>

      <Section title={t('tripScenarioTitle')}>
        <p className="-mt-1 mb-3 px-1 text-footnote text-slate-600 dark:text-slate-300">
          {fill(t('tripScenarioHelp'), { pct: plan.assumptions.inflationPct })}
        </p>
        <List>
          {scenarios.map(({ age, estimate: e }) => {
            const on = age === plan.scenarioAge;
            return (
              <ListRow
                key={age}
                leading={<IconTile icon={on ? <Check /> : <Plane />} tone={on ? 'green' : 'gray'} size="sm" />}
                title={`${fill(t('tripAgeChip'), { n: age })} · ${monthYear(e.departure)}`}
                subtitle={`${usd(e.totalUsd)} · ${fill(t('tripPerMonth'), { amount: usd(e.perMonthUsd) })}`}
                trailing={on ? <Badge color="green">{t('tripChosen')}</Badge> : undefined}
                onClick={() => change({ ...plan, scenarioAge: age })}
              />
            );
          })}
        </List>
      </Section>

      <Card>
        <p className="px-4 pt-4 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('tripEstimate')}</p>
        <p className="px-4 text-[2rem] leading-tight font-extrabold tabular-nums text-slate-900 dark:text-white">{usd(est.totalUsd)}</p>
        <p className="px-4 pb-4 text-body text-slate-700 dark:text-slate-200">
          {fill(t('tripPerMonth'), { amount: usd(est.perMonthUsd) })} · {fill(t('tripMonthsLeft'), { n: est.monthsLeft })}
        </p>
      </Card>

      <Section title={t('tripVisaTitle')}>
        <Card>
          <p className="px-4 pt-4 text-body text-slate-800 dark:text-slate-100">
            {fill(t('tripVisaWindow'), { from: dateText(est.visa.earliest), to: dateText(est.visa.latest), planned: dateText(est.visa.planned) })}
          </p>
          <ul className="px-4 py-3 space-y-1.5">
            {est.visaFees.map((f) => (
              <li key={f.travellerId} className="flex items-baseline justify-between gap-3 text-body">
                <span className="text-slate-800 dark:text-slate-100">{nameOf(f.travellerId)}</span>
                <span className="text-right text-slate-700 dark:text-slate-200">
                  {!plan.travellers.find((x) => x.id === f.travellerId)?.visaNeeded
                    ? t('tripVisaNotNeeded')
                    : `${f.eur === 0 ? t('tripVisaFree') : `€${f.eur}`}${f.ageAtApplication === null ? '' : ` · ${fill(t('tripVisaAge'), { n: f.ageAtApplication })}`}`}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </Section>

      <FundCard plan={plan} est={est} t={t} change={change} onNavigate={onNavigate} />

      <Card title={t('tripSources')}>
        <ul className="px-4 pb-4 space-y-1.5 text-footnote text-slate-700 dark:text-slate-200">
          <li>{t('tripRuleFees')}</li>
          <li>{t('tripRuleWindow')}</li>
          <li>{t('tripRulePassport')}</li>
          <li>{t('tripRuleInsurance')}</li>
          {RULES.sources.map((s) => (
            <li key={s.url}>
              <a
                className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {s.label}
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
};

/** The savings goal that pays for the trip: how much is saved, and one tap to create it or bring it in line with the estimate. */
const FundCard: React.FC<Pick<Props, 'plan' | 'est' | 't' | 'change' | 'onNavigate'>> = ({ plan, est, t, change, onNavigate }) => {
  const { data } = useSavings();
  const { save } = useSavingsActions();
  const goal = data?.goals.find((g) => g.id === plan.savingsGoalId);
  const target = est.totalUsd;
  const goalFor = (id: string, base?: SavingsGoal): SavingsGoal => ({
    ...(base ?? { kind: 'sinking' as const, remind: true }),
    id,
    title: base?.title || t('tripCreateGoalTitle'),
    target,
    monthly: est.perMonthUsd,
    dueDate: monthsBefore(est.departure, 1),
  });
  const saved = goal ? balanceOf(goal.entries) : 0;
  const pct = goal && target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;

  const create = async () => {
    const id = newId();
    await save.mutateAsync(goalFor(id));
    change({ ...plan, savingsGoalId: id });
  };
  const sync = () => goal && save.mutate(goalFor(goal.id, goal));

  return (
    <Card title={t('tripFund')} icon={<PiggyBank />}>
      <div className="px-4 pb-4">
        {goal ? (
          <>
            <p className="text-body text-slate-800 dark:text-slate-100">
              {fill(t('tripFundSaved'), { saved: usd(saved), target: usd(goal.target ?? target) })}
            </p>
            <div
              className="mt-2 h-2.5 rounded-full bg-slate-200 dark:bg-white/10"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t('tripFund')}
            >
              <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {Math.round(goal.target ?? 0) !== Math.round(target) && (
                <Button size="sm" variant="secondary" onClick={sync} disabled={save.isPending}>
                  {t('tripFundSync')}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => onNavigate('Board', undefined, undefined, { tab: 'plan', view: 'savings' })}>
                {t('tripFundOpen')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-body text-slate-700 dark:text-slate-200">{t('tripFundNone')}</p>
            <Button className="mt-3" size="sm" variant="secondary" icon={<PiggyBank />} onClick={create} disabled={save.isPending}>
              {t('tripFundCreate')}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
};
