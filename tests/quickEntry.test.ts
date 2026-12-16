import { describe, expect, it } from 'vitest';
import { parseAmount, parseNumber, parseQuickExpense, parseQuickGrowth } from '../api/_lib/quickEntry';

describe('quick mode (spending without the AI)', () => {
  it.each([
    ['coffee 2.50', { title: 'Coffee', amountUsd: 2.5, currency: 'USD', category: 'Food' }],
    ['$12 diapers', { title: 'Diapers', amountUsd: 12, currency: 'USD', category: 'Childcare' }],
    ['lunch 4.5 at Lucky', { title: 'Lunch', amountUsd: 4.5, category: 'Food', location: 'Lucky' }],
    ['សាំង 80000 រៀល', { title: 'សាំង', amount: 80000, amountUsd: 20, currency: 'KHR', category: 'Fuel' }],
    ['សាំង ៨០០០០', { amountUsd: 20, currency: 'KHR', category: 'Fuel' }],
    ['80,000៛ សាំង', { amountUsd: 20, currency: 'KHR', category: 'Fuel' }],
    ['grab 20k', { title: 'Grab', amount: 20000, amountUsd: 5, currency: 'KHR', category: 'Travel' }],
    ['ទឹកដោះគោ 15$', { amountUsd: 15, currency: 'USD', category: 'Childcare' }],
    ['pharmacy 6000', { amountUsd: 1.5, currency: 'KHR', category: 'Medical' }],
  ])('%s', (text, expected) => {
    expect(parseQuickExpense(text)).toMatchObject(expected);
  });

  it.each([
    'Vichea is 88 cm 12.4 kg',
    'Vichea has a fever 38.5',
    'coffee 2.50 yesterday',
    'how much coffee 3',
    'paid 5', // no kind of spending named
    'coffee 2 and cake 3', // two amounts
    'hello',
    '/today',
    'change lunch to 15',
    'ម្សិលមិញ សាំង 80000 រៀល',
  ])('leaves "%s" to the AI', (text) => {
    expect(parseQuickExpense(text)).toBeNull();
  });
});

describe('quick growth entries', () => {
  it.each([
    ['Vichea 88cm 12.4kg', { heightCm: 88, weightKg: 12.4, who: 'Vichea' }],
    ['88 cm 12,4 kg', { heightCm: 88, weightKg: 12.4, who: '' }],
    ['Vichea is 88cm and 12.4kg, head 47cm', { heightCm: 88, weightKg: 12.4, headCm: 47 }],
    ['កម្ពស់ ៨៨ cm ទម្ងន់ ១២.៤ គីឡូ', { heightCm: 88, weightKg: 12.4 }],
  ])('%s', (text, expected) => {
    expect(parseQuickGrowth(text)).toMatchObject(expected);
  });

  it.each(['Vichea 88cm', 'coffee 2.50', 'is Vichea 88cm 12kg normal?', 'rice 5kg $8'])('leaves "%s" alone', (text) => {
    expect(parseQuickGrowth(text)).toBeNull();
  });

  it.each([
    ['12.5', { amountUsd: 12.5, currency: 'USD' }],
    ['$12.5', { amountUsd: 12.5, currency: 'USD' }],
    ['1500 usd', { amountUsd: 1500, currency: 'USD' }],
    ['50000', { amount: 50000, amountUsd: 12.5, currency: 'KHR' }],
    ['50000៛', { amountUsd: 12.5, currency: 'KHR' }],
    ['50,000 riel', { amountUsd: 12.5, currency: 'KHR' }],
    ['50k', { amount: 50000, amountUsd: 12.5, currency: 'KHR' }],
    ['៥០០០០', { amountUsd: 12.5, currency: 'KHR' }],
  ])('reads the amount "%s" on its own', (text, expected) => {
    expect(parseAmount(text)).toMatchObject(expected);
  });

  it('rejects what is not an amount or a measurement', () => {
    for (const text of ['', 'lots', '0', '$5៛', '12.5.5']) expect(parseAmount(text)).toBeNull();
    expect(parseNumber('12,4 kg')).toBe(12.4);
    expect(parseNumber('៣២ លីត្រ')).toBe(32);
    expect(parseNumber('tall')).toBeNull();
  });
});
