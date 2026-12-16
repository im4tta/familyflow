import type { User } from '@shared/types';
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { ApiError, request } from './api';

export interface PasskeyInfo {
  id: string;
  label: string;
  deviceType: string | null;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

type PasskeyResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: 'passkeyUnsupported' | 'passkeyCanceled' | 'passkeyError' | 'passkeyNotLinked'; canceled?: boolean };

export const isPasskeySupported = (): boolean => typeof window !== 'undefined' && window.isSecureContext && browserSupportsWebAuthn();

const isCancel = (e: unknown) => (e as { name?: string })?.name === 'NotAllowedError' || (e as { name?: string })?.name === 'AbortError';

/** "Sign in with passkey": no username needed, the device offers the passkey it holds for this site. */
export const signInWithPasskey = async (): Promise<PasskeyResult<User>> => {
  if (!isPasskeySupported()) return { ok: false, error: 'passkeyUnsupported' };
  try {
    const options = await request<PublicKeyCredentialRequestOptionsJSON>('POST', '/auth/passkey/login/options');
    const response = await startAuthentication({ optionsJSON: options });
    const { user } = await request<{ user: User }>('POST', '/auth/passkey/login/verify', { response });
    return { ok: true, data: user };
  } catch (e) {
    if (isCancel(e)) return { ok: false, error: 'passkeyCanceled', canceled: true };
    if (e instanceof ApiError && e.code === 'unknown_passkey') return { ok: false, error: 'passkeyNotLinked' };
    return { ok: false, error: 'passkeyError' };
  }
};

const deviceLabel = (): string => {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua)
    ? 'iPhone/iPad'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac/.test(ua)
        ? 'Mac'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${browser}`;
};

export const registerPasskey = async (): Promise<PasskeyResult<true>> => {
  if (!isPasskeySupported()) return { ok: false, error: 'passkeyUnsupported' };
  try {
    const options = await request<PublicKeyCredentialCreationOptionsJSON>('POST', '/auth/passkey/register/options');
    const response = await startRegistration({ optionsJSON: options });
    await request('POST', '/auth/passkey/register/verify', { response, label: deviceLabel() });
    return { ok: true, data: true };
  } catch (e) {
    if (isCancel(e)) return { ok: false, error: 'passkeyCanceled', canceled: true };
    return { ok: false, error: 'passkeyError' };
  }
};

export const listPasskeys = () => request<{ passkeys: PasskeyInfo[] }>('GET', '/passkeys').then((r) => r.passkeys);
export const removePasskey = (id: string) => request('DELETE', `/passkeys/${encodeURIComponent(id)}`);
