/**
 * Soft chimes for the moments worth hearing: points earned, a celebration, a new level. Made with the browser's own
 * audio (no files), quiet, and off until a parent turns them on in Manage.
 */

const KEY = 'ff_sound';

export const isSoundOn = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export const setSoundOn = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // private mode: it just won't be remembered
  }
};

type Chime = 'tap' | 'points' | 'party' | 'levelup';

/** Frequency (Hz), when it starts (s) and how long it rings (s). */
type Note = [number, number, number];

const CHIMES: Record<Chime, Note[]> = {
  tap: [[660, 0, 0.08]],
  points: [
    [880, 0, 0.14],
    [1318.5, 0.08, 0.24],
  ],
  party: [
    [523.25, 0, 0.16],
    [659.25, 0.1, 0.16],
    [783.99, 0.2, 0.16],
    [1046.5, 0.3, 0.45],
  ],
  levelup: [
    [392, 0, 0.14],
    [523.25, 0.12, 0.14],
    [659.25, 0.24, 0.14],
    [783.99, 0.36, 0.14],
    [1046.5, 0.5, 0.6],
  ],
};

let context: AudioContext | null = null;

const audio = (): AudioContext | null => {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context ??= new Ctor();
  if (context.state === 'suspended') void context.resume();
  return context;
};

export const chime = (kind: Chime) => {
  if (!isSoundOn()) return;
  try {
    const a = audio();
    if (!a) return;
    const t0 = a.currentTime;
    for (const [freq, start, ring] of CHIMES[kind]) {
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + start);
      gain.gain.exponentialRampToValueAtTime(0.11, t0 + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + ring);
      osc.connect(gain).connect(a.destination);
      osc.start(t0 + start);
      osc.stop(t0 + start + ring + 0.05);
    }
  } catch {
    // no audio here: the animation is enough
  }
};
