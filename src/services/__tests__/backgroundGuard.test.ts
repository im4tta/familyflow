import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'familyflow-bg-starts';

describe('the live background crash guard', () => {
  let store: Map<string, string>;
  let listeners: Map<string, () => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    store = new Map();
    listeners = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    vi.stubGlobal('addEventListener', (name: string, fn: () => void) => void listeners.set(name, fn));
    vi.stubGlobal('removeEventListener', (name: string) => void listeners.delete(name));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Each "page load" imports the module afresh, as a reload would.
  const load = () => import('../backgroundGuard');

  it('counts a start and clears it once the page has stayed up for a few seconds', async () => {
    const { armBackground } = await load();
    armBackground();
    expect(store.get(KEY)).toBe('1');
    vi.advanceTimersByTime(5000);
    expect(store.get(KEY)).toBe('1');
    vi.advanceTimersByTime(1500);
    expect(store.has(KEY)).toBe(false);
  });

  it('clears the count when the background is taken away, or the page is left normally', async () => {
    const first = (await load()).armBackground();
    first();
    expect(store.has(KEY)).toBe(false);

    (await load()).armBackground();
    expect(store.get(KEY)).toBe('1');
    listeners.get('pagehide')?.();
    expect(store.has(KEY)).toBe(false);
  });

  it('pauses the background on this device after two starts in a row that never cleared (the page crashed)', async () => {
    let page = await load();
    expect(page.backgroundPaused()).toBe(false);
    page.armBackground(); // crash: no timer, no pagehide, no cleanup

    vi.resetModules();
    page = await load();
    expect(page.backgroundPaused()).toBe(false); // one crash is not enough
    page.armBackground();

    vi.resetModules();
    page = await load();
    expect(page.backgroundPaused()).toBe(true);
  });

  it('a start that survives resets the run of crashes', async () => {
    (await load()).armBackground(); // crash
    vi.resetModules();
    const page = await load();
    page.armBackground();
    vi.advanceTimersByTime(7000); // this one stayed up
    vi.resetModules();
    expect((await load()).backgroundPaused()).toBe(false);
  });

  it('runs again once a new background is chosen', async () => {
    store.set(KEY, '2');
    const page = await load();
    expect(page.backgroundPaused()).toBe(true);
    page.resumeBackground();
    expect(page.backgroundPaused()).toBe(false);
    expect(store.has(KEY)).toBe(false);
    vi.resetModules();
    expect((await load()).backgroundPaused()).toBe(false);
  });

  it('does nothing, and does not throw, when the browser blocks storage', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    const page = await load();
    expect(page.backgroundPaused()).toBe(false);
    expect(() => page.armBackground()()).not.toThrow();
    expect(() => page.resumeBackground()).not.toThrow();
  });
});
