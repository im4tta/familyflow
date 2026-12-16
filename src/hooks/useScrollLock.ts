import { useEffect } from 'react';
import { healViewport } from './useViewportHeal';

/**
 * Keeps the page behind a popup from scrolling. `overflow: hidden` on the body is not enough on iPhones (the page still
 * moves under the finger), so the body is pinned in place instead and the scroll position is put back on release.
 * Popups can stack (a sheet with an "Are you sure?" on top), so the lock is counted: the page frees up when the last one closes.
 */
let locks = 0;
let savedY = 0;

const lock = () => {
  if (locks++ > 0) return;
  savedY = window.scrollY;
  const body = document.body;
  body.classList.add('modal-open');
  body.style.top = `-${savedY}px`;
};

const unlock = () => {
  if (--locks > 0) return;
  locks = 0;
  const body = document.body;
  body.classList.remove('modal-open');
  body.style.top = '';
  window.scrollTo(0, savedY);
  // The keyboard may still be closing: iPhones can leave the page shifted (fixed bars floating mid-screen) unless it is laid out again.
  healViewport();
};

/** Locks the page's scroll while `active` is true. */
export const useScrollLock = (active: boolean) => {
  useEffect(() => {
    if (!active) return;
    lock();
    return unlock;
  }, [active]);
};
