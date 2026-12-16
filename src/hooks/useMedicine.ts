import { type Glance, medicineGlance } from '@shared/medicine';
import type { Caregiver, TranslateFn } from '@shared/types';
import { useMemo } from 'react';
import { fill, whenLabel } from '../components/medicine/format';
import { useNow } from './useNow';
import { useRecords } from './useRecords';

/**
 * The one line Home and Explore show about the medicine plan (parents only), refreshed every minute; null when no plan is current.
 * `skipIllnesses`: plans for these illnesses are left out (Home shows them on the illness card already).
 */
export const useMedicineGlance = (
  members: readonly Caregiver[],
  t: TranslateFn,
  skipIllnesses: readonly string[] = [],
): { glance: Glance; line: string } | null => {
  const { data } = useRecords(['medCourse', 'doseLog']);
  // Whole minutes, so the line is worked out again when the minute changes and not on every render.
  const minute = Math.floor(useNow(60_000) / 60_000);
  return useMemo(() => {
    const now = new Date(minute * 60_000);
    const courses = (data?.medCourse ?? []).filter((c) => !c.illnessId || !skipIllnesses.includes(c.illnessId));
    const glance = medicineGlance(courses, data?.doseLog ?? [], now);
    if (!glance) return null;
    const who = members.find((m) => m.id === glance.memberId)?.name.replace(/\s*\(.*\)$/, '') ?? '';
    const what =
      glance.drug && glance.at
        ? glance.due
          ? `${glance.drug}: ${t('medDueNow')}`
          : `${glance.drug}: ${fill(t('medNextAt'), { time: whenLabel(t, glance.at, now) })}`
        : t('mpSubtitle');
    return { glance, line: [who, what].filter(Boolean).join(' · ') };
  }, [data, members, t, minute, skipIllnesses]);
};
