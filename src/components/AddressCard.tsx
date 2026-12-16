import { addressLineFor, riderNote } from '@shared/household';
import type { TranslateFn } from '@shared/types';
import { Copy, MapPin } from 'lucide-react';
import type React from 'react';
import { useHousehold } from '../hooks/useHousehold';
import { copyText } from '../services/share';
import { toast } from './Toast';
import { Button, Card, uiLocale } from './UI';

/**
 * Home's shortcut to the family address: the address as one line and a button that copies the Khmer note for a delivery rider.
 * Until an address is saved it is an invitation to add one.
 */
export const AddressCard: React.FC<{ t: TranslateFn; onOpen: () => void }> = ({ t, onOpen }) => {
  const { data, isPending } = useHousehold();
  if (isPending) return null;
  const home = data?.locations[0];
  const line = home && addressLineFor(home, uiLocale() === 'en' ? 'en' : 'km');
  const copy = async () => {
    if (!home) return;
    const ok = await copyText(riderNote(home));
    toast(t(ok ? 'hhCopied' : 'hhCopyFailed'), ok ? 'info' : 'error');
  };
  return (
    <Card title={t('hhHomeCard')} icon={<MapPin />} onClick={onOpen}>
      <div className="px-4 pb-4">
        {home ? (
          <>
            <p className="break-words text-body text-slate-900 dark:text-white">{line || home.label}</p>
            <Button className="mt-3" size="sm" variant="secondary" icon={<Copy />} onClick={copy}>
              {t('hhCopyRider')}
            </Button>
          </>
        ) : (
          <p className="text-body text-slate-700 dark:text-slate-200">{t('hhHomeCardAdd')}</p>
        )}
      </div>
    </Card>
  );
};
