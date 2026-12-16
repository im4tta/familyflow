import type { CollectionName } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { useQuery } from '@tanstack/react-query';
import { FileText, Image as ImageIcon, Paperclip, Plus, Trash2 } from 'lucide-react';
import type React from 'react';
import { useRef } from 'react';
import { useRecordActions } from '../hooks/useRecords';
import { processImageUpload } from '../services/imageUpload';
import { attachmentUrl } from '../services/memories';
import { fetchRecordFiles } from '../services/records';
import { ask } from './Dialog';
import { toast } from './Toast';
import { Button, IconTile, List } from './UI';

const MAX_PDF = 2 * 1024 * 1024; // what one PDF may weigh; a phone's photo is shrunk before it is sent

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * The photos and PDFs kept with a record (a homework sheet, a school report, a passport scan). A file can only be attached to a
 * record that exists, so for a new one `ensureSaved` saves it first (and says whether that worked).
 */
export const RecordFiles: React.FC<{
  collection: CollectionName;
  recordId: string;
  /** The record's file ids, so the list is read again whenever they change. */
  fileIds: readonly string[];
  isNew: boolean;
  ensureSaved: () => Promise<boolean>;
  t: TranslateFn;
}> = ({ collection, recordId, fileIds, isNew, ensureSaved, t }) => {
  const input = useRef<HTMLInputElement>(null);
  const actions = useRecordActions();
  const files = useQuery({
    queryKey: ['record-files', collection, recordId, fileIds.join(',')],
    queryFn: () => fetchRecordFiles(collection, recordId),
    enabled: fileIds.length > 0,
  });
  const list = fileIds.length ? (files.data?.files ?? []) : [];

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const isPdf = file.type === 'application/pdf';
      if (!isPdf && !file.type.startsWith('image/')) return toast(t('planFileKinds'), 'error');
      if (isPdf && file.size > MAX_PDF) return toast(t('planFileBig'), 'error');
      const dataUrl = isPdf ? await readAsDataUrl(file) : await processImageUpload(file, { maxDimension: 1600, quality: 0.7 });
      if (!(await ensureSaved())) return;
      const name = isPdf || /\.jpe?g$/i.test(file.name) ? file.name : `${file.name.replace(/\.[^.]+$/, '')}.jpg`;
      actions.attach(collection, recordId, name, dataUrl, () => toast(t('planFileAdded')));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('serverError'), 'error');
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  const remove = async (id: string, name: string) => {
    if (!(await ask({ title: t('planFileDeleteTitle').replace('{name}', name), confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.detach(collection, recordId, id);
  };

  return (
    <div className="mb-4">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className="text-footnote font-semibold text-slate-600 dark:text-slate-300">{t('filesTitle')}</span>
        <Button variant="ghost" size="sm" icon={<Plus />} disabled={actions.uploading || (list.length >= 5 && !isNew)} onClick={() => input.current?.click()}>
          {t('planFileAdd')}
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        className="sr-only"
        aria-label={t('planFileAdd')}
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {list.length === 0 ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="w-full rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-3 text-left text-footnote text-slate-500 dark:text-slate-400 flex items-center gap-3"
        >
          <Paperclip size={18} aria-hidden="true" /> {t(isNew ? 'filesSaveFirst' : 'filesEmpty')}
        </button>
      ) : (
        <List>
          {list.map((f) => (
            <div key={f.id} className="flex items-center">
              <a href={attachmentUrl(f.id)} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 min-h-[56px]">
                <IconTile icon={f.mime === 'application/pdf' ? <FileText /> : <ImageIcon />} tone={f.mime === 'application/pdf' ? 'red' : 'blue'} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium text-slate-900 dark:text-white">{f.name}</span>
                  <span className="block text-footnote text-slate-500 dark:text-slate-400">{size(f.size)}</span>
                </span>
              </a>
              <button
                type="button"
                onClick={() => remove(f.id, f.name)}
                aria-label={`${t('delete')} ${f.name}`}
                className="mr-2 inline-flex size-11 items-center justify-center rounded-full text-slate-500 hover:text-rose-600"
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </div>
          ))}
        </List>
      )}
    </div>
  );
};
