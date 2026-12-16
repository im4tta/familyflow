import { useSyncExternalStore } from 'react';

/**
 * Liquid Glass (the real, refracting kind from @zakisheriff/liquid-glass) is the app's look when Settings → Appearance → Style is
 * "Liquid glass". How much of it a device can afford is a per-device choice (a cheaper phone should not pay for what a better one
 * shows), kept on the device.
 *
 *  - full:  refracting controls, sheets and the main cards. Every card is its own refracting surface, so this is the heavy one: scrolling
 *           Home with the CPU slowed 4x took about twice the frame time of light.
 *  - light: refracting controls and sheets only; cards use the frosted material, and refraction is gentler
 *  - off:   the earlier frosted look, none of the package's components
 *  - auto:  full on a computer (fine pointer, enough cores and memory), light on a phone or tablet
 */
export type LiquidLevel = 'auto' | 'full' | 'light' | 'off';

interface Liquid {
  /** The package's components are used. */
  on: boolean;
  /** Large surfaces (cards) refract as well, not only controls and sheets. */
  cards: boolean;
  /** 1-10, how strongly the glass bends the light behind it. */
  intensity: number;
}

const KEY = 'ff_liquid_level';
const EVENT = 'familyflow:liquid';
const INTENSITY = { low: 3, medium: 5, high: 6 } as const;

const readLevel = (): LiquidLevel => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'full' || v === 'light' || v === 'off' ? v : 'auto';
  } catch {
    return 'auto';
  }
};

/** A computer: a mouse or trackpad, and enough cores and memory. (`deviceMemory` exists only in Chromium; other browsers are assumed capable.) */
const capable = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return window.matchMedia('(pointer: fine)').matches && (nav.deviceMemory ?? 8) > 4 && (nav.hardwareConcurrency ?? 8) > 4;
};

let style = 'liquid';
let intensity: keyof typeof INTENSITY = 'high';
let level: LiquidLevel = readLevel();
let current: Liquid = { on: false, cards: false, intensity: 5 };

const compute = (): Liquid => {
  const on = style === 'liquid' && level !== 'off';
  const cards = on && (level === 'full' || (level === 'auto' && capable()));
  return { on, cards, intensity: cards ? INTENSITY[intensity] : Math.min(INTENSITY[intensity], 4) };
};

const publish = () => {
  const next = compute();
  if (next.on === current.on && next.cards === current.cards && next.intensity === current.intensity) return;
  current = next;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
};

/** The app tells the store which style and glass intensity the settings ask for. */
export const setLiquidSettings = (appStyle: string, glassIntensity: string) => {
  style = appStyle;
  intensity = glassIntensity === 'low' || glassIntensity === 'medium' ? glassIntensity : 'high';
  publish();
};

export const getLiquidLevel = (): LiquidLevel => level;

export const setLiquidLevel = (next: LiquidLevel) => {
  level = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* the choice lasts until the page closes */
  }
  publish();
};

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

current = compute();

/** What the screens should do about Liquid Glass right now (also readable outside a component). */
export const getLiquid = (): Liquid => current;

/** What the screens should do about Liquid Glass right now. Changes when the style or the device level changes. */
export const useLiquid = (): Liquid => useSyncExternalStore(subscribe, getLiquid, getLiquid);
