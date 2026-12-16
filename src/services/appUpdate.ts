import { translate } from '@shared/translate';
import { toast } from '../components/Toast';

/**
 * Moving to a new version of the app without anyone having to close it.
 *
 * The service worker takes over as soon as a new version is installed (skipWaiting + clientsClaim in sw.ts), but a page that is
 * already open keeps running the code it started with. So when a new worker takes over, the page reloads itself at a moment when
 * nothing is lost: nothing being typed, no sheet or question open, no Undo on screen, no save on its way. That is either right away,
 * when the app has only just come to the front, or the next time it goes to the background (or comes back) and is quiet.
 */

const UPDATED_KEY = 'ff_updated';
/** Just opened or just back: a reload now is not noticed, as the person has not started anything yet. */
const FRESH_MS = 15_000;
/** How often an open app looks for a new version, and the least time between two looks when it comes back to the front. */
const CHECK_EVERY_MS = 30 * 60_000;
const CHECK_ON_RETURN_MS = 60_000;

/** Whether the page can reload without losing anything. `saving` is the number of saves still on their way to the server. */
export const isQuiet = (doc: Document, saving: number): boolean => {
  if (saving > 0) return false;
  const active = doc.activeElement as HTMLElement | null;
  if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return false;
  // A sheet, a question or night mode is open, or a message with Undo is showing.
  if (doc.querySelector('[role="dialog"], [role="alertdialog"], [role="status"] button')) return false;
  return true;
};

/** When a new version has taken over: whether to reload now. Hidden, or only just shown, and quiet. */
export const shouldReloadNow = (doc: Document, saving: number, visibleSince: number, now: number): boolean =>
  isQuiet(doc, saving) && (doc.visibilityState === 'hidden' || now - visibleSince < FRESH_MS);

/** Starts watching for new versions. `saving` says how many saves are still on their way. */
export const watchForUpdates = (saving: () => number) => {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  // The first install also "takes over" the page: that is not a new version, so nothing to reload for.
  const hadWorker = !!sw.controller;
  let ready = false;
  let reloading = false;
  let visibleSince = Date.now();
  let lastCheck = Date.now();

  const reload = () => {
    if (reloading) return;
    reloading = true;
    try {
      sessionStorage.setItem(UPDATED_KEY, '1');
    } catch {
      // Private mode: the "updated" message is not shown, the reload still happens.
    }
    window.location.reload();
  };
  const tryReload = () => {
    if (ready && shouldReloadNow(document, saving(), visibleSince, Date.now())) reload();
  };
  const check = () => {
    lastCheck = Date.now();
    sw.getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
  };

  sw.addEventListener('controllerchange', () => {
    if (!hadWorker) return;
    ready = true;
    tryReload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      visibleSince = Date.now();
      if (Date.now() - lastCheck >= CHECK_ON_RETURN_MS) check();
    }
    tryReload();
  });
  // A sheet closed or a save finished while a new version was waiting, with the app still just opened.
  document.addEventListener('focusout', () => setTimeout(tryReload, 500));
  setInterval(() => {
    if (document.visibilityState === 'visible') check();
  }, CHECK_EVERY_MS);
};

/** After reloading for a new version: say so, once. */
export const sayIfUpdated = () => {
  try {
    if (sessionStorage.getItem(UPDATED_KEY) !== '1') return;
    sessionStorage.removeItem(UPDATED_KEY);
  } catch {
    return;
  }
  const lang = localStorage.getItem('app_language') === 'en' ? 'en' : 'km';
  setTimeout(() => toast(translate(lang, 'appUpdated')), 800);
};
