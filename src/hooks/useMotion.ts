import { useEffect, useRef, useState } from 'react';

/** People who ask their phone for less motion get the final state at once, with nothing counting, filling or flying. */
export const prefersReducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A number that counts up (or down) to `value`: from zero when the screen opens, and from wherever it is when the value
 * changes later, so a balance visibly climbs when points are added.
 */
export const useCountUp = (value: number, ms = 800): number => {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (prefersReducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const next = start + (value - start) * (1 - (1 - p) ** 3);
      from.current = next;
      setShown(next);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return shown;
};

/**
 * `value` one painted frame after the screen first shows it (zero until then), so a bar or ring with a CSS transition on
 * its width or stroke grows in instead of appearing full.
 */
export const useGrow = (value: number): number => {
  const [grown, setGrown] = useState(() => (prefersReducedMotion() ? value : 0));
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setGrown(value));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [value]);
  return grown;
};
