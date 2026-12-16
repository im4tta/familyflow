import { type DocKind, type DocStatus, type Estimate, type PlanDoc, passportProblem, type TripPlan } from '@shared/tripPlan';
import type { TranslateFn } from '@shared/types';
import { FileCheck, Plus, ShieldCheck, Stamp } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { Badge, Button, Card, DatePicker, IconTile, Input, List, ListRow, Modal, RadioGroup, Section, type Tone } from '../UI';
import { dateText, docLabel, fill } from './format';

interface Props {
  plan: TripPlan;
  est: Estimate;
  t: TranslateFn;
  change: (next: TripPlan) => void;
}

const STATUS_KEY: Record<DocStatus, string> = { todo: 'tripDocStatusTodo', working: 'tripDocStatusWorking', done: 'tripDocStatusDone' };
const STATUS_COLOR: Record<DocStatus, 'gray' | 'yellow' | 'green'> = { todo: 'gray', working: 'yellow', done: 'green' };
const ICON: Record<DocKind, React.ReactNode> = { passport: <Stamp />, visa: <FileCheck />, insurance: <ShieldCheck />, other: <FileCheck /> };
const TONE: Record<DocKind, Tone> = { passport: 'indigo', visa: 'purple', insurance: 'green', other: 'gray' };

/**
 * Passports, visas, insurance and the papers for the visa application, by person. Only the status and an expiry date are kept:
 * never passport numbers or scans. A passport that will not last three months beyond the trip is flagged.
 */
export const TripDocuments: React.FC<Props> = ({ plan, est, t, change }) => {
  const [editing, setEditing] = useState<(PlanDoc & { isNew: boolean }) | null>(null);

  const save = () => {
    if (!editing) return;
    const { isNew, ...doc } = editing;
    const original = plan.docs.find((d) => d.id === doc.id);
    const renamed = !!original?.key && doc.label.trim() !== docLabel(t, original);
    const next: PlanDoc = { ...doc, label: doc.label.trim(), key: renamed ? undefined : doc.key, expiry: doc.expiry || undefined };
    change({ ...plan, docs: isNew ? [...plan.docs, next] : plan.docs.map((d) => (d.id === next.id ? next : d)) });
    setEditing(null);
  };
  const remove = async () => {
    if (!editing || !(await ask({ title: t('deleteTitle'), message: editing.label, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    change({ ...plan, docs: plan.docs.filter((d) => d.id !== editing.id) });
    setEditing(null);
  };

  const problemText = (d: PlanDoc) => {
    const p = d.kind === 'passport' ? passportProblem(d.expiry, est.returnDate) : null;
    return p === 'expired' ? t('tripPassportExpired') : p === 'tooSoon' ? t('tripPassportSoon') : null;
  };

  const row = (d: PlanDoc) => {
    const problem = problemText(d);
    return (
      <ListRow
        key={d.id}
        leading={<IconTile icon={ICON[d.kind]} tone={TONE[d.kind]} size="sm" />}
        wrap
        title={docLabel(t, d)}
        subtitle={
          problem ? (
            <span className="font-medium text-rose-700 dark:text-rose-400">{problem}</span>
          ) : d.expiry ? (
            `${t('tripExpiry')} ${dateText(d.expiry)}`
          ) : (
            d.note
          )
        }
        trailing={<Badge color={problem ? 'red' : STATUS_COLOR[d.status]}>{t(STATUS_KEY[d.status])}</Badge>}
        onClick={() => setEditing({ ...d, label: docLabel(t, d), isNew: false })}
      />
    );
  };

  const people = plan.travellers.filter((tr) => plan.docs.some((d) => d.travellerId === tr.id));
  const general = plan.docs.filter((d) => !d.travellerId);
  const kindOrder: DocKind[] = ['passport', 'visa', 'insurance', 'other'];

  return (
    <div className="space-y-5">
      <Card>
        <p className="px-4 py-3 text-footnote text-slate-700 dark:text-slate-200">{t('tripDocPrivacy')}</p>
      </Card>
      {people.map((tr) => (
        <Section key={tr.id} title={tr.name}>
          <List>
            {plan.docs
              .filter((d) => d.travellerId === tr.id)
              .sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind))
              .map(row)}
          </List>
        </Section>
      ))}
      {general.length > 0 && (
        <Section title={t('tripTabDocuments')}>
          <List>{general.map(row)}</List>
        </Section>
      )}
      <Button
        size="sm"
        variant="secondary"
        icon={<Plus />}
        onClick={() => setEditing({ id: newId(), kind: 'other', label: '', status: 'todo', isNew: true, travellerId: undefined })}
      >
        {t('tripAddDoc')}
      </Button>

      <Modal
        isOpen={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.isNew ? t('tripAddDoc') : t('tripEditDoc')}
        footer={
          <div className="flex gap-2">
            {editing && !editing.isNew && (
              <Button variant="danger" onClick={remove}>
                {t('delete')}
              </Button>
            )}
            <Button className="flex-1" onClick={save} disabled={!editing?.label.trim()}>
              {t('save')}
            </Button>
          </div>
        }
      >
        {editing && (
          <div>
            <Input label={t('tripDocName')} value={editing.label} maxLength={120} onChange={(e) => setEditing({ ...editing, label: e.target.value })} />
            <RadioGroup
              label={t('tripOwner')}
              value={editing.travellerId ?? ''}
              onChange={(v: string) => setEditing({ ...editing, travellerId: v || undefined })}
              options={[{ value: '', label: t('tripTabDocuments') }, ...plan.travellers.map((tr) => ({ value: tr.id, label: tr.name }))]}
            />
            <RadioGroup
              label={t('tripDocStatus')}
              gridCols={3}
              value={editing.status}
              onChange={(status: DocStatus) => setEditing({ ...editing, status })}
              options={(['todo', 'working', 'done'] as DocStatus[]).map((s) => ({ value: s, label: t(STATUS_KEY[s]) }))}
            />
            {(editing.kind === 'passport' || editing.kind === 'visa' || editing.kind === 'insurance') && (
              <DatePicker label={t('tripExpiry')} value={editing.expiry ?? ''} onChange={(e) => setEditing({ ...editing, expiry: e.target.value })} />
            )}
            {editing.kind === 'passport' && editing.expiry && (
              <p className="-mt-2 mb-3 text-footnote text-slate-600 dark:text-slate-300">{fill(t('tripRulePassport'), {})}</p>
            )}
            <Input label={t('dateNote')} value={editing.note ?? ''} maxLength={1000} onChange={(e) => setEditing({ ...editing, note: e.target.value })} />
          </div>
        )}
      </Modal>
    </div>
  );
};
