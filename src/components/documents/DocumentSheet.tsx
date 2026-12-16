import { childName } from '@shared/children';
import { DOCUMENT_CATEGORIES, type DocumentCategory, type FamilyDocument } from '@shared/records';
import type { Caregiver, TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { RecordFiles } from '../RecordFiles';
import { useDiscardGuard } from '../safety';
import { Button, DatePicker, Input, Modal, Select, TextArea } from '../UI';

export const DOC_CATEGORY_KEY: Record<DocumentCategory, string> = {
  school: 'docCatSchool',
  health: 'docCatHealth',
  identity: 'docCatIdentity',
  house: 'docCatHouse',
  car: 'docCatCar',
  finance: 'docCatFinance',
  insurance: 'docCatInsurance',
  travel: 'docCatTravel',
  family: 'docCatFamily',
  other: 'docCatOther',
};

export const blankDocument = (category: DocumentCategory = 'identity'): FamilyDocument => ({ id: newId(), title: '', category, fileIds: [] });

/** A person's name as the family writes it ("Vichea (Son)" is shown as "Vichea"). */
export const personName = (c: Pick<Caregiver, 'name'> | undefined) => (c ? childName(c) : '');

/** Add or change a document: what it is, whose, when it runs out and when to be reminded, and the scan or photo. */
export const DocumentSheet: React.FC<{
  initial: FamilyDocument;
  isNew: boolean;
  /** The saved copy of this document, for the files kept with it. */
  live?: FamilyDocument;
  members: Caregiver[];
  t: TranslateFn;
  onClose: () => void;
}> = ({ initial, isNew, live, members, t, onClose }) => {
  const actions = useRecordActions();
  const [d, setD] = useState(initial);
  const [saved, setSaved] = useState(!isNew);
  const [touched, setTouched] = useState(false);
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const reminderError = d.reminderDate && d.expiry && d.reminderDate > d.expiry ? t('docReminderAfter') : undefined;
  const fileIds = live?.fileIds ?? d.fileIds ?? [];

  const build = (): FamilyDocument | null => {
    if (!d.title.trim() || reminderError) return null;
    return {
      id: d.id,
      title: d.title.trim(),
      category: d.category,
      memberId: d.memberId || null,
      date: d.date || null,
      expiry: d.expiry || null,
      reminderDate: d.reminderDate || null,
      notes: d.notes?.trim() || null,
      fileIds,
    };
  };
  /** A file is kept with a saved document, so a new one is saved first. */
  const ensureSaved = () =>
    new Promise<boolean>((resolve) => {
      if (saved) return resolve(true);
      setTouched(true);
      const record = build();
      if (!record) return resolve(false);
      actions.save(
        'document',
        record,
        () => {
          setSaved(true);
          resolve(true);
        },
        () => resolve(false),
      );
    });
  const save = () => {
    setTouched(true);
    const record = build();
    if (!record) return;
    markSaved();
    actions.save('document', record);
    onClose();
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('deleteNamedTitle').replace('{name}', d.title),
        message: t('deleteMessage'),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    actions.remove('document', d.id);
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={isNew && !saved ? t('docAdd') : t('docEdit')}
      footer={
        <div className="flex gap-2">
          {(!isNew || saved) && (
            <Button variant="danger" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <Input
        label={t('eduTitle')}
        value={d.title}
        placeholder={t('docTitleHint')}
        error={touched && !d.title.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setD({ ...d, title: e.target.value })}
      />
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('docCategory')}
          value={d.category}
          onChange={(e) => setD({ ...d, category: e.target.value as DocumentCategory })}
          options={DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: t(DOC_CATEGORY_KEY[c]) }))}
        />
        <Select
          label={t('docBelongsTo')}
          value={d.memberId ?? ''}
          onChange={(e) => setD({ ...d, memberId: e.target.value })}
          options={[{ value: '', label: t('docWholeFamily') }, ...members.map((m) => ({ value: m.id, label: personName(m) }))]}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <DatePicker label={t('docIssued')} value={d.date ?? ''} onChange={(e) => setD({ ...d, date: e.target.value })} />
        <DatePicker label={t('docExpires')} value={d.expiry ?? ''} onChange={(e) => setD({ ...d, expiry: e.target.value })} />
      </div>
      <DatePicker label={t('docRemindOn')} value={d.reminderDate ?? ''} error={reminderError} onChange={(e) => setD({ ...d, reminderDate: e.target.value })} />
      <p className="-mt-2 mb-4 text-footnote text-slate-500 dark:text-slate-400">{t('docRemindHint')}</p>
      <TextArea label={t('eduNotes')} value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} />
      <RecordFiles collection="document" recordId={d.id} fileIds={fileIds} isNew={!saved} ensureSaved={ensureSaved} t={t} />
    </Modal>
  );
};
