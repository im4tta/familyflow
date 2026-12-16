import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadOnce } from '../lazyView';

describe('recovering from a screen whose code is gone after an update', () => {
  let reloads: number;
  let store: Map<string, string>;

  beforeEach(() => {
    reloads = 0;
    store = new Map();
    vi.stubGlobal('window', { location: { reload: () => reloads++ } });
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reloads the page once, to get the new version', () => {
    expect(reloadOnce(1_000_000)).toBe(true);
    expect(reloads).toBe(1);
  });

  it('does not reload again right away: a second failure is a real problem and is shown', () => {
    expect(reloadOnce(1_000_000)).toBe(true);
    expect(reloadOnce(1_030_000)).toBe(false);
    expect(reloads).toBe(1);
  });

  it('can reload again for a later update', () => {
    expect(reloadOnce(1_000_000)).toBe(true);
    expect(reloadOnce(1_000_000 + 61_000)).toBe(true);
    expect(reloads).toBe(2);
  });

  it('does not reload at all when the browser blocks storage (it could not tell a loop from a first time)', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(reloadOnce(1_000_000)).toBe(false);
    expect(reloads).toBe(0);
  });
});
