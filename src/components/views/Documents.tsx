import { todayISO } from '@shared/dates';
import { daysLeft, documentStatus, sortDocuments } from '@shared/documents';
import { DOCUMENT_CATEGORIES, type DocumentCategory, type FamilyDocument } from '@shared/records';
import type { Caregiver, TranslateFn } from '@shared/types';
import { AlertTriangle, FileText, Paperclip } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useRecords } from '../../hooks/useRecords';
import { blankDocument, DOC_CATEGORY_KEY, DocumentSheet, personName } from '../documents/DocumentSheet';
import { shortDate } from '../education/shared';
import { Skeleton } from '../Skeleton';
import { AddButton, Badge, Button, Chip, EmptyState, IconTile, List, ListRow, PageHero } from '../UI';

/** The family's documents and when they run out: passports, ID cards, insurance, vehicle and school papers, with a scan or photo of each. */
export const DocumentsView: React.FC<{
  caregivers: Caregiver[];
  t: TranslateFn;
  deepLink?: { id: string; type: string } | null;
  onConsumeDeepLink?: () => void;
}> = ({ caregivers, t, deepLink, onConsumeDeepLink }) => {
  const { data, isPending, isError, refetch } = useRecords(['document']);
  const today = todayISO();
  const [filter, setFilter] = useState<DocumentCategory | ''>('');
  const [sheet, setSheet] = useState<{ doc: FamilyDocument; isNew: boolean } | null>(null);
  const docs = data?.document ?? [];
  useEffect(() => {
    if (!deepLink) return;
    const found = docs.find((d) => d.id === deepLink.id);
    if (found) setSheet({ doc: found, isNew: false });
    if (found || !isPending) onConsumeDeepLink?.();
  }, [deepLink, docs, isPending, onConsumeDeepLink]);

  const shown = useMemo(() => sortDocuments(docs.filter((d) => !filter || d.category === filter)), [docs, filter]);
  const used = useMemo(() => DOCUMENT_CATEGORIES.filter((c) => docs.some((d) => d.category === c)), [docs]);
  const attention = useMemo(() => docs.filter((d) => ['expired', 'soon'].includes(documentStatus(d, today))), [docs, today]);
  const expired = attention.filter((d) => documentStatus(d, today) === 'expired').length;

  if (isPending)
    return (
      <div role="status" aria-busy="true" className="space-y-3">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  if (isError) return <EmptyState title={t('serverError')} action={<Button onClick={() => refetch()}>{t('retry')}</Button>} />;

  return (
    <div className="space-y-4">
      <PageHero
        title={t('documents')}
        subtitle={t('docSubtitle')}
        action={<AddButton text={t('add')} label={t('docAdd')} onClick={() => setSheet({ doc: blankDocument(filter || 'identity'), isNew: true })} />}
      />

      {attention.length > 0 && (
        <p
          role="status"
          className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-footnote font-semibold ${expired ? 'bg-rose-500/10 text-rose-800 dark:text-rose-300' : 'bg-amber-500/15 text-amber-900 dark:text-amber-300'}`}
        >
          <AlertTriangle size={16} aria-hidden="true" />
          {expired ? t('docExpiredNote').replace('{n}', String(expired)) : t('docSoonNote').replace('{n}', String(attention.length))}
        </p>
      )}

      {used.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          <Chip selected={!filter} onClick={() => setFilter('')}>
            {t('all')}
          </Chip>
          {used.map((c) => (
            <Chip key={c} selected={filter === c} onClick={() => setFilter(c)}>
              {t(DOC_CATEGORY_KEY[c])}
            </Chip>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <EmptyState
          icon={<FileText />}
          title={t('docNone')}
          message={t('docNoneHint')}
          action={<AddButton text={t('docAdd')} onClick={() => setSheet({ doc: blankDocument(filter || 'identity'), isNew: true })} />}
        />
      ) : (
        <List>
          {shown.map((d) => {
            const status = documentStatus(d, today);
            const left = daysLeft(d, today);
            const owner = personName(caregivers.find((c) => c.id === d.memberId));
            return (
              <ListRow
                key={d.id}
                leading={<IconTile icon={<FileText />} tone={status === 'expired' ? 'red' : status === 'soon' ? 'amber' : 'blue'} size="sm" />}
                title={
                  <span className="inline-flex items-center gap-1.5">
                    {d.title}
                    {d.fileIds?.length ? <Paperclip size={13} className="text-slate-500" aria-label={t('filesTitle')} /> : null}
                  </span>
                }
                subtitle={[t(DOC_CATEGORY_KEY[d.category]), owner].filter(Boolean).join(' · ')}
                trailing={
                  d.expiry ? (
                    <span className="block">
                      <Badge color={status === 'expired' ? 'red' : status === 'soon' ? 'yellow' : 'green'}>
                        {status === 'expired' ? t('docExpired') : left === 0 ? t('datesToday') : t('datesInDays').replace('{n}', String(left))}
                      </Badge>
                      <span className="mt-0.5 block text-caption text-slate-500 dark:text-slate-400">{shortDate(d.expiry)}</span>
                    </span>
                  ) : (
                    <span className="text-footnote text-slate-500 dark:text-slate-400">{t('docNoExpiry')}</span>
                  )
                }
                onClick={() => setSheet({ doc: d, isNew: false })}
              />
            );
          })}
        </List>
      )}

      {sheet && (
        <DocumentSheet
          key={sheet.doc.id}
          initial={sheet.doc}
          isNew={sheet.isNew}
          live={docs.find((x) => x.id === sheet.doc.id)}
          members={caregivers}
          t={t}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
};
