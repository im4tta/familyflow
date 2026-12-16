import { childName } from '@shared/children';
import { todayISO } from '@shared/dates';
import type { Settlement, SharedCost } from '@shared/records';
import { allSettled, balances, MONEYS, moneyText, nameKey, settleUp, toMinor } from '@shared/sharedCosts';
import type { Caregiver, TranslateFn } from '@shared/types';
import { ArrowRight, Check, HandCoins, Plus, Receipt } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { shortDate } from '../education/shared';
import { Skeleton } from '../Skeleton';
import { blankCost, CostSheet, uniqueNames } from '../sharedcosts/CostSheet';
import { blankPayment, PaymentSheet } from '../sharedcosts/PaymentSheet';
import { AddButton, Badge, Button, Card, EmptyState, IconTile, List, ListRow, PageHero, Section } from '../UI';

const fill = (text: string, values: Record<string, string>) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), text);

/**
 * Shared costs: when one person pays for something several people share (the electricity for the whole house, a gift, a trip), add it
 * here with who shares it. The screen works out who owes whom, in dollars and riel separately, and the fewest payments that settle it.
 * Parents only.
 */
export const SharedCostsView: React.FC<{ caregivers: Caregiver[]; t: TranslateFn }> = ({ caregivers, t }) => {
  const { data, isPending, isError, refetch } = useRecords(['sharedCost', 'settlement']);
  const actions = useRecordActions();
  const [costSheet, setCostSheet] = useState<{ cost: SharedCost; isNew: boolean } | null>(null);
  const [paySheet, setPaySheet] = useState<{ payment: Settlement; isNew: boolean } | null>(null);

  const costs = useMemo(() => [...(data?.sharedCost ?? [])].sort((a, b) => b.date.localeCompare(a.date)), [data]);
  const payments = useMemo(() => [...(data?.settlement ?? [])].sort((a, b) => b.date.localeCompare(a.date)), [data]);
  const books = useMemo(() => balances(costs, payments), [costs, payments]);
  // The adults first (children do not share bills), then whoever else has been used.
  const people = useMemo(
    () =>
      uniqueNames([
        ...caregivers.filter((c) => c.role !== 'Child').map((c) => childName(c)),
        ...costs.flatMap((c) => [c.paidBy, ...c.parts.map((p) => p.name)]),
        ...payments.flatMap((p) => [p.from, p.to]),
      ]),
    [caregivers, costs, payments],
  );

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-32 w-full !rounded-3xl" />
        <Skeleton className="h-24 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  const empty = costs.length === 0 && payments.length === 0;
  const square = allSettled(books);
  const markPaid = (from: string, to: string, amount: number, currency: Settlement['currency']) =>
    actions.save('settlement', { id: newId(), date: todayISO(), from, to, amount, currency, note: null });

  return (
    <div className="space-y-5">
      <PageHero
        title={t('sharedcosts')}
        subtitle={t('scSubtitle')}
        action={<AddButton text={t('add')} label={t('scAdd')} onClick={() => setCostSheet({ cost: blankCost(people), isNew: true })} />}
      />

      {empty ? (
        <EmptyState icon={<HandCoins />} title={t('scEmptyTitle')} message={t('scEmptyMsg')} />
      ) : (
        <Section title={t('scBalances')}>
          {square ? (
            <Card className="!rounded-3xl">
              <p className="flex items-center gap-2 text-body font-medium text-emerald-700 dark:text-emerald-400">
                <Check aria-hidden="true" size={18} /> {t('scAllSquare')}
              </p>
            </Card>
          ) : (
            MONEYS.map((currency) => {
              const list = (books[currency] ?? []).filter((b) => b.net !== 0);
              if (!list.length) return null;
              const transfers = settleUp(list, currency);
              return (
                <Card key={currency} title={currency === 'USD' ? '$ USD' : '៛ KHR'} className="!rounded-3xl">
                  <ul className="space-y-1.5">
                    {list.map((b) => (
                      <li key={nameKey(b.name)} className="flex items-center justify-between gap-3">
                        <span className="truncate text-body text-slate-900 dark:text-white">{b.name}</span>
                        <Badge color={b.net < 0 ? 'orange' : 'green'}>
                          {fill(t(b.net < 0 ? 'scOwesShort' : 'scIsOwedShort'), { amount: moneyText(Math.abs(b.net), currency) })}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                  <h3 className="mb-1 mt-4 text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('scSettleUp')}</h3>
                  <ul className="space-y-2">
                    {transfers.map((s) => (
                      <li key={`${s.from}-${s.to}`} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 text-body text-slate-900 dark:text-white">
                          {fill(t('scPays'), { from: s.from, to: s.to, amount: moneyText(toMinor(s.amount, currency), currency) })}
                        </span>
                        <Button size="sm" variant="secondary" icon={<Check />} onClick={() => markPaid(s.from, s.to, s.amount, currency)}>
                          {t('scMarkPaid')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })
          )}
          <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('scTelegramHint')}</p>
        </Section>
      )}

      {costs.length > 0 && (
        <Section title={t('scCosts')}>
          <List>
            {costs.map((c) => (
              <ListRow
                key={c.id}
                leading={<IconTile icon={<Receipt />} tone="amber" size="sm" />}
                title={c.title}
                subtitle={`${fill(t('scPaidBy'), { name: c.paidBy })} · ${fill(t('scSharedBy'), { n: String(c.parts.length) })} · ${shortDate(c.date)}`}
                trailing={moneyText(toMinor(c.amount, c.currency), c.currency)}
                onClick={() => setCostSheet({ cost: c, isNew: false })}
              />
            ))}
          </List>
        </Section>
      )}

      {!empty && (
        <Section
          title={t('scPayments')}
          action={
            <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => setPaySheet({ payment: blankPayment(), isNew: true })}>
              {t('scPayAdd')}
            </Button>
          }
        >
          {payments.length > 0 && (
            <List>
              {payments.map((p) => (
                <ListRow
                  key={p.id}
                  leading={<IconTile icon={<ArrowRight />} tone="green" size="sm" />}
                  title={fill(t('scPaidTo'), { from: p.from, to: p.to })}
                  subtitle={shortDate(p.date)}
                  trailing={moneyText(toMinor(p.amount, p.currency), p.currency)}
                  onClick={() => setPaySheet({ payment: p, isNew: false })}
                />
              ))}
            </List>
          )}
        </Section>
      )}

      {costSheet && (
        <CostSheet key={costSheet.cost.id} initial={costSheet.cost} isNew={costSheet.isNew} people={people} t={t} onClose={() => setCostSheet(null)} />
      )}
      {paySheet && (
        <PaymentSheet key={paySheet.payment.id} initial={paySheet.payment} isNew={paySheet.isNew} people={people} t={t} onClose={() => setPaySheet(null)} />
      )}
    </div>
  );
};
