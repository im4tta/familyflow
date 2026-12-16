import { fetchPushKey, registerPushSubscription, removePushSubscription } from './api';

export type PushState = 'unsupported' | 'needs-install' | 'unconfigured' | 'blocked' | 'off' | 'on';

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

const toKey = (base64Url: string): Uint8Array<ArrayBuffer> => {
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.byteLength && new Uint8Array(a).every((v, i) => v === b[i]);

const currentSubscription = async () => {
  const reg = await navigator.serviceWorker?.ready;
  return reg?.pushManager.getSubscription() ?? null;
};

export const getPushState = async (): Promise<PushState> => {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported';
  // iOS only exposes Web Push to apps added to the Home Screen.
  if (isIOS() && !isStandalone()) return 'needs-install';
  if (Notification.permission === 'denied') return 'blocked';
  if (!(await fetchPushKey().catch(() => null))) return 'unconfigured';
  return (await currentSubscription()) && Notification.permission === 'granted' ? 'on' : 'off';
};

/** Must be called from a tap: browsers only show the permission prompt in response to a user gesture. */
export const enablePush = async (): Promise<PushState> => {
  const key = await fetchPushKey();
  if (!key) return 'unconfigured';
  if ((await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.ready;
  const appKey = toKey(key);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options.applicationServerKey, appKey)) {
    await sub.unsubscribe(); // server keys were rotated
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  await registerPushSubscription(sub.toJSON());
  return 'on';
};

export const disablePush = async (): Promise<PushState> => {
  const sub = await currentSubscription();
  if (sub) {
    await removePushSubscription(sub.endpoint).catch(() => {});
    await sub.unsubscribe();
  }
  return 'off';
};

/** On launch, keep the server's copy of this device's subscription fresh (browsers rotate them silently). */
export const syncPushSubscription = async () => {
  if (!('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return;
  const sub = await currentSubscription();
  if (sub) await registerPushSubscription(sub.toJSON()).catch(() => {});
};

/**
 * On sign-out, stop this device receiving the signed-out person's alerts. The browser keeps its subscription (and the
 * notification permission), so the next person to sign in re-attaches it with syncPushSubscription().
 */
export const detachPush = async () => {
  const sub = await currentSubscription().catch(() => null);
  if (sub) await removePushSubscription(sub.endpoint).catch(() => {});
};
