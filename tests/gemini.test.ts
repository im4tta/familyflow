import { describe, expect, it } from 'vitest';
import { pickFlashModels } from '../api/_lib/gemini';

const text = ['generateContent', 'countTokens'];
const list = (...names: string[]) => names.map((name) => ({ name: `models/${name}`, supportedGenerationMethods: text }));

describe('choosing a Gemini model from Google’s list', () => {
  it('keeps the Flash models, newest first, Flash before Flash-Lite, finished before preview', () => {
    expect(
      pickFlashModels(list('gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3-flash', 'gemini-3-flash-lite', 'gemini-2.0-flash')),
    ).toEqual(['gemini-3-flash', 'gemini-3-flash-preview', 'gemini-3-flash-lite', 'gemini-2.5-flash']);
  });

  it('leaves out Pro, image, speech, live, embedding and experimental models, and anything that cannot generate text', () => {
    const models = [
      ...list('gemini-3-pro', 'gemini-3-flash-image', 'gemini-3-flash-tts', 'gemini-live-3-flash', 'gemini-3-flash-exp', 'gemini-embedding-001', 'gemma-3-27b'),
      { name: 'models/gemini-3-flash-embed', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2-flash', supportedGenerationMethods: text },
    ];
    expect(pickFlashModels(models)).toEqual(['gemini-2-flash']);
  });

  it('copes with a list that has nothing usable in it', () => {
    expect(pickFlashModels([])).toEqual([]);
    expect(pickFlashModels([{}, { name: 'models/gemini-3-flash' }])).toEqual([]);
  });
});
