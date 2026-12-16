/**
 * A live background is the one setting that can take a phone browser down: if it runs the page out of memory the page
 * reloads, starts it again and fails again, and the person can never get back to Settings to switch it off. So each
 * start is counted, and a page that stays up for a few seconds (or is closed or left normally, which fires `pagehide`)
 * clears the count. When two starts in a row never cleared it, the background stays off on this device until a new
 * one is chosen.
 */
const KEY = 'familyflow-bg-starts';
const LIMIT = 2;
const STAY_MS = 6000;

const read = (): number => {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
};

const write = (starts: number) => {
  try {
    if (starts > 0) localStorage.setItem(KEY, String(starts));
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked (private window): the guard just does nothing
  }
};

let paused = read() >= LIMIT;

/** True once the page has failed twice in a row with a live background on. */
export const backgroundPaused = () => paused;

/** Lets the live background run again (the person chose one). */
export const resumeBackground = () => {
  paused = false;
  write(0);
};

/** Counts a start of the live background; the returned function (for the effect cleanup) says the page survived. */
export const armBackground = (): (() => void) => {
  write(read() + 1);
  const survived = () => write(0);
  const timer = setTimeout(survived, STAY_MS);
  addEventListener('pagehide', survived);
  return () => {
    clearTimeout(timer);
    removeEventListener('pagehide', survived);
    survived();
  };
};
