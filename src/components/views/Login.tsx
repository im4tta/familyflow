import type { TranslateFn, User } from '@shared/types';
import { ExternalLink, Fingerprint, Loader2, Lock, Mail, Send, User as UserIcon } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, loginWithNeonAuth, loginWithPassword, pollTelegramSignIn, startTelegramSignIn } from '../../services/api';
import { NeonAuthError, neonAuthAvailable, neonAuthToken } from '../../services/neonAuth';
import { isPasskeySupported, signInWithPasskey } from '../../services/passkey';
import { inMiniApp, openInBrowser } from '../../services/tma';
import { AppIcon, Button, Input, Segmented } from '../UI';

interface Props {
  onLogin: (user: User, method: 'password' | 'passkey' | 'telegram') => void;
  t: TranslateFn;
  currentLang: 'en' | 'km';
  onLanguageChange: (lang: 'en' | 'km') => void;
  /** Said above the form when something needs explaining first (opened from Telegram by someone who is not connected). */
  notice?: string;
}

export const LoginView: React.FC<Props> = ({ onLogin, t, currentLang, onLanguageChange, notice }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'password' | 'passkey' | 'telegram' | null>(null);
  // Email sign-in (Neon Auth) is offered only when the server has it set up.
  const [emailOffered, setEmailOffered] = useState(false);
  const [byEmail, setByEmail] = useState(false);
  useEffect(() => {
    let live = true;
    void neonAuthAvailable().then((ok) => live && setEmailOffered(ok));
    return () => {
      live = false;
    };
  }, []);
  // Signing in with Telegram: the link to the bot, while this screen waits for Yes to be tapped there.
  const [tg, setTg] = useState<{ url: string; secret: string } | null>(null);
  const stopped = useRef(false);
  const done = useRef(onLogin);
  done.current = onLogin;
  // Inside Telegram a passkey cannot work (its built-in browser is not allowed to use them): it is offered in the browser instead.
  const telegram = inMiniApp();
  const passkeySupported = isPasskeySupported() && !telegram;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    setBusy('password');
    setError('');
    try {
      const { user } = byEmail ? await loginWithNeonAuth(await neonAuthToken(username.trim(), password)) : await loginWithPassword(username.trim(), password);
      onLogin(user, 'password');
    } catch (err) {
      setError(
        err instanceof NeonAuthError
          ? err.status === 429
            ? t('tooManyAttempts')
            : t('emailLoginFailed')
          : err instanceof ApiError && err.code === 'neon_auth_not_linked'
            ? t('emailNotLinked')
            : err instanceof ApiError
              ? err.status === 429
                ? t('tooManyAttempts')
                : err.status === 0
                  ? t('networkError')
                  : err.status === 401
                    ? t('loginFailed')
                    : err.message
              : t('networkError'),
      );
      setBusy(null);
    }
  };

  const telegramSignIn = async () => {
    setError('');
    setBusy('telegram');
    // Opened at once, in the tap, so the browser allows it; pointed at the bot when the link is ready.
    const win = window.open('', '_blank');
    try {
      const r = await startTelegramSignIn();
      setTg({ url: r.url, secret: r.secret });
      if (win) win.location.href = r.url;
    } catch (err) {
      win?.close();
      setBusy(null);
      setError(
        err instanceof ApiError && err.status === 429
          ? t('tooManyAttempts')
          : err instanceof ApiError && err.status === 404
            ? t('tgSignInOff')
            : t('networkError'),
      );
    }
  };
  const cancelTelegram = () => {
    setTg(null);
    setBusy(null);
  };

  // Asks every 2 seconds whether Yes was tapped in Telegram (and at once when the person comes back to this screen).
  useEffect(() => {
    if (!tg) return;
    stopped.current = false;
    const check = async () => {
      if (stopped.current) return;
      try {
        const r = await pollTelegramSignIn(tg.secret);
        if ('user' in r) {
          stopped.current = true;
          return done.current(r.user, 'telegram');
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 410) {
          stopped.current = true;
          setTg(null);
          setBusy(null);
          setError(t('tgSignInExpired'));
        }
      }
    };
    const timer = window.setInterval(check, 2000);
    const onVisible = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped.current = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [tg, t]);

  const passkey = async () => {
    setError('');
    setBusy('passkey');
    const result = await signInWithPasskey();
    if (result.ok) return onLogin(result.data, 'passkey');
    if (!result.canceled) setError(t(result.error));
    setBusy(null);
  };

  return (
    <main className="min-h-[100dvh] flex items-center justify-center px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+16px)] bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-8">
          <AppIcon size={72} className="rounded-[18px] shadow-lg shadow-primary/20 mb-4" />
          <h1 className="text-large-title text-slate-900 dark:text-white">{t('appName')}</h1>
          <p className="mt-1 text-body text-slate-500 dark:text-slate-400">{t('secureLogin')}</p>
        </div>

        {notice && (
          <p role="status" className="mb-4 rounded-2xl bg-amber-500/10 p-3 text-footnote text-amber-900 dark:text-amber-200">
            {notice}
          </p>
        )}

        <div className="space-y-4">
          {telegram && (
            <div className="rounded-2xl bg-white p-3 text-footnote text-slate-600 dark:bg-white/[0.06] dark:text-slate-300">
              <p className="mb-2">{t('tmaNoPasskey')}</p>
              <Button type="button" variant="secondary" size="sm" icon={<ExternalLink />} onClick={() => void openInBrowser()}>
                {t('tmaOpenBrowser')}
              </Button>
            </div>
          )}
          {!telegram && !tg && (
            <Button
              type="button"
              size="lg"
              className="w-full !bg-[#229ED9] !text-white hover:!bg-[#1c8cc2]"
              disabled={busy !== null}
              onClick={() => void telegramSignIn()}
              icon={busy === 'telegram' ? <Loader2 className="animate-spin" /> : <Send />}
            >
              {t('tgSignIn')}
            </Button>
          )}
          {tg && (
            <div role="status" className="rounded-2xl bg-sky-50 p-4 text-center dark:bg-sky-500/10">
              <Loader2 className="mx-auto mb-2 animate-spin text-[#229ED9]" aria-hidden="true" />
              <p className="text-body font-semibold text-slate-900 dark:text-white">{t('tgSignInWaiting')}</p>
              <p className="mt-1 text-footnote text-slate-600 dark:text-slate-300">{t('tgSignInHint')}</p>
              <a
                href={tg.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#229ED9] text-body font-semibold text-white active:scale-[0.98]"
              >
                <Send size={18} aria-hidden="true" /> {t('tgSignInOpen')}
              </a>
              <button type="button" onClick={cancelTelegram} className="mt-2 min-h-[44px] text-footnote text-slate-500 dark:text-slate-400">
                {t('cancel')}
              </button>
            </div>
          )}
          {passkeySupported && (
            <>
              <Button
                type="button"
                size="lg"
                className="w-full"
                disabled={busy !== null}
                onClick={passkey}
                icon={busy === 'passkey' ? <Loader2 className="animate-spin" /> : <Fingerprint />}
              >
                {busy === 'passkey' ? t('verifying') : t('signInPasskey')}
              </Button>
              <div className="flex items-center gap-3" aria-hidden="true">
                <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
                <span className="text-footnote text-slate-500 dark:text-slate-400">{t('orContinueWith')}</span>
                <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
              </div>
            </>
          )}

          <form onSubmit={submit} className="space-y-3">
            <Input
              label={byEmail ? t('email') : t('username')}
              icon={byEmail ? <Mail size={18} /> : <UserIcon size={18} />}
              type={byEmail ? 'email' : 'text'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete={byEmail ? 'email' : 'username'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
            />
            <Input
              label={t('password')}
              type="password"
              icon={<Lock size={18} />}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              enterKeyHint="go"
            />
            {error && (
              <p role="alert" className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-footnote font-medium">
                {error}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              variant={passkeySupported ? 'outline' : 'primary'}
              className="w-full !mt-4"
              disabled={busy !== null || !username || !password}
              icon={busy === 'password' ? <Loader2 className="animate-spin" /> : undefined}
            >
              {busy === 'password' ? t('verifying') : t('login')}
            </Button>
            {emailOffered && (
              <button
                type="button"
                className="w-full min-h-[44px] text-footnote font-semibold text-primary"
                disabled={busy !== null}
                onClick={() => {
                  setByEmail((v) => !v);
                  setUsername('');
                  setError('');
                }}
              >
                {byEmail ? t('usernameSignIn') : t('emailSignIn')}
              </button>
            )}
          </form>
        </div>

        <div className="mt-8 flex justify-center">
          <Segmented
            className="w-40"
            value={currentLang}
            onChange={onLanguageChange}
            options={[
              { value: 'en' as const, label: 'EN' },
              { value: 'km' as const, label: 'ខ្មែរ' },
            ]}
          />
        </div>
      </div>
    </main>
  );
};
