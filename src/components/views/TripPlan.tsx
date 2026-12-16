import { todayISO } from '@shared/dates';
import type { Caregiver, TranslateFn } from '@shared/types';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useEstimate, useTripPlan, useTripPlanSaver } from '../../hooks/useTripPlan';
import { Skeleton } from '../Skeleton';
import { TripBudget } from '../trip/TripBudget';
import { TripChecklist } from '../trip/TripChecklist';
import { TripDocuments } from '../trip/TripDocuments';
import { TripOverview } from '../trip/TripOverview';
import { TripPlanSettings } from '../trip/TripPlanSettings';
import { PageHero, Segmented } from '../UI';

interface Props {
  caregivers: Caregiver[];
  t: TranslateFn;
  onNavigate: (category: any, id?: string, type?: string, extra?: Record<string, string>) => void;
}

type Tab = 'overview' | 'budget' | 'checklist' | 'documents' | 'plan';

/**
 * The Italy trip: when to go (the year the child turns 6, 9 or 10), what it costs and what to save, the visas, the to-do list and
 * the documents. Every number is an assumption the family can change; changes save as they are made.
 */
export const TripPlanView: React.FC<Props> = ({ caregivers, t, onNavigate }) => {
  const { data, isPending } = useTripPlan();
  const { save } = useTripPlanSaver(t('tripConflict'));
  const [tab, setTab] = useState<Tab>('overview');
  const today = todayISO();
  const birthOf = useMemo(() => {
    const byId = new Map(caregivers.map((c) => [c.id, c.dateOfBirth]));
    return (id: string) => byId.get(id) || undefined;
  }, [caregivers]);
  const plan = data?.plan;
  const est = useEstimate(plan, today, birthOf);

  return (
    <div className="space-y-5">
      <PageHero title={plan?.title || t('tripplan')} subtitle={t('italyTripDesc')} />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('tripTabOverview') },
          { value: 'budget', label: t('tripTabBudget') },
          { value: 'checklist', label: t('tripTabChecklist') },
          { value: 'documents', label: t('tripTabDocuments') },
          { value: 'plan', label: t('tripTabPlan') },
        ]}
      />
      {!plan || !est ? (
        <div role="status" aria-busy={isPending} aria-label={t('loading')} className="space-y-4">
          <Skeleton className="h-40 w-full !rounded-3xl" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : tab === 'overview' ? (
        <TripOverview plan={plan} est={est} today={today} caregivers={caregivers} t={t} change={save} onNavigate={onNavigate} />
      ) : tab === 'budget' ? (
        <TripBudget plan={plan} est={est} t={t} change={save} onOpenPlan={() => setTab('plan')} />
      ) : tab === 'checklist' ? (
        <TripChecklist plan={plan} est={est} today={today} t={t} change={save} />
      ) : tab === 'documents' ? (
        <TripDocuments plan={plan} est={est} t={t} change={save} />
      ) : (
        <TripPlanSettings plan={plan} caregivers={caregivers} today={today} t={t} change={save} onNavigate={onNavigate} />
      )}
    </div>
  );
};
