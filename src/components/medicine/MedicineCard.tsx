import type { Caregiver, TranslateFn } from '@shared/types';
import { Pill } from 'lucide-react';
import type React from 'react';
import { useMedicineGlance } from '../../hooks/useMedicine';
import { Card } from '../UI';

/**
 * Home's shortcut to the medicine plan while a course is current: who, and the next dose (or "due now"). Nothing otherwise. Plans of
 * an illness going on are left out while Home shows that illness's card (another child's antibiotic still shows here).
 */
export const MedicineCard: React.FC<{ members: readonly Caregiver[]; t: TranslateFn; onOpen: () => void; skipIllnesses?: readonly string[] }> = ({
  members,
  t,
  onOpen,
  skipIllnesses,
}) => {
  const shown = useMedicineGlance(members, t, skipIllnesses);
  if (!shown) return null;
  return (
    <Card title={t('medicine')} icon={<Pill />} onClick={onOpen}>
      <p className={`px-4 pb-4 text-body ${shown.glance.due ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-200'}`}>
        {shown.line}
      </p>
    </Card>
  );
};
