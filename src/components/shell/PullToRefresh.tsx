import { RefreshCw } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

const TRIGGER = 70; // px of pull (after resistance) that starts a refresh
const MAX = 96;

/**
 * Pull down at the top of a screen to reload the family's data, as in native apps. The browser's own pull-to-refresh
 * is switched off (overscroll-none) because it reloads the whole app; this only refetches data. Not while a sheet is open.
 */
export const PullToRefresh: React.FC<{ onRefresh: () => Promise<unknown>; label: string }> = ({ onRefresh, label }) => {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  const pullRef = useRef(0);
  const busyRef = useRef(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    const set = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };
    const onStart = (e: TouchEvent) => {
      if (busyRef.current || e.touches.length !== 1 || window.scrollY > 0 || document.body.classList.contains('modal-open')) return;
      start.current = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null) return;
      const dy = e.touches[0].clientY - start.current;
      if (dy <= 0 || window.scrollY > 0) {
        if (pullRef.current) set(0);
        return;
      }
      set(Math.min(MAX, dy * 0.45));
    };
    const onEnd = async () => {
      if (start.current === null) return;
      start.current = null;
      if (pullRef.current < TRIGGER) return set(0);
      busyRef.current = true;
      setBusy(true);
      set(TRIGGER * 0.7);
      try {
        await refresh.current();
      } finally {
        busyRef.current = false;
        setBusy(false);
        set(0);
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  if (!pull && !busy) return null;
  const progress = Math.min(1, pull / TRIGGER);
  return (
    <div
      className="md:hidden fixed inset-x-0 z-[80] flex justify-center pointer-events-none"
      style={{ top: `calc(env(safe-area-inset-top, 0px) + ${Math.round(pull - 28)}px)`, transition: start.current === null ? 'top 200ms ease-out' : 'none' }}
      role="status"
      aria-label={busy ? label : undefined}
    >
      <div className="size-9 rounded-full bg-white dark:bg-slate-800 shadow-lg shadow-black/10 ring-1 ring-black/5 dark:ring-white/10 flex items-center justify-center text-primary">
        <RefreshCw
          size={18}
          strokeWidth={2.4}
          className={busy ? 'animate-spin' : ''}
          style={busy ? undefined : { transform: `rotate(${progress * 270}deg)`, opacity: 0.35 + progress * 0.65 }}
        />
      </div>
    </div>
  );
};
