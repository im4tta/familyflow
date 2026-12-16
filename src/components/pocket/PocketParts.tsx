import type { PocketEntry, PocketRequest } from '@shared/pocket';
import { type Money, moneyText, toMinor } from '@shared/sharedCosts';
import type { TranslateFn } from '@shared/types';
import { ArrowDownRight, ArrowUpRight, PiggyBank } from 'lucide-react';
import type React from 'react';
import { shortDate } from '../education/shared';
import { Badge, IconTile, List, ListRow } from '../UI';

export const amountText = (a: { amount: number; currency: Money }) => moneyText(toMinor(a.amount, a.currency), a.currency);

const KIND_KEY = { allowance: 'pmKindAllowance', bonus: 'pmKindBonus', spend: 'pmKindSpend', deduct: 'pmKindDeduct' } as const;
const IN = new Set(['allowance', 'bonus']);

/** What came in and went out, newest first. A row can be opened (a parent taking an entry back). */
export const PocketHistory: React.FC<{ entries: PocketEntry[]; t: TranslateFn; limit?: number; onOpen?: (e: PocketEntry) => void }> = ({
  entries,
  t,
  limit = 8,
  onOpen,
}) =>
  entries.length === 0 ? (
    <p className="px-1 text-footnote text-slate-500 dark:text-slate-400">{t('pmNothing')}</p>
  ) : (
    <List>
      {entries.slice(0, limit).map((e) => (
        <ListRow
          key={e.id}
          leading={<IconTile icon={IN.has(e.kind) ? <ArrowDownRight /> : <ArrowUpRight />} tone={IN.has(e.kind) ? 'green' : 'orange'} size="sm" />}
          title={e.note || t(KIND_KEY[e.kind])}
          subtitle={`${t(KIND_KEY[e.kind])} · ${shortDate(e.date)}`}
          trailing={`${IN.has(e.kind) ? '+' : '−'}${amountText(e)}`}
          onClick={onOpen && e.kind !== 'allowance' ? () => onOpen(e) : undefined}
        />
      ))}
    </List>
  );

const STATUS = { pending: ['gray', 'pmStatusPending'], approved: ['green', 'pmStatusApproved'], declined: ['orange', 'pmStatusDeclined'] } as const;

/** What a child asked for and how it went. */
export const RequestRows: React.FC<{ requests: PocketRequest[]; t: TranslateFn }> = ({ requests, t }) =>
  requests.length === 0 ? null : (
    <List>
      {requests.map((r) => (
        <ListRow
          key={r.id}
          leading={<IconTile icon={<PiggyBank />} tone="primary" size="sm" />}
          title={r.title}
          subtitle={`${amountText(r)} · ${shortDate(r.date)}${r.reply ? ` · “${r.reply}”` : ''}`}
          trailing={<Badge color={STATUS[r.status][0]}>{t(STATUS[r.status][1])}</Badge>}
        />
      ))}
    </List>
  );
