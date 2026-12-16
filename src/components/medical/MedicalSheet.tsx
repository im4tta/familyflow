import { childName } from '@shared/children';
import { type MedicalCard, medicalCardId } from '@shared/records';
import type { Caregiver, TranslateFn } from '@shared/types';
import type React from 'react';
import { useState } from 'react';
import { useSaveCaregiver } from '../../hooks';
import { useRecordActions } from '../../hooks/useRecords';
import { useDiscardGuard } from '../safety';
import { Button, Chip, Input, Modal, RadioGroup, TextArea } from '../UI';

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
/** The long-term conditions grown-ups most often have, one tap each instead of typing. */
const CONDITIONS = ['hypertension', 'diabetes', 'cholesterol', 'heart', 'kidney', 'gout', 'asthma', 'stroke'] as const;
const heightText = (cm?: number | null) => (cm != null ? String(cm) : '');

/** Edit what a person's medical card says. Blood type, allergies and the doctor live on their family profile; the rest with the card. */
export const MedicalSheet: React.FC<{
  person: Caregiver;
  card?: MedicalCard;
  t: TranslateFn;
  onClose: () => void;
}> = ({ person, card, t, onClose }) => {
  const records = useRecordActions();
  const saveProfile = useSaveCaregiver();
  const [d, setD] = useState({
    bloodType: person.bloodType ?? '',
    allergies: person.allergies ?? '',
    doctorName: person.doctorName ?? '',
    conditions: card?.conditions ?? '',
    medications: card?.medications ?? '',
    note: card?.note ?? '',
    heightCm: heightText(card?.heightCm),
    sex: card?.sex ?? '',
    surgeries: card?.surgeries ?? '',
    emergencyName: card?.emergencyName ?? '',
    emergencyPhone: card?.emergencyPhone ?? '',
  });
  const adult = person.role !== 'Child';
  const { guard, markSaved } = useDiscardGuard(t, true, d);
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch });

  const save = () => {
    markSaved();
    if (d.bloodType !== (person.bloodType ?? '') || d.allergies.trim() !== (person.allergies ?? '') || d.doctorName.trim() !== (person.doctorName ?? ''))
      saveProfile.mutate({ ...person, bloodType: d.bloodType, allergies: d.allergies.trim(), doctorName: d.doctorName.trim() });
    const record: MedicalCard = {
      id: medicalCardId(person.id),
      memberId: person.id,
      conditions: d.conditions.trim() || null,
      medications: d.medications.trim() || null,
      note: d.note.trim() || null,
      heightCm: height,
      sex: d.sex === 'male' || d.sex === 'female' ? d.sex : null,
      surgeries: d.surgeries.trim() || null,
      emergencyName: d.emergencyName.trim() || null,
      emergencyPhone: d.emergencyPhone.trim() || null,
    };
    const empty = Object.entries(record).every(([k, v]) => k === 'id' || k === 'memberId' || v == null);
    if (!(empty && !card)) records.save('medicalCard', record);
    onClose();
  };
  const typedHeight = d.heightCm.trim() === '' ? null : Number(d.heightCm.replace(',', '.'));
  const badHeight = typedHeight != null && !(Number.isFinite(typedHeight) && typedHeight >= 50 && typedHeight <= 250);
  const height = badHeight ? null : typedHeight;
  /** Adds a condition to the list (or takes it off again), keeping what was typed. */
  const toggleCondition = (name: string) => {
    const parts = d.conditions
      .split(/[,\n]/)
      .map((p) => p.trim())
      .filter(Boolean);
    const has = parts.some((p) => p.toLowerCase() === name.toLowerCase());
    set({ conditions: (has ? parts.filter((p) => p.toLowerCase() !== name.toLowerCase()) : [...parts, name]).join(', ') });
  };
  const hasCondition = (name: string) => d.conditions.split(/[,\n]/).some((p) => p.trim().toLowerCase() === name.toLowerCase());

  return (
    <Modal
      isOpen
      onClose={onClose}
      guard={guard}
      size="lg"
      title={`${t('medEdit')}: ${childName(person)}`}
      footer={
        <Button className="w-full" disabled={badHeight} onClick={save}>
          {t('save')}
        </Button>
      }
    >
      <RadioGroup
        label={t('bloodType')}
        options={BLOOD_TYPES.map((b) => ({ value: b, label: b }))}
        value={d.bloodType}
        onChange={(bloodType) => set({ bloodType: bloodType === d.bloodType ? '' : bloodType })}
        gridCols={4}
      />
      <Input
        label={t('allergies')}
        value={d.allergies}
        maxLength={200}
        placeholder={t('medAllergiesHint')}
        onChange={(e) => set({ allergies: e.target.value })}
      />
      {adult && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={t('medHeight')}
              inputMode="decimal"
              placeholder="160"
              value={d.heightCm}
              error={badHeight ? t('vitOutOfRange') : undefined}
              onChange={(e) => set({ heightCm: e.target.value.replace(/[^\d.,]/g, '').slice(0, 5) })}
            />
            <div className="mb-4">
              <p className="text-footnote font-medium text-slate-600 dark:text-slate-300">{t('medSex')}</p>
              <div className="mt-1.5 flex gap-2">
                {(['male', 'female'] as const).map((x) => (
                  <Chip key={x} selected={d.sex === x} onClick={() => set({ sex: d.sex === x ? '' : x })}>
                    {t(`medSex_${x}`)}
                  </Chip>
                ))}
              </div>
            </div>
          </div>
          <p className="-mt-2 mb-4 text-caption text-slate-500 dark:text-slate-400">{t('medSexHint')}</p>
          <p className="mb-1.5 text-caption text-slate-500 dark:text-slate-400">{t('medQuickConditions')}</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {CONDITIONS.map((c) => (
              <Chip key={c} selected={hasCondition(t(`cond_${c}`))} onClick={() => toggleCondition(t(`cond_${c}`))}>
                {t(`cond_${c}`)}
              </Chip>
            ))}
          </div>
        </>
      )}
      <TextArea label={t('medConditions')} value={d.conditions} maxLength={500} onChange={(e) => set({ conditions: e.target.value })} />
      <TextArea label={t('medMedicines')} value={d.medications} maxLength={500} onChange={(e) => set({ medications: e.target.value })} />
      <TextArea
        label={t('medSurgeries')}
        value={d.surgeries}
        maxLength={500}
        rows={2}
        placeholder={t('medSurgeriesHint')}
        onChange={(e) => set({ surgeries: e.target.value })}
      />
      <Input label={t('medDoctor')} value={d.doctorName} maxLength={200} onChange={(e) => set({ doctorName: e.target.value })} />
      <p className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('medEmergency')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('medEmergencyName')} value={d.emergencyName} maxLength={80} onChange={(e) => set({ emergencyName: e.target.value })} />
        <Input
          label={t('medEmergencyPhone')}
          type="tel"
          inputMode="tel"
          value={d.emergencyPhone}
          maxLength={40}
          onChange={(e) => set({ emergencyPhone: e.target.value })}
        />
      </div>
      <TextArea label={t('eduNotes')} value={d.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} />
      <p className="text-footnote text-slate-500 dark:text-slate-400">{t('medPrivacy')}</p>
    </Modal>
  );
};
