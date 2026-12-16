import { describe, expect, it } from 'vitest';
import { contrast, readableOn } from '../services/color';

const hex = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));

describe('readable text on an accent', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 0);
    expect(contrast([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
    expect(contrast(hex('#526074'), [255, 255, 255])).toBeGreaterThan(6);
  });

  it('picks white on deep accents and ink on light ones', () => {
    expect(readableOn(hex('#4F46E5'))).toBe('255 255 255'); // indigo
    expect(readableOn(hex('#7C4DDB'))).toBe('255 255 255'); // lavender
    expect(readableOn(hex('#84cc16'))).toBe('27 23 48'); // lime
    expect(readableOn(hex('#06b6d4'))).toBe('27 23 48'); // cyan
    expect(readableOn(hex('#a382e6'))).toBe('27 23 48'); // lavender lifted for dark mode
  });

  it('always reaches at least 4.5:1 for every accent, in light and in dark mode', () => {
    const accents = ['#4F46E5', '#E11D48', '#2563EB', '#059669', '#F97316', '#7C3AED', '#06b6d4', '#d946ef', '#84cc16', '#D42426', '#7C4DDB', '#5753B0'];
    for (const a of accents) {
      const light = hex(a);
      const dark = light.map((c) => Math.round(c * 0.7 + 255 * 0.3));
      for (const bg of [light, dark]) {
        const text = readableOn(bg).split(' ').map(Number);
        expect(contrast(text, bg), `${a} ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
