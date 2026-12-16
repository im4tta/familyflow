import { type ComponentType, lazy } from 'react';

const KEY = 'familyflow-chunk-reload';
/** A second failed load this soon after a reload is a real problem (not a new version), so it is shown instead of reloading again. */
const AGAIN_MS = 60_000;

/** Reloads the page unless it already did a moment ago. True when it did. */
export const reloadOnce = (now = Date.now()): boolean => {
  try {
    if (now - Number(sessionStorage.getItem(KEY) ?? 0) < AGAIN_MS) return false;
    sessionStorage.setItem(KEY, String(now));
  } catch {
    // storage blocked: reload once more than needed is better than a blank screen, but not in a loop, so do not reload at all
    return false;
  }
  window.location.reload();
  return true;
};

/**
 * `lazy` for a screen's code, for an app that is updated while it is open. A page that was loaded before a new version went out still
 * asks for the old file names, which the server no longer has: the import fails, and with nothing to catch it the whole app goes
 * blank. So the page reloads once, which brings the new version (and the screen), and the screen waits while it does.
 */
// biome-ignore lint/suspicious/noExplicitAny: the same signature React's own `lazy` has
export const lazyView = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy(async () => {
    try {
      return await load();
    } catch (error) {
      if (reloadOnce()) return new Promise<{ default: T }>(() => {});
      throw error;
    }
  });
