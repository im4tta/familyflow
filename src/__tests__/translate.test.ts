import { translate } from '@shared/translate';
import { translations } from '@shared/translations';
import { describe, expect, it } from 'vitest';

describe('translations', () => {
  it('has English and Khmer', () => {
    expect(translations.en.appName).toBe('FamilyFlow');
    expect(translations.km.appName).toBe('FamilyFlow');
  });

  it('has matching keys between languages', () => {
    const enKeys = Object.keys(translations.en).sort();
    const kmKeys = Object.keys(translations.km).sort();
    expect(enKeys).toEqual(kmKeys);
  });

  describe('looking a text up', () => {
    it('returns the chosen language, and Khmer for a language that does not exist', () => {
      expect(translate('en', 'appName')).toBe('FamilyFlow');
      expect(translate('km', 'cancel')).toBe(translations.km.cancel);
      expect(translate('fr', 'cancel')).toBe(translations.km.cancel);
    });

    it('falls back to English for a text the chosen language lacks, and to the key itself when nobody has it', () => {
      const km = translations.km as Record<string, string>;
      const saved = km.cancel;
      delete km.cancel;
      try {
        expect(translate('km', 'cancel')).toBe(translations.en.cancel);
        expect(translate('km', 'noSuchKeyAnywhere')).toBe('noSuchKeyAnywhere');
      } finally {
        km.cancel = saved;
      }
    });
  });
});
