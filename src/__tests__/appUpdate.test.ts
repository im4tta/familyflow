// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { isQuiet, shouldReloadNow } from '../services/appUpdate';

const setVisibility = (state: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });

describe('moving to a new version without losing anything', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    setVisibility('visible');
  });

  it('is quiet on a plain screen', () => {
    expect(isQuiet(document, 0)).toBe(true);
  });

  it('waits while something is being typed, a sheet or question is open, an Undo is showing, or a save is on its way', () => {
    document.body.innerHTML = '<input id="a" />';
    (document.getElementById('a') as HTMLInputElement).focus();
    expect(isQuiet(document, 0)).toBe(false);

    document.body.innerHTML = '<div role="dialog"></div>';
    expect(isQuiet(document, 0)).toBe(false);
    document.body.innerHTML = '<div role="alertdialog"></div>';
    expect(isQuiet(document, 0)).toBe(false);
    document.body.innerHTML = '<div role="status"><div>Given at 8:00 AM <button>Undo</button></div></div>';
    expect(isQuiet(document, 0)).toBe(false);
    // A message without Undo does not hold it back.
    document.body.innerHTML = '<div role="status"><div>Saved</div></div>';
    expect(isQuiet(document, 0)).toBe(true);

    expect(isQuiet(document, 1)).toBe(false);
  });

  it('reloads when the app is in the background or has only just come to the front, never while it is being used', () => {
    const now = 1_000_000;
    setVisibility('hidden');
    expect(shouldReloadNow(document, 0, now - 60 * 60_000, now)).toBe(true);
    setVisibility('visible');
    expect(shouldReloadNow(document, 0, now - 5_000, now)).toBe(true);
    expect(shouldReloadNow(document, 0, now - 60_000, now)).toBe(false);
    // Just opened, but a sheet is already open: wait.
    document.body.innerHTML = '<div role="dialog"></div>';
    expect(shouldReloadNow(document, 0, now - 5_000, now)).toBe(false);
  });
});
