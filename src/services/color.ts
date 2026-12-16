/** WCAG relative luminance of an sRGB colour given as [r, g, b] in 0–255. */
const luminance = ([r, g, b]: readonly number[]): number => {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

/** WCAG contrast ratio between two colours (1 to 21). */
export const contrast = (a: readonly number[], b: readonly number[]): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const WHITE = [255, 255, 255] as const;
const INK = [27, 23, 48] as const;

/** The text colour (white or the app's ink) that reads better on `background`, as space-separated channels for a CSS variable. */
export const readableOn = (background: readonly number[]): string => (contrast(WHITE, background) >= contrast(INK, background) ? WHITE : INK).join(' ');
