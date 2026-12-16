import type { TranslateFn } from '@shared/types';
import { Moon, Pill, Thermometer, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { fill, timeLabel } from '../medicine/format';

interface NightMedicine {
  key: string;
  name: string;
  amount: string;
  /** May be given now (ok, due), or not yet (wait, later) with the time it may. */
  ready: boolean;
  until: string | null;
}

interface Props {
  t: TranslateFn;
  title: string;
  who: string;
  /** The time now ("02:14") and the latest temperature with its time. */
  clock: string;
  lastTemp: { celsius: number; clock: string } | null;
  meds: NightMedicine[];
  onGive: (key: string) => void;
  onCheck: () => void;
  onClose: () => void;
}

/**
 * The illness card for the night: a black screen with dim amber words, so it does not wake anyone, and buttons big enough to tap half
 * asleep: each medicine that may be given now (one tap writes it down, with Undo), the ones not yet with the time they may, and the
 * temperature. The screen is kept on while it is open, where the phone allows.
 */
export const NightMode: React.FC<Props> = ({ t, title, who, clock, lastTemp, meds, onGive, onCheck, onClose }) => {
  // The latest close, without starting the effect again on every render (the card re-renders every 30 seconds).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock
      ?.request('screen')
      .then((l) => {
        lock = l;
      })
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      void lock?.release().catch(() => {});
    };
  }, []);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('nightTitle')}
      className="fixed inset-0 z-[9000] flex flex-col overflow-y-auto bg-black px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-[calc(env(safe-area-inset-top)+16px)] text-amber-200/80"
    >
      <div className="mb-6 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-footnote text-amber-200/50">
            <Moon size={14} aria-hidden="true" />
            {[who, title].filter(Boolean).join(' · ')}
          </p>
          <p className="mt-1 text-[44px] font-semibold leading-none tabular-nums text-amber-100/80">{timeLabel(t, clock)}</p>
          {lastTemp && (
            <p className="mt-2 text-body text-amber-200/60">
              🌡 {fill(t('nightLastTemp'), { c: lastTemp.celsius.toFixed(1), time: timeLabel(t, lastTemp.clock) })}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-amber-200/70 active:scale-95"
        >
          <X size={22} aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-3">
        {meds.map((m) =>
          m.ready ? (
            <button
              key={m.key}
              type="button"
              onClick={() => onGive(m.key)}
              className="flex min-h-[84px] w-full items-center gap-4 rounded-3xl border border-amber-700/40 bg-amber-900/25 px-5 text-left active:scale-[0.98]"
            >
              <Pill size={28} className="shrink-0 text-amber-300/80" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-title3 font-semibold text-amber-100/90">{fill(t('nightGive'), { name: m.name })}</span>
                {m.amount && <span className="block text-body text-amber-200/60">{m.amount}</span>}
              </span>
            </button>
          ) : (
            <div key={m.key} className="flex min-h-[72px] items-center gap-4 rounded-3xl bg-white/[0.04] px-5 text-amber-200/40">
              <Pill size={24} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-body font-semibold">{m.name}</span>
                <span className="block text-footnote">⏳ {m.until ? fill(t('medsWait'), { time: m.until }) : t('nightNotYet')}</span>
              </span>
            </div>
          ),
        )}
        <button
          type="button"
          onClick={onCheck}
          className="flex min-h-[84px] w-full items-center gap-4 rounded-3xl border border-white/10 bg-white/[0.05] px-5 text-left active:scale-[0.98]"
        >
          <Thermometer size={28} className="shrink-0 text-amber-300/70" aria-hidden="true" />
          <span className="text-title3 font-semibold text-amber-100/80">{t('illCheckShort')}</span>
        </button>
      </div>
    </div>,
    document.body,
  );
};
