import { allowanceText, balanceText } from '@shared/pocket';
import type { TranslateFn } from '@shared/types';
import { PiggyBank } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { usePocket } from '../../hooks/usePocket';
import { PocketHistory, RequestRows } from '../pocket/PocketParts';
import { AskSheet } from '../pocket/PocketSheets';
import { Skeleton } from '../Skeleton';
import { Button, Card, EmptyState, PageHero } from '../UI';

/** A child's own pocket: what is in it, the weekly allowance, what they asked for, and a way to ask. Nobody else's pocket is here. */
export const ChildPocketView: React.FC<{ t: TranslateFn; lang: 'en' | 'km' }> = ({ t, lang }) => {
  const { data, isPending, isError, refetch } = usePocket();
  const [asking, setAsking] = useState(false);
  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-32 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;
  const me = data?.children[0];
  if (!me) return <EmptyState icon={<PiggyBank />} title={t('pocket')} message={t('pmNoAllowance')} />;

  return (
    <div className="space-y-5">
      <PageHero title={t('pocket')} subtitle={t('pmChildHint')} />
      <Card tone="lavender" className="!rounded-3xl p-5">
        <p className="text-footnote font-medium text-slate-600 dark:text-slate-300">{t('pmInPocket')}</p>
        <p className="mt-1 text-large-title tabular-nums text-ink dark:text-white">{balanceText(me.balances)}</p>
        <p className="mt-1 text-footnote text-slate-600 dark:text-slate-300">{me.plan?.active ? allowanceText(me.plan, lang) : t('pmNoAllowance')}</p>
        <Button className="mt-4 w-full" onClick={() => setAsking(true)}>
          {t('pmAsk')}
        </Button>
      </Card>

      {me.requests.length > 0 && (
        <section className="space-y-1.5">
          <h2 className="px-1 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('pmYourRequests')}</h2>
          <RequestRows requests={me.requests} t={t} />
        </section>
      )}
      <section className="space-y-1.5">
        <h2 className="px-1 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('pmLatest')}</h2>
        <PocketHistory entries={me.entries} t={t} />
      </section>

      {asking && <AskSheet child={me} t={t} onClose={() => setAsking(false)} />}
    </div>
  );
};
