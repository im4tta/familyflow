import { describe, expect, it } from 'vitest';
import { fold, groupHits, type SearchEntry, search } from '../shared/search';

const entry = (over: Partial<SearchEntry> & { title: string }): SearchEntry => ({ kind: 'expense', id: over.title, target: { category: 'Finance' }, ...over });

const entries: SearchEntry[] = [
  entry({ title: 'Pharmacy Sok', kind: 'expense', subtitle: 'Health · 2026-10-02', date: '2026-10-02' }),
  entry({ title: 'Dr Sok visit', kind: 'health', extra: 'Calmette hospital', date: '2026-09-01' }),
  entry({ title: 'Mathematics', kind: 'subject' }),
  entry({ title: 'Math test unit 3', kind: 'grade', date: '2026-10-05' }),
  entry({ title: 'ភាសាខ្មែរ', kind: 'subject' }),
  entry({ title: 'Passport', kind: 'document', subtitle: 'Identity', extra: 'Vichea' }),
  entry({ title: 'Car loan', kind: 'loan', extra: 'ABA Bank' }),
  entry({ title: 'Café Rouge', kind: 'expense', date: '2026-10-09' }),
];

describe('search', () => {
  it('finds nothing for an empty query', () => {
    expect(search(entries, '')).toEqual([]);
    expect(search(entries, '   ')).toEqual([]);
  });

  it('puts titles that start with the word before those that merely contain it', () => {
    expect(search(entries, 'math').map((h) => h.title)).toEqual(['Math test unit 3', 'Mathematics']);
    // both have the word at the start of a word, so the newer one is first
    expect(search(entries, 'sok').map((h) => h.title)).toEqual(['Pharmacy Sok', 'Dr Sok visit']);
    expect(search(entries, 'phar').map((h) => h.title)).toEqual(['Pharmacy Sok']);
  });

  it('needs every word, in any order, and looks in the second line and the hidden words too', () => {
    expect(search(entries, 'sok pharmacy').map((h) => h.title)).toEqual(['Pharmacy Sok']);
    expect(search(entries, 'calmette').map((h) => h.title)).toEqual(['Dr Sok visit']);
    expect(search(entries, 'aba').map((h) => h.title)).toEqual(['Car loan']);
    expect(search(entries, 'sok xyz')).toEqual([]);
  });

  it('ignores capitals and accents, and finds Khmer as written', () => {
    expect(search(entries, 'CAFE').map((h) => h.title)).toEqual(['Café Rouge']);
    expect(search(entries, 'café').map((h) => h.title)).toEqual(['Café Rouge']);
    expect(search(entries, 'ភាសា').map((h) => h.title)).toEqual(['ភាសាខ្មែរ']);
    expect(fold('ខ្មែរ')).toBe('ខ្មែរ');
  });

  it('puts the newer first among equal matches and respects the limit', () => {
    const many = [
      entry({ title: 'Rice', id: 'a', date: '2026-01-01' }),
      entry({ title: 'Rice', id: 'b', date: '2026-03-01' }),
      entry({ title: 'Rice', id: 'c', date: '2026-02-01' }),
    ];
    expect(search(many, 'rice').map((h) => h.id)).toEqual(['b', 'c', 'a']);
    expect(search(many, 'rice', 2)).toHaveLength(2);
  });

  it('groups the hits by kind, best group first, and counts what was left out', () => {
    const hits = search(
      [...Array.from({ length: 7 }, (_, i) => entry({ title: `Sok ${i}`, id: `e${i}` })), entry({ title: 'Sok clinic', kind: 'health', id: 'h' })],
      'sok',
    );
    const groups = groupHits(hits, 5);
    expect(groups.map((g) => [g.kind, g.hits.length, g.more])).toEqual([
      ['expense', 5, 2],
      ['health', 1, 0],
    ]);
  });
});
