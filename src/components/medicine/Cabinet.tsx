import { BOTTLE_FORMS, bottleStatus, type MedBottle } from '@shared/cabinet';
import { guideFor } from '@shared/medicineGuide';
import type { TranslateFn } from '@shared/types';
import { AlertTriangle, Archive, Package, Plus } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions, useRecords } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { Button, Card, Chip, Input, Modal } from '../UI';
import { dayLabel, fill } from './format';

const todayIso = () => new Date().toISOString().slice(0, 10);

const STATE_CLASS = {
  ok: 'bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300',
  expiresSoon: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  expired: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  openTooLong: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  finished: 'bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400',
} as const;

/** What a bottle's state says, in words. */
export const bottleStateText = (t: TranslateFn, b: MedBottle, today = todayIso()) => {
  const s = bottleStatus(b, today);
  if (s.state === 'expired') return t('cabExpired');
  if (s.state === 'openTooLong') return t('cabOpenTooLong');
  if (s.state === 'finished') return t('cabFinished');
  if (s.useBy) return fill(t(s.state === 'expiresSoon' ? 'cabUseSoon' : 'cabUseBy'), { date: dayLabel(s.useBy) });
  return t('cabOk');
};

/** Adding or changing one bottle: what it is, its strength, when it was opened and when it expires. */
const BottleSheet: React.FC<{ t: TranslateFn; bottle?: MedBottle; onClose: () => void }> = ({ t, bottle, onClose }) => {
  const actions = useRecordActions();
  const [b, setB] = useState<MedBottle>(
    bottle ?? { id: newId(), name: '', generic: null, strength: '', form: 'syrup', openedOn: '', expiresOn: '', keepDays: null, memberId: null, note: '' },
  );
  const set = (patch: Partial<MedBottle>) => setB((x) => ({ ...x, ...patch }));
  const guide = guideFor(b.name, b.generic);
  const save = () => {
    if (!b.name.trim()) return;
    actions.save('medBottle', { ...b, name: b.name.trim(), generic: b.generic || guide?.name || null });
    onClose();
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={bottle ? t('cabEdit') : t('cabAdd')}
      footer={
        <div className="grid grid-cols-2 gap-2">
          {bottle ? (
            <Button
              variant="secondary"
              icon={<Archive />}
              onClick={() => {
                actions.save('medBottle', { ...b, finished: !b.finished });
                onClose();
              }}
            >
              {b.finished ? t('cabBack') : t('cabUsedUp')}
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              {t('cancel')}
            </Button>
          )}
          <Button disabled={!b.name.trim()} onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <Input label={t('cabName')} value={b.name} maxLength={80} placeholder="Calpol, Salbutamol…" onChange={(e) => set({ name: e.target.value })} />
      <div className="mb-4 flex flex-wrap gap-2">
        {BOTTLE_FORMS.map((f) => (
          <Chip key={f} selected={b.form === f} onClick={() => set({ form: f })}>
            {t(`cabForm_${f}`)}
          </Chip>
        ))}
      </div>
      <Input label={t('cabStrength')} value={b.strength ?? ''} maxLength={60} placeholder="120 mg/5 mL" onChange={(e) => set({ strength: e.target.value })} />
      {guide && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2">
          {guide.strengths.map((s) => (
            <Chip key={s} selected={b.strength === s} onClick={() => set({ strength: s })}>
              {s}
            </Chip>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('cabOpened')} type="date" value={b.openedOn ?? ''} onChange={(e) => set({ openedOn: e.target.value })} />
        <Input label={t('cabExpires')} type="date" value={b.expiresOn ?? ''} onChange={(e) => set({ expiresOn: e.target.value })} />
      </div>
      <Input
        label={t('cabKeepDays')}
        type="number"
        inputMode="numeric"
        value={b.keepDays ?? ''}
        placeholder={b.form === 'syrup' ? '30' : b.form === 'drops' ? '14' : ''}
        onChange={(e) => set({ keepDays: e.target.value ? Math.max(1, Math.round(Number(e.target.value))) : null })}
      />
      <Input label={t('notes')} value={b.note ?? ''} maxLength={300} onChange={(e) => set({ note: e.target.value })} />
    </Modal>
  );
};

/**
 * The medicine cabinet, in Health → Medicine: every bottle at home with whether it may still be used (green), is close to its date
 * (amber) or must not be used any more (red: expired, or open longer than it keeps). Bottles used up are kept folded below.
 */
export const Cabinet: React.FC<{ t: TranslateFn }> = ({ t }) => {
  const { data } = useRecords(['medBottle']);
  const [editing, setEditing] = useState<MedBottle | 'new' | null>(null);
  const today = todayIso();
  const bottles = (data?.medBottle ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
  const current = bottles.filter((b) => !b.finished);
  const used = bottles.filter((b) => b.finished);
  const bad = current.filter((b) => ['expired', 'openTooLong'].includes(bottleStatus(b, today).state)).length;

  const row = (b: MedBottle) => {
    const s = bottleStatus(b, today);
    return (
      <li key={b.id}>
        <button type="button" onClick={() => setEditing(b)} className="flex w-full items-center gap-3 py-3 text-left">
          <Package size={20} className="shrink-0 text-slate-400" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-semibold text-ink dark:text-white">{b.name}</span>
            <span className="block truncate text-footnote text-slate-500 dark:text-slate-400">
              {[t(`cabForm_${b.form}`), b.strength, b.openedOn ? fill(t('cabOpenedOn'), { date: dayLabel(b.openedOn) }) : t('cabSealed')]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-semibold ${STATE_CLASS[s.state]}`}>{bottleStateText(t, b, today)}</span>
        </button>
      </li>
    );
  };

  return (
    <Card className="!rounded-3xl px-5 py-4" data-testid="cabinet">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-headline font-semibold text-ink dark:text-white">
          <Package size={20} className="text-primary-600" aria-hidden="true" /> {t('cabTitle')}
        </h3>
        <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setEditing('new')}>
          {t('cabAdd')}
        </Button>
      </div>
      {bad > 0 && (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-footnote font-semibold text-red-800 dark:bg-red-500/10 dark:text-red-200">
          <AlertTriangle size={16} aria-hidden="true" /> {fill(t('cabBadCount'), { n: bad })}
        </p>
      )}
      {current.length === 0 ? (
        <p className="mt-2 text-footnote text-slate-500 dark:text-slate-400">{t('cabEmpty')}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">{current.map(row)}</ul>
      )}
      {used.length > 0 && (
        <details className="mt-1">
          <summary className="min-h-[44px] cursor-pointer py-2 text-footnote text-slate-500 dark:text-slate-400">
            {fill(t('cabUsedList'), { n: used.length })}
          </summary>
          <ul className="divide-y divide-slate-100 opacity-70 dark:divide-white/[0.06]">{used.map(row)}</ul>
        </details>
      )}
      {editing && <BottleSheet t={t} bottle={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
};
