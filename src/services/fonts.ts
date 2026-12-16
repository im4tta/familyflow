import type { AppSettings } from '@shared/types';

/**
 * Inter and Kantumruy Pro load with the app (src/fonts.css). The two optional English fonts in Settings are fetched only when
 * chosen or previewed, so people who never change the font never download them.
 */
const requested = new Set<string>();

export const loadOptionalFont = (font: AppSettings['font']) => {
  if (requested.has(font)) return;
  if (font === 'quicksand') import('../fonts-quicksand.css');
  else if (font === 'newsreader') import('../fonts-newsreader.css');
  else return;
  requested.add(font);
};
