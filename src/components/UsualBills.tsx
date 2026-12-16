import type { TranslateFn } from '@shared/types';
import { type Payment, type UsualBill, usualAmountText, usualBills, usualState } from '@shared/usualBills';
import { CalendarClock } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { Badge, Card, IconTile, List, ListRow } from './UI';

const BADGE = { paid: 'green', later: 'gray', soon: 'blue', due: 'orange', late: 'red' } as const;

/**
 * Bills the family pays every month, from what they have already paid: the usual day and about how much, and where each stands this
 * month. Nothing to set up; a bill shows once it has been paid in three different months.
 */
export const UsualBillsCard: React.FC<{ payments: readonly Payment[]; today: string; t: TranslateFn }> = ({ payments, today, t }) => {
  const rows = useMemo(() => usualBills(payments, today).map((b: UsualBill) => ({ bill: b, ...usualState(b, payments, today) })), [payments, today]);
  if (!rows.length) return null;
  return (
    <Card title={t('usualTitle')} icon={<CalendarClock />}>
      <List>
        {rows.map(({ bill, state, days }) => (
          <ListRow
            key={bill.key}
            leading={<IconTile icon={<CalendarClock />} tone={state === 'late' ? 'red' : state === 'paid' ? 'green' : 'blue'} size="sm" />}
            title={bill.title}
            subtitle={t('usualAround').replace('{day}', String(bill.day)).replace('{amount}', usualAmountText(bill))}
            trailing={<Badge color={BADGE[state]}>{state === 'soon' && days > 0 ? t('usualInDays').replace('{n}', String(days)) : t(`usual_${state}`)}</Badge>}
          />
        ))}
      </List>
      <p className="px-4 pb-3 pt-1 text-footnote text-slate-500 dark:text-slate-400">{t('usualHint')}</p>
    </Card>
  );
};
