import { describe, expect, it } from 'vitest';
import { bottleStatus, bottlesFor, type MedBottle, medBottleSchema } from '../shared/cabinet';

const bottle = (patch: Partial<MedBottle> = {}): MedBottle => ({
  id: 'b',
  name: 'Calpol',
  generic: null,
  strength: '120 mg/5 mL',
  form: 'syrup',
  openedOn: '',
  expiresOn: '2027-06-30',
  keepDays: null,
  memberId: null,
  note: null,
  ...patch,
});

describe('the medicine cabinet', () => {
  it('says whether a bottle may still be used: its date, or how long it keeps once opened', () => {
    expect(bottleStatus(bottle(), '2026-12-03')).toMatchObject({ state: 'ok', useBy: '2027-06-30' });
    expect(bottleStatus(bottle({ expiresOn: '2026-12-20' }), '2026-12-03')).toMatchObject({ state: 'expiresSoon', daysLeft: 17 });
    expect(bottleStatus(bottle({ expiresOn: '2026-11-30' }), '2026-12-03').state).toBe('expired');
    // A syrup keeps about a month once opened.
    expect(bottleStatus(bottle({ openedOn: '2026-10-20' }), '2026-12-03')).toMatchObject({ state: 'openTooLong', useBy: '2026-11-19' });
    expect(bottleStatus(bottle({ openedOn: '2026-10-20', keepDays: 90 }), '2026-12-03').state).toBe('ok');
    expect(bottleStatus(bottle({ finished: true }), '2026-12-03').state).toBe('finished');
    expect(medBottleSchema.safeParse(bottle()).success).toBe(true);
  });

  it('finds the bottle a medicine is given from, by name or by ingredient, good ones first', () => {
    const all = [bottle({ id: 'old', expiresOn: '2026-01-01' }), bottle({ id: 'new' }), bottle({ id: 'ibu', name: 'Nurofen', strength: '100 mg/5 mL' })];
    expect(bottlesFor(all, 'Calpol', { today: '2026-12-03' }).map((b) => b.bottle.id)).toEqual(['new', 'old']);
    // "Paracetamol" is what Calpol is.
    expect(bottlesFor(all, 'Paracetamol', { today: '2026-12-03' }).map((b) => b.bottle.id)).toEqual(['new', 'old']);
    expect(bottlesFor(all, 'Ibuprofen', { today: '2026-12-03' }).map((b) => b.bottle.id)).toEqual(['ibu']);
    expect(bottlesFor(all, 'Salbutamol', { today: '2026-12-03' })).toEqual([]);
  });
});
