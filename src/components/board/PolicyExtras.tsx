import { formatUsd, yearlyTotals } from '@shared/policy';
import type { PolicyWithPayments } from '@shared/schemas';
import type { TranslateFn } from '@shared/types';
import { Copy, FileText, Image as ImageIcon, Paperclip, Phone, Plus, Trash2 } from 'lucide-react';
import type React from 'react';
import { useRef } from 'react';
import type { usePolicyActions } from '../../hooks/usePolicies';
import { processImageUpload } from '../../services/imageUpload';
import { attachmentUrl } from '../../services/memories';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Button, Card, IconTile, List, ListRow, Section } from '../UI';

const MAX_FILE = 2 * 1024 * 1024; // what one file may weigh, so a phone's photo of a policy still fits

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const copy = async (text: string, t: TranslateFn) => {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('boardCopied'));
  } catch {
    toast(text);
  }
};

/**
 * What to have to hand when dealing with the insurer: the policy card (number to copy), what to say when calling, how
 * much was paid each year, and the files kept with the policy (the schedule, a photo of the card).
 */
export const PolicyExtras: React.FC<{
  policy: PolicyWithPayments;
  kidName?: string;
  t: TranslateFn;
  actions: ReturnType<typeof usePolicyActions>;
  onEdit: () => void;
}> = ({ policy, kidName, t, actions, onEdit }) => {
  const input = useRef<HTMLInputElement>(null);
  const years = yearlyTotals(policy.payments);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const isPdf = file.type === 'application/pdf';
      if (!isPdf && !file.type.startsWith('image/')) return toast(t('planFileKinds'), 'error');
      if (isPdf && file.size > MAX_FILE) return toast(t('planFileBig'), 'error');
      // A photo is shrunk first; a PDF goes as it is.
      const dataUrl = isPdf ? await readAsDataUrl(file) : await processImageUpload(file, { maxDimension: 1600, quality: 0.7 });
      actions.attach.mutate(
        { policyId: policy.id, name: isPdf || /\.jpe?g$/i.test(file.name) ? file.name : `${file.name.replace(/\.[^.]+$/, '')}.jpg`, dataUrl },
        { onSuccess: () => toast(t('planFileAdded')) },
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : t('serverError'), 'error');
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="space-y-3">
      {policy.policyNumber && (
        <button
          type="button"
          onClick={() => copy(policy.policyNumber ?? '', t)}
          aria-label={`${t('planNumber')}: ${policy.policyNumber}. ${t('planTapToCopy')}`}
          className="pop group relative w-full overflow-hidden rounded-3xl bg-tint-sky p-4 text-left transition active:scale-[0.99]"
        >
          <div aria-hidden="true" className="absolute -right-8 -top-10 size-36 rounded-full bg-white/30" />
          <p className="relative text-footnote font-semibold text-ink/70 dark:text-slate-300">{[policy.provider, policy.title].filter(Boolean).join(' · ')}</p>
          <p className="relative mt-3 font-mono text-title tracking-wider tabular-nums text-ink dark:text-white break-all">{policy.policyNumber}</p>
          <div className="relative mt-3 flex items-center justify-between gap-2 text-footnote text-ink/70 dark:text-slate-300">
            <span className="truncate">{kidName ?? ''}</span>
            <span className="inline-flex items-center gap-1 font-semibold">
              <Copy size={14} aria-hidden="true" /> {t('planTapToCopy')}
            </span>
          </div>
        </button>
      )}

      <Card className="!rounded-3xl">
        <div className="flex items-start gap-3">
          <IconTile icon={<Phone />} tone="teal" />
          <div className="min-w-0 flex-1">
            <p className="text-headline text-slate-900 dark:text-white">{t('planCallTitle')}</p>
            {policy.callNotes ? (
              <p className="mt-1 whitespace-pre-line text-body text-slate-700 dark:text-slate-200">{policy.callNotes}</p>
            ) : (
              <p className="mt-1 text-footnote text-slate-500 dark:text-slate-400">{t('planCallEmpty')}</p>
            )}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {policy.callNotes ? (
            <Button variant="outline" size="sm" icon={<Copy />} onClick={() => copy(policy.callNotes ?? '', t)}>
              {t('planCopyNotes')}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" className={policy.callNotes ? '' : 'col-span-2'} onClick={onEdit}>
            {policy.callNotes ? t('planEdit') : t('planCallAdd')}
          </Button>
        </div>
      </Card>

      {years.length > 0 && (
        <Section title={t('planByYear')}>
          <List>
            {years.map((y) => (
              <ListRow key={y.year} title={y.year} subtitle={t('planPaymentsCount').replace('{n}', String(y.count))} trailing={formatUsd(y.total)} />
            ))}
          </List>
        </Section>
      )}

      <Section
        title={t('planFiles')}
        action={
          <Button variant="ghost" size="sm" icon={<Plus />} disabled={actions.attach.isPending} onClick={() => input.current?.click()}>
            {t('planFileAdd')}
          </Button>
        }
      >
        <input ref={input} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        {policy.attachments.length === 0 ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="w-full rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-4 text-left text-footnote text-slate-500 dark:text-slate-400 flex items-center gap-3"
          >
            <Paperclip size={18} aria-hidden="true" /> {t('planFilesEmpty')}
          </button>
        ) : (
          <List>
            {policy.attachments.map((f) => (
              <div key={f.id} className="flex items-center">
                <a href={attachmentUrl(f.id)} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 min-h-[60px]">
                  <IconTile icon={f.mime === 'application/pdf' ? <FileText /> : <ImageIcon />} tone={f.mime === 'application/pdf' ? 'red' : 'blue'} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-medium text-slate-900 dark:text-white">{f.name}</span>
                    <span className="block text-footnote text-slate-500 dark:text-slate-400">{kb(f.size)}</span>
                  </span>
                </a>
                <button
                  type="button"
                  aria-label={`${t('delete')}: ${f.name}`}
                  onClick={async () => {
                    const ok = await ask({
                      title: t('planFileDeleteTitle').replace('{name}', f.name),
                      confirm: t('delete'),
                      cancel: t('cancel'),
                      tone: 'destructive',
                      message: '',
                    });
                    if (ok) actions.detach.mutate({ policyId: policy.id, attachmentId: f.id });
                  }}
                  className="mr-2 size-11 shrink-0 rounded-full flex items-center justify-center text-slate-500 active:bg-slate-100 dark:active:bg-white/5"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </List>
        )}
      </Section>
    </div>
  );
};
