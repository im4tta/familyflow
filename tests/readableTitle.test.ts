import { describe, expect, it } from 'vitest';
import { translations } from '../shared/translations';
import { readableTitle } from '../shared/vaccines';

const en = (c: string) => (translations.en as Record<string, string>)[c];
const km = (c: string) => (translations.km as Record<string, string>)[c];

describe('readableTitle', () => {
  it('turns a bare schedule code into its name', () => {
    expect(readableTitle('DPT_HepB_Hib_1', en)).toBe('Pentavalent 1 (DPT-HepB-Hib)');
    expect(readableTitle('DPT_HepB_Hib_1', km)).toBe('អម្បូរប្រាំ ១ (Pentavalent 1)');
  });

  it('matches the longest code, not a shorter one inside it', () => {
    expect(readableTitle('DPT_HepB_Hib_1', en)).not.toContain('HepB_');
  });

  it('replaces a code inside a sentence and ignores letter case', () => {
    const out = readableTitle('opv_1 at the health centre', en);
    expect(out).toBe(`${en('OPV_1')} at the health centre`);
  });

  it('leaves other titles and unknown codes alone', () => {
    expect(readableTitle('Check-up with Dr Sok', en)).toBe('Check-up with Dr Sok');
    expect(readableTitle('ABC_1', en)).toBe('ABC_1');
    expect(readableTitle('OPV_1', () => undefined)).toBe('OPV_1');
  });

  it('has a name for every schedule code in both languages', async () => {
    const { VACCINATION_SCHEDULE } = await import('../shared/constants');
    for (const code of VACCINATION_SCHEDULE.flatMap((s) => s.vaccines)) {
      expect(en(code), code).toBeTruthy();
      expect(km(code), code).toBeTruthy();
    }
  });
});
