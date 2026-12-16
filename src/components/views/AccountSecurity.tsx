import { type PasswordProblem, passwordProblem } from '@shared/passwordRules';
import type { TranslateFn } from '@shared/types';
import { KeyRound, Loader2, MonitorSmartphone } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { ApiError, changePassword, signOutEverywhere } from '../../services/api';
import { ask } from '../Dialog';
import { toast } from '../Toast';
import { Button, IconTile, Input, List, ListRow, Modal, Section } from '../UI';

const PROBLEM_TEXT: Record<PasswordProblem, string> = {
  short: 'passwordShort',
  long: 'passwordLong',
  username: 'passwordHasUsername',
  repeated: 'passwordRepeated',
  common: 'passwordCommon',
};

/** Settings → Account security: change the password, and end every other sign-in (a lost phone, a shared password). */
export const AccountSecurity: React.FC<{ t: TranslateFn; username: string }> = ({ t, username }) => {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  const signOutOthers = async () => {
    const ok = await ask({
      title: t('signOutEverywhere'),
      message: t('signOutEverywhereDesc'),
      confirm: t('signOutEverywhere'),
      cancel: t('cancel'),
      tone: 'warning',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await signOutEverywhere();
      toast(t('signedOutEverywhere'));
    } catch (err) {
      toast(err instanceof Error ? err.message : t('networkError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setOpen(false);
    setCurrent('');
    setNext('');
    setAgain('');
    setServerError('');
  };

  // Only say what is wrong once the person has typed something into that field.
  const problem = next ? passwordProblem(next, username) : null;
  const nextError = problem ? t(PROBLEM_TEXT[problem]) : next && next === current ? t('passwordSame') : '';
  const againError = again && again !== next ? t('passwordMismatch') : '';
  const ready = !!current && !!next && !nextError && next === again;

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    setServerError('');
    try {
      await changePassword(current, next);
      toast(t('passwordChanged'));
      close();
    } catch (err) {
      const api = err instanceof ApiError ? err : null;
      setServerError(
        api?.status === 403
          ? t('wrongCurrentPassword')
          : api?.status === 429
            ? t('tooManyAttempts')
            : api?.status === 0
              ? t('networkError')
              : (api?.message ?? t('networkError')),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title={t('accountSecurity')}>
      <List>
        <ListRow onClick={() => setOpen(true)} leading={<IconTile icon={<KeyRound />} tone="primary" />} title={t('changePassword')} />
        <ListRow
          onClick={busy ? undefined : signOutOthers}
          chevron={false}
          leading={<IconTile icon={busy ? <Loader2 className="animate-spin" /> : <MonitorSmartphone />} tone="orange" />}
          title={t('signOutEverywhere')}
          subtitle={t('signOutEverywhereDesc')}
        />
      </List>

      <Modal
        isOpen={open}
        onClose={close}
        title={t('changePassword')}
        footer={
          <Button size="lg" className="w-full" disabled={!ready || saving} onClick={save} icon={saving ? <Loader2 className="animate-spin" /> : undefined}>
            {t('changePassword')}
          </Button>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p className="mb-4 text-body text-slate-600 dark:text-slate-300">{t('changePasswordDesc')}</p>
          {/* Lets a password manager tie the new password to the right account. */}
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <Input
            label={t('currentPassword')}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => {
              setCurrent(e.target.value);
              setServerError('');
            }}
            error={serverError}
          />
          <Input
            label={t('newPassword')}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            error={nextError}
          />
          <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">{t('passwordRules')}</p>
          <Input
            label={t('confirmNewPassword')}
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            error={againError}
          />
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>
    </Section>
  );
};
