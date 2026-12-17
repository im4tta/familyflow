import { type PasswordProblem, passwordProblem } from '@shared/passwordRules';
import type { TranslateFn } from '@shared/types';
import { KeyRound, Loader2, Mail, MonitorSmartphone } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { ApiError, changePassword, fetchNeonAuthLink, linkNeonAuth, signOutEverywhere, unlinkNeonAuth } from '../../services/api';
import { NeonAuthError, neonAuthToken } from '../../services/neonAuth';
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

/**
 * Email sign-in through Neon Auth: link a login (an existing one, or a new one made here) to this account, or unlink it.
 * Shown only when the server has Neon Auth set up.
 */
const EmailSignIn: React.FC<{ t: TranslateFn; name: string }> = ({ t, name }) => {
  const [state, setState] = useState<{ configured: boolean; linked: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    fetchNeonAuthLink()
      .then((r) => live && setState(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!state?.configured) return null;

  const close = () => {
    setOpen(false);
    setEmail('');
    setPassword('');
    setIsNew(false);
    setError('');
  };
  const link = async () => {
    setSaving(true);
    setError('');
    try {
      const { linked } = await linkNeonAuth(await neonAuthToken(email.trim(), password, isNew ? name : undefined));
      setState({ configured: true, linked });
      toast(t('emailLoginLinkedToast'));
      close();
    } catch (err) {
      setError(
        err instanceof NeonAuthError
          ? err.status === 401
            ? t('emailLoginFailed')
            : err.message
          : err instanceof ApiError && err.status === 409
            ? t('emailLoginTaken')
            : err instanceof Error
              ? err.message
              : t('networkError'),
      );
    } finally {
      setSaving(false);
    }
  };
  const unlink = async () => {
    const ok = await ask({ title: t('emailLoginUnlink'), message: t('emailLoginDesc'), confirm: t('emailLoginUnlink'), cancel: t('cancel'), tone: 'warning' });
    if (!ok) return;
    try {
      await unlinkNeonAuth();
      setState({ configured: true, linked: null });
      toast(t('emailLoginUnlinkedToast'));
    } catch (err) {
      toast(err instanceof Error ? err.message : t('networkError'), 'error');
    }
  };

  return (
    <>
      <ListRow
        onClick={state.linked !== null ? unlink : () => setOpen(true)}
        chevron={state.linked === null}
        leading={<IconTile icon={<Mail />} tone="blue" />}
        title={state.linked !== null ? t('emailLoginUnlink') : t('emailLoginLink')}
        subtitle={state.linked !== null ? t('emailLoginLinked').replace('{email}', state.linked) : t('emailLoginDesc')}
      />
      <Modal
        isOpen={open}
        onClose={close}
        title={t('emailLogin')}
        footer={
          <Button
            size="lg"
            className="w-full"
            disabled={!email.includes('@') || password.length < 8 || saving}
            onClick={link}
            icon={saving ? <Loader2 className="animate-spin" /> : undefined}
          >
            {t('emailLoginLink')}
          </Button>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void link();
          }}
        >
          <p className="mb-4 text-body text-slate-600 dark:text-slate-300">{t('emailLoginDesc')}</p>
          <Input label={t('email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error} />
          <Input
            label={t('password')}
            type="password"
            autoComplete={isNew ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <label className="flex min-h-[44px] items-center gap-3 text-body text-slate-700 dark:text-slate-200">
            <input type="checkbox" checked={isNew} onChange={(e) => setIsNew(e.target.checked)} className="size-5 accent-primary" />
            {t('emailLoginNew')}
          </label>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>
    </>
  );
};

/** Settings → Account security: change the password, and end every other sign-in (a lost phone, a shared password). */
export const AccountSecurity: React.FC<{ t: TranslateFn; username: string; name?: string }> = ({ t, username, name }) => {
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
        <EmailSignIn t={t} name={name ?? username} />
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
