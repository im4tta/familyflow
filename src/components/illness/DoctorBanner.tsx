import type { DoctorReason } from '@shared/doctorAlert';
import { doctorContact } from '@shared/medical';
import { clockOf } from '@shared/medicine';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Phone, Siren } from 'lucide-react';
import type React from 'react';
import { useHousehold } from '../../hooks/useHousehold';
import { fill, timeLabel } from '../medicine/format';

/**
 * The red "call the doctor" banner on an illness (shared/doctorAlert.ts): why, and a Call button with the doctor's number when the
 * family keeps it in Household → Contacts (the one named on the child's profile, or the family's doctor).
 */
export const DoctorBanner: React.FC<{ t: TranslateFn; reasons: DoctorReason[]; who?: Caregiver }> = ({ t, reasons, who }) => {
  const { data } = useHousehold();
  const doctor = doctorContact(who ?? {}, data?.contacts ?? []);
  const phone = doctor?.phone.replace(/[^\d+]/g, '');
  return (
    <div role="alert" className="mx-3 mt-3 rounded-2xl bg-red-600 p-4 text-white shadow-sm dark:bg-red-600/90" data-testid="doctor-banner">
      <p className="flex items-center gap-2 text-headline font-semibold">
        <Siren size={20} aria-hidden="true" />
        {t('docAlertTitle')}
      </p>
      <ul className="mt-1 space-y-0.5 text-footnote text-red-50">
        {reasons.map((r) => (
          <li key={r.kind}>
            {r.kind === 'veryHigh'
              ? fill(t('docAlertHigh'), { c: r.celsius.toFixed(1), time: timeLabel(t, clockOf(new Date(r.at))) })
              : fill(t('docAlertDays'), { n: r.days })}
          </li>
        ))}
      </ul>
      {phone ? (
        <a
          href={`tel:${phone}`}
          className="mt-3 flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-white text-body font-semibold text-red-700 active:scale-[0.98]"
        >
          <Phone size={18} aria-hidden="true" />
          {fill(t('docAlertCall'), { name: doctor?.name ?? '' })}
        </a>
      ) : (
        <p className="mt-2 text-caption text-red-100">{t('docAlertNoPhone')}</p>
      )}
    </div>
  );
};
