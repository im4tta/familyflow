import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { healViewport } from '../useViewportHeal';

describe('healing the page after the keyboard or a sheet closes', () => {
  let scrolled: [number, number][];
  let active: { tagName: string; isContentEditable?: boolean } | null;
  let modalOpen: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    scrolled = [];
    active = null;
    modalOpen = false;
    vi.stubGlobal('window', {
      scrollX: 0,
      scrollY: 480,
      scrollTo: (x: number, y: number) => scrolled.push([x, y]),
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    });
    vi.stubGlobal('document', {
      get activeElement() {
        return active;
      },
      body: { classList: { contains: (c: string) => c === 'modal-open' && modalOpen } },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('puts the scroll position back where it already is, after the keyboard has had time to close', () => {
    healViewport();
    vi.advanceTimersByTime(500);
    expect(scrolled).toEqual([
      [0, 480],
      [0, 480],
      [0, 480],
    ]);
  });

  it('does nothing while a field still has focus, or a sheet is open', () => {
    active = { tagName: 'INPUT' };
    healViewport();
    vi.advanceTimersByTime(500);
    expect(scrolled).toEqual([]);
    active = { tagName: 'DIV', isContentEditable: true };
    healViewport();
    vi.advanceTimersByTime(500);
    expect(scrolled).toEqual([]);
    active = null;
    modalOpen = true;
    healViewport();
    vi.advanceTimersByTime(500);
    expect(scrolled).toEqual([]);
  });
});
