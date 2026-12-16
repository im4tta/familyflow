import { boardDay } from '@shared/board';
import { addMonths, parseISODate, toISODate } from '@shared/dates';
import { isRealDate } from '@shared/policy';
import type { Memory } from '@shared/schemas';
import { Camera, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { useMemories, useMemoryActions } from '../../hooks/useMemories';
import { processImageUpload } from '../../services/imageUpload';
import { attachmentUrl } from '../../services/memories';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Button, Card, Chip, DatePicker, EmptyState, Modal, Section, TextArea, uiLocale } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { CountUp } from './motion';
import { newId } from './parts';

const KINDS = ['moment', 'deed', 'milestone'] as const;
const date = (iso: string) => parseISODate(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

interface Draft {
  id: string;
  caption: string;
  date: string;
  kind: Memory['kind'];
  /** A photo picked now (a data URL); the one already saved is `photoId`. */
  photo: string | null;
  photoId: string | null;
}

/** Family Board → Progress: the year so far, and the memory book of photos and words worth keeping. */
export const MemoryBook: React.FC<BoardTabProps> = ({ board, kids, childId, t, today }) => {
  const query = useMemories();
  const actions = useMemoryActions();
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const [draft, setDraft] = useState<Draft | null>(null);
  const [viewing, setViewing] = useState<Memory | null>(null);

  const mine = (query.data?.memories ?? []).filter((m) => m.childId === kid.id);
  const newMemory = () => setDraft({ id: newId('mem'), caption: '', date: today, kind: 'moment', photo: null, photoId: null });

  // The year since the last birthday: what the board saw, and the photos taken in it.
  const dob = kid.dateOfBirth;
  const since = dob && kid.age !== null ? toISODate(addMonths(parseISODate(dob.slice(0, 10)), kid.age * 12)) : null;
  const inYear = (iso: string) => !!since && iso >= since && iso <= today;
  const activity = since ? board.activity.filter((e) => e.childId === kid.id && inYear(boardDay(e.at))) : [];
  const earning = activity.filter((e) => e.kind === 'job' || e.kind === 'merit' || e.kind === 'bonus');
  const yearMemories = mine.filter((m) => inYear(m.date));
  const stats: [number, string][] = [
    [earning.reduce((s, e) => s + e.points, 0), t('boardPts')],
    [activity.filter((e) => e.kind === 'job' && e.category === 'role').length, t('recapDuties')],
    [activity.filter((e) => e.kind === 'merit').length, t('meetDeeds')],
    [yearMemories.length, t('recapMemories')],
  ];

  return (
    <>
      {since && kid.age !== null && (
        <Card tone="mint" className="!rounded-3xl">
          <p className="flex items-center gap-1.5 text-footnote font-semibold text-ink/70 dark:text-slate-300">
            <Sparkles size={15} aria-hidden="true" /> {t('recapEyebrow')}
          </p>
          <p className="mt-0.5 text-title text-ink dark:text-white">{t('recapTitle').replace('{name}', kid.short).replace('{age}', String(kid.age))}</p>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            {stats.map(([n, label]) => (
              <div key={label} className="rounded-2xl bg-raised/80 dark:bg-white/[0.06] px-1 py-2">
                <p className="text-title tabular-nums text-ink dark:text-white leading-none">
                  <CountUp value={n} ms={900} />
                </p>
                <p className="mt-1 text-caption text-ink/70 dark:text-slate-300 line-clamp-2">{label}</p>
              </div>
            ))}
          </div>
          {yearMemories.some((m) => m.photoId) && (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {yearMemories
                .filter((m) => m.photoId)
                .slice(0, 6)
                .map((m) => (
                  <button key={m.id} type="button" onClick={() => setViewing(m)} className="size-16 shrink-0 overflow-hidden rounded-2xl">
                    <img src={attachmentUrl(m.photoId ?? '')} alt={m.caption} loading="lazy" className="size-full object-cover" />
                  </button>
                ))}
            </div>
          )}
          <p className="mt-3 text-caption text-ink/70 dark:text-slate-400">{t('recapSince').replace('{date}', date(since))}</p>
        </Card>
      )}

      <Section
        title={t('memTitle')}
        action={
          <Button size="sm" icon={<Plus />} onClick={newMemory}>
            {t('add')}
          </Button>
        }
      >
        {mine.length === 0 ? (
          <div className="glass-panel rounded-3xl">
            <EmptyState icon={<Camera />} title={t('memEmpty')} message={t('memEmptyMsg')} action={<Button onClick={newMemory}>{t('memAdd')}</Button>} />
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {mine.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewing(m)}
                className="relative aspect-square overflow-hidden rounded-2xl bg-tint-rose dark:bg-tint-rose-dark text-left"
              >
                {m.photoId ? (
                  <img src={attachmentUrl(m.photoId)} alt={m.caption} loading="lazy" className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center p-2 text-footnote font-medium text-ink dark:text-white line-clamp-5">{m.caption}</span>
                )}
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1 pt-4 text-[11px] font-semibold text-white">
                  {date(m.date)}
                </span>
              </button>
            ))}
          </div>
        )}
      </Section>

      {viewing && (
        <Modal isOpen onClose={() => setViewing(null)} title={date(viewing.date)}>
          {viewing.photoId && <img src={attachmentUrl(viewing.photoId)} alt={viewing.caption} className="mb-3 w-full rounded-2xl" />}
          <p className="text-body text-slate-800 dark:text-slate-100 whitespace-pre-line">{viewing.caption}</p>
          <p className="mt-2 text-footnote text-slate-500 dark:text-slate-400">{[t(`memKind_${viewing.kind}`), viewing.by].filter(Boolean).join(' · ')}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setDraft({ id: viewing.id, caption: viewing.caption, date: viewing.date, kind: viewing.kind, photo: null, photoId: viewing.photoId });
                setViewing(null);
              }}
            >
              {t('edit')}
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 />}
              onClick={async () => {
                const ok = await ask({
                  title: t('memDeleteTitle'),
                  message: t('memDeleteMsg'),
                  confirm: t('delete'),
                  cancel: t('cancel'),
                  tone: 'destructive',
                });
                if (!ok) return;
                actions.remove.mutate(viewing.id);
                setViewing(null);
              }}
            >
              {t('delete')}
            </Button>
          </div>
        </Modal>
      )}

      {draft && (
        <MemoryForm
          key={draft.id}
          initial={draft}
          isNew={!mine.some((m) => m.id === draft.id)}
          today={today}
          t={t}
          saving={actions.save.isPending}
          onClose={() => setDraft(null)}
          onSave={(d) =>
            actions.save.mutate(
              { id: d.id, childId: kid.id, date: d.date, caption: d.caption.trim(), kind: d.kind, photo: d.photo },
              {
                onSuccess: () => {
                  toast(t('memSaved'));
                  setDraft(null);
                },
              },
            )
          }
        />
      )}
    </>
  );
};

const MemoryForm: React.FC<{
  initial: Draft;
  isNew: boolean;
  /** The family's day (Phnom Penh), which is not the date on a phone that is somewhere else. */
  today: string;
  t: BoardTabProps['t'];
  saving: boolean;
  onClose: () => void;
  onSave: (d: Draft) => void;
}> = ({ initial, isNew, today, t, saving, onClose, onSave }) => {
  const [d, setD] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const hasPhoto = !!d.photo || !!d.photoId;
  const valid = (d.caption.trim() !== '' || hasPhoto) && isRealDate(d.date) && d.date <= today;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const photo = await processImageUpload(file, { maxDimension: 1200, quality: 0.7 });
      setD((prev) => ({ ...prev, photo }));
    } catch (e) {
      toast(e instanceof Error ? e.message : t('serverError'), 'error');
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={isNew ? t('memAdd') : t('edit')}
      footer={
        <Button size="lg" className="w-full" disabled={!valid || saving} onClick={() => onSave(d)}>
          {t('save')}
        </Button>
      }
    >
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {hasPhoto ? (
        <div className="relative mb-4">
          <img src={d.photo ?? attachmentUrl(d.photoId ?? '')} alt="" className="max-h-72 w-full rounded-2xl object-cover" />
          <button
            type="button"
            aria-label={t('delete')}
            onClick={() => setD((prev) => ({ ...prev, photo: null, photoId: null }))}
            className="absolute right-2 top-2 size-8 rounded-full bg-ink/80 text-white flex items-center justify-center"
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <Button variant="outline" className="mb-4 w-full" size="lg" icon={<Camera />} onClick={() => input.current?.click()}>
          {t('memAddPhoto')}
        </Button>
      )}
      <TextArea
        label={t('memCaption')}
        value={d.caption}
        maxLength={500}
        placeholder={t('memCaptionHint')}
        onChange={(e) => setD((prev) => ({ ...prev, caption: e.target.value }))}
      />
      <DatePicker
        label={t('savDate')}
        value={d.date}
        error={d.date > today ? t('planErrDate') : undefined}
        onChange={(e) => setD((prev) => ({ ...prev, date: e.target.value }))}
      />
      <div className="mb-2 flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <Chip key={k} selected={d.kind === k} onClick={() => setD((prev) => ({ ...prev, kind: k }))}>
            {t(`memKind_${k}`)}
          </Chip>
        ))}
      </div>
    </Modal>
  );
};
