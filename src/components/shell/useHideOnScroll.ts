import { useEffect, useState } from 'react';

/**
 * True while the page is being scrolled down, the way native tab bars get out of the way of the content. Scrolling up,
 * reaching the top or the very bottom, or a change of screen brings it back. Small jitters (momentum, rubber-banding)
 * are ignored.
 */
export const useHideOnScroll = (resetKey: unknown, threshold = 8): boolean => {
  const [hidden, setHidden] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new screen always starts with the bar visible
  useEffect(() => setHidden(false), [resetKey]);

  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const atBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 4;
      if (y < 56 || atBottom) setHidden(false);
      else if (y - last > threshold) setHidden(true);
      else if (last - y > threshold) setHidden(false);
      else return; // too small to count: keep comparing against the same point
      last = y;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [threshold]);

  return hidden;
};
