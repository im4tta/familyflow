import { allowanceText, balanceText, type PocketChild, type PocketEntry } from '@shared/pocket';
import type { TranslateFn } from '@shared/types';
import { Check, Minus, PiggyBank, Plus, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { usePocket, usePocketActions } from '../../hooks/usePocket';
import { ask } from '../Dialog';
import { amountText, PocketHistory } from '../pocket/PocketParts';
import { AllowanceSheet, MoneySheet } from '../pocket/PocketSheets';
import { Skeleton } from '../Skeleton';
import { Button, Card, EmptyState, PageHero } from '../UI';

type Sheet = { kind: 'allowance' | 'bonus' | 'deduct'; child: PocketChild };

/**
 * Pocket money, for parents: each child's balance and weekly allowance, the requests waiting for an answer (approving takes the money
 * out of the pocket), and what came in and went out. A child sees only their own pocket, in their own screen.
 */
export const PocketMoneyView: React.FC<{ t: TranslateFn; lang: 'en' | 'km' }> = ({ t, lang }) => {
  const { data, isPending, isError, refetch } = usePocket();
  const actions = usePocketActions();
  const [sheet, setSheet] = useState<Sheet | null>(null);

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-40 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;
  const children = data?.children ?? [];

  const takeBack = async (e: PocketEntry) => {
    if (!(await ask({ title: `${e.note || amountText(e)}`, message: t('deleteMessage'), confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' })))
      return;
    actions.removeEntry.mutate(e.id);
  };

  return (
    <div className="space-y-5">
      <PageHero title={t('pocket')} subtitle={t('pmSubtitle')} />

      {children.length === 0 ? (
        <EmptyState icon={<PiggyBank />} title={t('pmNoChildTitle')} message={t('pmNoChildMsg')} />
      ) : (
        children.map((c) => {
          const waiting = c.requests.filter((r) => r.status === 'pending');
          return (
            <Card key={c.username} className="!rounded-3xl">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-headline text-slate-900 dark:text-white">{c.name}</p>
                  <p className="text-footnote text-slate-600 dark:text-slate-300">
                    {c.plan ? `${allowanceText(c.plan, lang)}${c.plan.active ? '' : ` (${t('pmPaused')})`}` : t('pmNoAllowance')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-title tabular-nums text-slate-900 dark:text-white">{balanceText(c.balances)}</p>
                  <p className="text-caption text-slate-500 dark:text-slate-400">{t('pmInPocket')}</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setSheet({ kind: 'bonus', child: c })}>
                  {t('pmAdd')}
                </Button>
                <Button size="sm" variant="secondary" icon={<Minus />} onClick={() => setSheet({ kind: 'deduct', child: c })}>
                  {t('pmTake')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSheet({ kind: 'allowance', child: c })}>
                  {t('pmSetAllowance')}
                </Button>
              </div>

              {waiting.length > 0 && (
                <div className="mt-4 space-y-2">
                  <h3 className="text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('pmWaitingYou')}</h3>
                  {waiting.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-primary/5 px-3 py-2 dark:bg-primary/10">
                      <span className="min-w-0 text-body text-slate-900 dark:text-white">
                        {r.title} · <strong>{amountText(r)}</strong>
                      </span>
                      <span className="flex gap-2">
                        <Button size="sm" icon={<Check />} onClick={() => actions.answer.mutate({ id: r.id, approve: true })}>
                          {t('pmApprove')}
                        </Button>
                        <Button size="sm" variant="secondary" icon={<X />} onClick={() => actions.answer.mutate({ id: r.id, approve: false })}>
                          {t('pmDecline')}
                        </Button>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <h3 className="mb-1.5 mt-4 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('pmLatest')}</h3>
              <PocketHistory entries={c.entries} t={t} limit={5} onOpen={takeBack} />
            </Card>
          );
        })
      )}
      {children.length > 0 && <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('pmTelegramHint')}</p>}

      {sheet?.kind === 'allowance' && <AllowanceSheet key={sheet.child.username} child={sheet.child} lang={lang} t={t} onClose={() => setSheet(null)} />}
      {(sheet?.kind === 'bonus' || sheet?.kind === 'deduct') && (
        <MoneySheet key={`${sheet.child.username}-${sheet.kind}`} child={sheet.child} kind={sheet.kind} t={t} onClose={() => setSheet(null)} />
      )}
    </div>
  );
};
