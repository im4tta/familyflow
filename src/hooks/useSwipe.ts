import { type RefObject, useEffect, useRef } from 'react';

interface SwipeOptions {
  /** Finger moved right to left. */
  onLeft?: () => void;
  /** Finger moved left to right. */
  onRight?: () => void;
  /** Distance (px) the finger has to travel. */
  threshold?: number;
  /** Follows the finger a little while swiping, and springs back when the swipe is too short. */
  target?: RefObject<HTMLElement | null>;
}

const EDGE = 20;
const IGNORE = 'input, textarea, select, [contenteditable="true"], nav, [role="dialog"], [data-no-swipe]';

/** True when the touch started on something that scrolls sideways itself (a row of chips, a segmented control). */
const scrollsSideways = (el: Element | null): boolean => {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
  }
  return false;
};

/**
 * A horizontal page swipe, as in native apps: at least `threshold` px sideways and clearly more sideways than up or down.
 * Touches that start in text fields, the tab bar, an open sheet or a sideways-scrolling row are left alone, and vertical
 * scrolling is never interrupted.
 */
export const useSwipe = ({ onLeft, onRight, threshold = 80, target }: SwipeOptions) => {
  const handlers = useRef({ onLeft, onRight });
  handlers.current = { onLeft, onRight };
  const enabled = !!(onLeft || onRight);

  useEffect(() => {
    if (!enabled) return;
    let start: { x: number; y: number } | null = null;
    let horizontal: boolean | null = null;
    let dx = 0;
    let edge = false;

    const setOffset = (px: number, animate: boolean) => {
      const el = target?.current;
      if (!el) return;
      el.style.transition = animate ? 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 220ms ease-out' : 'none';
      el.style.transform = px ? `translateX(${px}px)` : '';
      el.style.opacity = px ? String(1 - Math.min(0.25, Math.abs(px) / 400)) : '';
    };

    const onStart = (e: TouchEvent) => {
      start = null;
      if (e.touches.length !== 1 || document.body.classList.contains('modal-open')) return;
      const el = e.target as Element | null;
      if (!el || el.closest(IGNORE) || scrollsSideways(el)) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      // The screen's very left edge is the system's own back gesture (iOS Safari): let it have it, so it isn't done twice.
      edge = start.x < EDGE;
      horizontal = null;
      dx = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!start) return;
      dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (horizontal === null) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        const allowed = dx < 0 ? !!handlers.current.onLeft : !!handlers.current.onRight && !edge;
        horizontal = allowed && Math.abs(dx) > Math.abs(dy) * 1.5;
        if (!horizontal) {
          start = null;
          return;
        }
      }
      // Only the direction that leads somewhere follows the finger, with resistance.
      const allowed = dx < 0 ? !!handlers.current.onLeft : !!handlers.current.onRight;
      setOffset(allowed ? dx * 0.35 : 0, false);
    };

    const onEnd = (e: TouchEvent) => {
      if (!start || !horizontal) {
        start = null;
        return;
      }
      const touch = e.changedTouches[0];
      const dy = touch ? touch.clientY - start.y : 0;
      start = null;
      const go = Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? handlers.current.onLeft : handlers.current.onRight) : undefined;
      if (go) {
        setOffset(0, false);
        go();
      } else setOffset(0, true);
    };

    const onCancel = () => {
      if (start && horizontal) setOffset(0, true);
      start = null;
    };

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onCancel);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
      setOffset(0, false);
    };
  }, [enabled, threshold, target]);
};
