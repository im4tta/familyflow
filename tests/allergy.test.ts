import { describe, expect, it } from 'vitest';
import { allergyHit } from '../shared/allergy';

describe('a medicine the child is allergic to', () => {
  it('matches the name, the ingredient, or the medicine family, and nothing else', () => {
    expect(allergyHit('Penicillin, peanuts', 'Augmentin', 'amoxicillin + clavulanate')).toBe('Penicillin');
    expect(allergyHit('Allergic to ibuprofen', 'Nurofen', null)).toBe('ibuprofen');
    expect(allergyHit('Metronidazole (rash)', 'Flagyl', 'metronidazole')).toBe('Metronidazole (rash)');
    expect(allergyHit('Allergies: metronidazole.', 'Metronidazole', null)).toBe('metronidazole.');
    expect(allergyHit('Severe rash, hives', 'Paracetamol', null)).toBeNull();
    expect(allergyHit('NSAIDs', 'Brufen syrup', null)).toBe('NSAIDs');
    expect(allergyHit('sulfa drugs', 'Bactrim', 'co-trimoxazole')).toBe('sulfa drugs');
    expect(allergyHit('Paracetamol', 'Pediacetamol', 'Paracetamol')).toBe('Paracetamol');
    expect(allergyHit('Penicillin, peanuts', 'Paracetamol', null)).toBeNull();
    expect(allergyHit('', 'Amoxicillin', null)).toBeNull();
    expect(allergyHit('dust and egg', 'Salbutamol', null)).toBeNull();
    // Written in Khmer.
    expect(allergyHit('អាលែហ្ស៊ីនឹង ប៉េនីស៊ីលីន', 'Augmentin', 'amoxicillin')).toBe('អាលែហ្ស៊ីនឹង ប៉េនីស៊ីលីន');
    expect(allergyHit('ប៉ារ៉ាសេតាម៉ុល', 'Calpol', 'Paracetamol')).toBe('ប៉ារ៉ាសេតាម៉ុល');
    expect(allergyHit('ថ្នាំក្អកខ្មែរ', 'ថ្នាំក្អកខ្មែរ', null)).toBe('ថ្នាំក្អកខ្មែរ');
    expect(allergyHit('ដំឡូង', 'Paracetamol', null)).toBeNull();
    expect(allergyHit('អាលែហ្ស៊ីនឹង ថ្នាំ ដំឡូង', 'ថ្នាំក្អក', null)).toBeNull();
  });
});
