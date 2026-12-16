import { describe, expect, it } from 'vitest';
import type { AttentionItem } from '../shared/attention';
import { attentionText } from '../shared/attentionText';
import { translate } from '../shared/translate';

const item = (over: Partial<AttentionItem>): AttentionItem => ({
  kind: 'homeworkDue',
  area: 'Education',
  severity: 'soon',
  id: 'x',
  title: 'Reading',
  who: 'Vichea',
  date: '2026-10-21',
  days: 1,
  ...over,
});
const fmt = (iso: string) => iso.slice(5);

describe('one line about what needs attention', () => {
  it('says it in English and Khmer, with the child, the title and when', () => {
    const en = (key: string) => translate('en', key);
    const km = (key: string) => translate('km', key);
    expect(attentionText(item({}), en, fmt)).toBe('Vichea: “Reading” is due Tomorrow');
    expect(attentionText(item({ days: 0 }), en, fmt)).toContain('Today');
    expect(attentionText(item({ kind: 'homeworkLate', days: -2, date: '2026-10-18' }), en, fmt)).toBe('Vichea: “Reading” was due 10-18');
    expect(attentionText(item({ kind: 'loanDue', title: 'Car loan', who: undefined, days: 5 }), en, fmt)).toBe('Car loan: payment due in 5 days');
    expect(attentionText(item({ kind: 'documentExpiring', title: 'Passport', who: 'Chanthy', days: 12 }), en, fmt)).toBe(
      'Chanthy: Passport expires in 12 days',
    );
    expect(attentionText(item({}), km, fmt)).toContain('Reading');
    expect(attentionText(item({}), km, fmt)).not.toContain('{');
  });

  it('leaves no placeholder behind for any kind', () => {
    const kinds = ['loanLate', 'loanDue', 'homeworkLate', 'homeworkDue', 'schoolEvent', 'documentExpired', 'documentExpiring', 'goalLate', 'goalDue'] as const;
    for (const lang of ['en', 'km'] as const)
      for (const kind of kinds) expect(attentionText(item({ kind }), (k) => translate(lang, k), fmt)).not.toMatch(/\{(who|title|when|date)\}/);
  });
});
