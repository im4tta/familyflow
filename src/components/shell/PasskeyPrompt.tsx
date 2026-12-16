import type { TranslateFn } from '@shared/types';
import { Fingerprint } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { isPasskeySupported, listPasskeys, registerPasskey } from '../../services/passkey';
import { toast } from '../Toast';
import { Button, IconTile, Modal } from '../UI';

const DISMISSED = 'ff_passkey_prompt_dismissed';

/** Offered once, right after a password sign-in on a device that supports passkeys and has none registered yet. */
export const PasskeyPrompt: React.FC<{ enabled: boolean; t: TranslateFn }> = ({ enabled, t }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled || !isPasskeySupported() || localStorage.getItem(DISMISSED)) return;
    listPasskeys().then(
      (list) => setOpen(list.length === 0),
      () => {},
    );
  }, [enabled]);

  const dismiss = () => {
    localStorage.setItem(DISMISSED, '1');
    setOpen(false);
  };

  const add = async () => {
    setBusy(true);
    const result = await registerPasskey();
    setBusy(false);
    if (result.ok) {
      toast(t('passkeyRegistered'));
      dismiss();
    } else if (!result.canceled) toast(t(result.error), 'error');
  };

  return (
    <Modal isOpen={open} onClose={dismiss} title={t('passkeyPrompt')}>
      <div className="space-y-5 text-center">
        <IconTile icon={<Fingerprint />} tone="primary" size="lg" className="mx-auto" />
        <p className="text-body text-slate-600 dark:text-slate-300">{t('passkeyPromptDesc')}</p>
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={add} disabled={busy}>
            {t('setupPasskey')}
          </Button>
          <Button size="lg" variant="ghost" onClick={dismiss}>
            {t('notNow')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
