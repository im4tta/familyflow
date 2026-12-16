import { translations } from './translations.js';

const dictionaries = translations as unknown as Record<string, Record<string, string>>;

/**
 * The text for `key` in `language`. A language that does not exist is read as Khmer (the app's default); a text missing from the chosen
 * language shows in English; a key missing everywhere shows as itself, so a gap is visible without breaking the screen.
 */
export const translate = (language: string, key: string): string => {
  const chosen = dictionaries[language] ?? dictionaries.km;
  return chosen[key] || dictionaries.en[key] || key;
};
