import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { prefersReducedMotion, useCountUp } from '../../hooks/useMotion';
import { chime } from '../../services/sound';
import { ConfettiBurst } from '../UI';

/** A number that counts up to its value. `format` writes it (dollars, say); without it whole numbers are shown. */
export const CountUp: React.FC<{ value: number; format?: (n: number) => string; ms?: number }> = ({ value, format, ms }) => {
  const n = useCountUp(value, ms);
  // A whole-number target counts in whole numbers (no stray cents on the way to $5,000).
  const step = Number.isInteger(value) ? Math.round(n) : Math.round(n * 100) / 100;
  return format ? format(step) : Math.round(n);
};

/** A short buzz on phones that have one, for the moments worth feeling (a duty done, a goal reached). */
export const buzz = (pattern: number | number[] = 12) => {
  try {
    if (!prefersReducedMotion()) navigator.vibrate?.(pattern);
  } catch {
    // not supported: the animation is enough
  }
};

interface Floater {
  id: number;
  x: number;
  y: number;
  text: string;
}

/**
 * "+5 pts" rising out of the button that was tapped. Call `float(element, text)` and render `node` once in the screen.
 * Without an element it rises from the middle of the screen.
 */
export const usePointsFloat = () => {
  const [items, setItems] = useState<Floater[]>([]);
  const seq = useRef(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const float = useCallback((el: Element | null, text: string) => {
    chime('points');
    if (prefersReducedMotion()) return;
    const r = el?.getBoundingClientRect();
    const id = ++seq.current;
    const x = r ? r.left + r.width / 2 : window.innerWidth / 2;
    const y = r ? r.top : window.innerHeight / 2;
    setItems((prev) => [...prev, { id, x, y, text }]);
    timers.current.push(window.setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== id)), 1100));
  }, []);

  // On the page itself, not inside the screen: a screen that has animated in is transformed, which would make these
  // viewport coordinates relative to it.
  const node = createPortal(
    items.map((i) => (
      <span key={i.id} aria-hidden="true" className="points-float pop-sm bg-fill text-on-fill" style={{ left: i.x, top: i.y }}>
        {i.text}
      </span>
    )),
    document.body,
  );
  return { float, node };
};

/** A switch for the confetti: `fire()` turns `on` true for two seconds. */
export const useCelebrate = (ms = 2000): [boolean, () => void] => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  const fire = useCallback(() => {
    chime('party');
    setOn(true);
  }, []);
  return [on, fire];
};

/** The confetti, drawn over the whole page (see usePointsFloat for why it is not drawn inside the screen). */
export const Celebration: React.FC<{ show: boolean }> = ({ show }) => createPortal(<ConfettiBurst show={show} />, document.body);
