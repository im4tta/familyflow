import type { User } from '@shared/types';
import { authToken, request } from './api';

/**
 * Running inside Telegram as a Mini App. Telegram opens the app at the usual address with its launch data in the address fragment
 * (#tgWebAppData=…, signed with the bot's token); the server checks that signature and answers with a sign-in for the account the
 * Telegram user was connected to. Inside Telegram Web the app sits in an iframe where cookies are blocked, so the answer also carries a
 * token that is sent in a header. Nothing here is needed outside Telegram.
 */

const LAUNCH = 'tgWebAppData';
const SEEN = 'familyflow:tma';

/** sessionStorage can throw (private windows, blocked data); the app works without it. */
const store = {
  get: (key: string) => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string) => {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      /* the page still works for as long as it stays open */
    }
  },
};

const fromFragment = (): string | null => new URLSearchParams(window.location.hash.slice(1)).get(LAUNCH);

/** The launch data Telegram signed, from the address (kept for the session: moving between screens drops the fragment). */
const initData = (): string | null => {
  const fresh = fromFragment();
  if (fresh) store.set(SEEN, fresh);
  return fresh ?? store.get(SEEN);
};

export const inMiniApp = () => !!initData();

let signingIn: Promise<boolean> | null = null;
let refused = false;

/** True when Telegram's sign-in was tried and the server said no (for example this Telegram account was never connected). */
export const miniAppRefused = () => refused;

/** Signs in with the launch data, once per page load. Resolves false (never throws) when it cannot, so the usual sign-in shows instead. */
export const signInFromTelegram = (): Promise<boolean> => {
  signingIn ??= (async () => {
    const raw = initData();
    if (!raw || authToken.get()) return !!authToken.get();
    try {
      const { token } = await request<{ user: User; token: string }>('POST', '/auth/telegram', { initData: raw });
      authToken.set(token);
      return true;
    } catch {
      refused = true;
      return false;
    }
  })();
  return signingIn;
};

/** Screens a Telegram start parameter can open (a link like t.me/bot/app?startapp=chores); anything else opens the home screen. */
const START_SCREENS: Record<string, string> = {
  chores: '/chores',
  tasks: '/chores',
  household: '/household',
  address: '/household',
  settings: '/settings',
  pocket: '/pocket',
};

/** The screen Telegram was asked to open, from the launch address (only present when the app was just opened). */
export const startRoute = (): string | null => {
  const param = new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppStartParam');
  return (param && START_SCREENS[param]) || null;
};

/**
 * Tells Telegram the app is ready and asks for the full height. The SDK is loaded only here, so it costs nothing outside Telegram.
 * Anything that goes wrong is ignored: this is polish, the app works without it.
 */
export const startMiniApp = async (): Promise<void> => {
  if (!inMiniApp()) return;
  try {
    const sdk = await import('@tma.js/sdk');
    sdk.postEvent('web_app_ready');
    sdk.postEvent('web_app_expand');
  } catch {
    /* not inside Telegram after all */
  }
};

/** Shows Telegram's own back arrow (top left) while there is somewhere to go back to, and calls `onBack` when it is tapped. */
export const bindBackButton = async (visible: boolean, onBack: () => void): Promise<() => void> => {
  if (!inMiniApp()) return () => {};
  try {
    const sdk = await import('@tma.js/sdk');
    sdk.postEvent('web_app_setup_back_button', { is_visible: visible });
    const off = sdk.on('back_button_pressed', onBack);
    return () => {
      off();
      sdk.postEvent('web_app_setup_back_button', { is_visible: false });
    };
  } catch {
    return () => {};
  }
};

/**
 * Opens the app in the phone's own browser (Safari, Chrome), where passkeys work: inside Telegram they cannot, because Apple and
 * Google allow passkeys only in the browser or in apps the website has approved, and Telegram's built-in browser is neither.
 */
export const openInBrowser = async (url = window.location.origin): Promise<void> => {
  try {
    const sdk = await import('@tma.js/sdk');
    sdk.postEvent('web_app_open_link', { url });
  } catch {
    window.open(url, '_blank', 'noopener');
  }
};
