import { todayISO } from '@shared/dates';
import { boughtItems, openItems, type Supply, sortedSupplies, splitItems, supplyState } from '@shared/shopping';
import type { TranslateFn } from '@shared/types';
import { Check, Circle, PackageOpen, Plus, ShoppingCart, Undo2, X } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { useBought } from '../../hooks/useShopping';
import { newId } from '../../services/id';
import { Skeleton } from '../Skeleton';
import { blankSupply, SupplySheet } from '../shopping/SupplySheet';
import { Button, EmptyState, IconButton, IconTile, Input, List, ListRow, PageHero, Section } from '../UI';

const fill = (text: string, n: number) => text.replace('{n}', String(Math.abs(n)));

/**
 * The family's shopping list and the home supplies behind it. Type what to buy (several at once, separated by commas) and tick it when
 * it is in the basket; a supply (rice, gas, soap) says how long one lot lasts and goes on the list a few days before it runs out.
 * Parents only; in Telegram, /buy and /list do the same.
 */
export const ShoppingView: React.FC<{ t: TranslateFn; userName: string }> = ({ t, userName }) => {
  const { data, isPending, isError, refetch } = useRecords(['shoppingItem', 'supply']);
  const actions = useRecordActions();
  const bought = useBought();
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<{ supply: Supply; isNew: boolean } | null>(null);
  const today = todayISO();

  const items = data?.shoppingItem ?? [];
  const open = useMemo(() => openItems(items), [items]);
  const done = useMemo(() => boughtItems(items), [items]);
  const supplies = useMemo(() => sortedSupplies(data?.supply ?? [], today), [data, today]);

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-32 w-full !rounded-3xl" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  const add = () => {
    const waiting = new Set(open.map((i) => i.title.toLowerCase()));
    const start = Date.now();
    const fresh = splitItems(text).filter((title) => !waiting.has(title.toLowerCase()));
    for (const [i, title] of fresh.entries())
      actions.save('shoppingItem', { id: newId(), title, done: false, addedBy: userName, addedOn: today, addedAt: new Date(start + i).toISOString() });
    setText('');
  };
  const buySupply = (s: Supply) => {
    const waiting = open.find((i) => i.supplyId === s.id);
    if (waiting) bought.mutate({ id: waiting.id, bought: true });
    else actions.save('supply', { ...s, lastBought: today });
  };
  const when = (s: Supply) => {
    const { days } = supplyState(s, today);
    return days > 0 ? fill(t('shRunsOut'), days) : days === 0 ? t('shRunsOutToday') : fill(t('shPastDue'), days);
  };

  return (
    <div className="space-y-5">
      <PageHero title={t('shopping')} subtitle={t('shSubtitle')} />

      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div className="min-w-0 flex-1">
          <Input label={t('shAddLabel')} value={text} maxLength={400} placeholder={t('shAddHint')} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button type="submit" className="mb-4" icon={<Plus />} aria-label={t('add')} disabled={!text.trim()} />
      </form>

      <Section title={`${t('shToBuy')}${open.length ? ` (${open.length})` : ''}`}>
        {open.length === 0 ? (
          <EmptyState icon={<ShoppingCart />} title={t('shEmptyTitle')} message={t('shEmptyMsg')} />
        ) : (
          <List>
            {open.map((i) => (
              <ListRow
                key={i.id}
                leading={
                  <IconButton
                    label={`${t('shMarkBought')}: ${i.title}`}
                    icon={<Circle />}
                    variant="tinted"
                    size="sm"
                    onClick={() => bought.mutate({ id: i.id, bought: true })}
                  />
                }
                title={i.title}
                subtitle={i.supplyId ? t('shSupplies') : i.addedBy || undefined}
                trailing={
                  <IconButton
                    label={`${t('shRemove')}: ${i.title}`}
                    icon={<X />}
                    variant="plain"
                    size="sm"
                    onClick={() => actions.remove('shoppingItem', i.id)}
                  />
                }
              />
            ))}
          </List>
        )}
      </Section>

      <Section
        title={t('shSupplies')}
        action={
          <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => setSheet({ supply: blankSupply(), isNew: true })}>
            {t('shSupplyAdd')}
          </Button>
        }
      >
        {supplies.length === 0 ? (
          <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('shNoSupplies')}</p>
        ) : (
          <List>
            {supplies.map((s) => {
              const { state } = supplyState(s, today);
              return (
                <ListRow
                  key={s.id}
                  leading={<IconTile icon={<PackageOpen />} tone={state === 'due' ? 'red' : state === 'soon' ? 'amber' : 'teal'} size="sm" />}
                  title={s.name}
                  subtitle={`${fill(t('shEvery'), s.everyDays)} · ${when(s)}`}
                  trailing={
                    <Button size="sm" variant={state === 'ok' ? 'ghost' : 'secondary'} icon={<Check />} onClick={() => buySupply(s)}>
                      {t('shBoughtNow')}
                    </Button>
                  }
                  onClick={() => setSheet({ supply: s, isNew: false })}
                />
              );
            })}
          </List>
        )}
      </Section>

      {done.length > 0 && (
        <Section title={t('shBought')}>
          <List>
            {done.map((i) => (
              <ListRow
                key={i.id}
                leading={<IconTile icon={<Check />} tone="green" size="sm" />}
                title={<span className="text-slate-500 line-through dark:text-slate-400">{i.title}</span>}
                trailing={
                  <Button size="sm" variant="ghost" icon={<Undo2 />} onClick={() => bought.mutate({ id: i.id, bought: false })}>
                    {t('shPutBack')}
                  </Button>
                }
              />
            ))}
          </List>
        </Section>
      )}

      <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('shTelegramHint')}</p>
      {sheet && <SupplySheet key={sheet.supply.id} initial={sheet.supply} isNew={sheet.isNew} t={t} onClose={() => setSheet(null)} />}
    </div>
  );
};
