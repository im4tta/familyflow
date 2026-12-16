import { describe, expect, it } from 'vitest';
import {
  allowanceDue,
  allowanceText,
  balanceText,
  CATCH_UP_DAYS,
  overdrawn,
  type PocketEntry,
  type PocketPlan,
  type PocketRequest,
  pocketBalances,
  pocketEntrySchema,
  pocketPlanId,
  pocketPlanSchema,
  pocketRequestSchema,
  pocketView,
} from '../shared/pocket';

const entry = (patch: Partial<PocketEntry> = {}): PocketEntry => ({
  id: 'e1',
  owner: 'vichea',
  date: '2026-10-10',
  kind: 'allowance',
  amount: 2,
  currency: 'USD',
  ...patch,
});
const plan = (patch: Partial<PocketPlan> = {}): PocketPlan => ({
  id: pocketPlanId('vichea'),
  owner: 'vichea',
  amount: 2,
  currency: 'USD',
  weekday: 6, // Saturday
  startDate: '2026-09-01',
  active: true,
  ...patch,
});

describe('pocket money', () => {
  describe('the balance', () => {
    it('adds what came in and takes what went out, in minor units, per currency', () => {
      const entries = [
        entry({ id: 'a', kind: 'allowance', amount: 2 }),
        entry({ id: 'b', kind: 'bonus', amount: 1.5 }),
        entry({ id: 'c', kind: 'spend', amount: 0.75 }),
        entry({ id: 'd', kind: 'deduct', amount: 0.25 }),
        entry({ id: 'e', kind: 'allowance', amount: 4000, currency: 'KHR' }),
      ];
      expect(pocketBalances(entries)).toEqual({ USD: 250, KHR: 4000 });
      expect(balanceText({ USD: 250, KHR: 4000 })).toBe('$2.50 · 4,000៛');
    });

    it('shows an empty pocket as $0.00, and is exact however many cents are added', () => {
      expect(balanceText({})).toBe('$0.00');
      const tenCents = Array.from({ length: 30 }, (_, i) => entry({ id: `x${i}`, amount: 0.1 }));
      expect(pocketBalances(tenCents)).toEqual({ USD: 300 });
    });

    it('says when a request is more than is there', () => {
      expect(overdrawn({ USD: 250 }, 2.5, 'USD')).toBe(false);
      expect(overdrawn({ USD: 250 }, 2.51, 'USD')).toBe(true);
      expect(overdrawn({ USD: 250 }, 1000, 'KHR')).toBe(true);
      expect(overdrawn({}, 0.01, 'USD')).toBe(true);
    });
  });

  describe('the weekly allowance', () => {
    // 2026-10-24 is a Saturday. Every earlier Saturday in the window has been credited.
    const paid = new Set(['2026-09-26', '2026-10-03', '2026-10-10', '2026-10-17']);
    it('is due on its weekday, and only then', () => {
      expect(allowanceDue(plan(), '2026-10-24', paid)).toEqual(['2026-10-24']);
      expect(allowanceDue(plan(), '2026-10-23', paid)).toEqual([]);
    });

    it('does not credit a day twice', () => {
      expect(allowanceDue(plan(), '2026-10-24', new Set(['2026-10-24', '2026-10-17', '2026-10-10', '2026-10-03']))).toEqual([]);
    });

    it('makes up the Saturdays a stopped job missed, but only a month back', () => {
      expect(allowanceDue(plan(), '2026-10-24', new Set())).toEqual(['2026-10-03', '2026-10-10', '2026-10-17', '2026-10-24']);
      expect(CATCH_UP_DAYS).toBe(28);
    });

    it('starts on the start date, not before', () => {
      expect(allowanceDue(plan({ startDate: '2026-10-15' }), '2026-10-24', new Set())).toEqual(['2026-10-17', '2026-10-24']);
      expect(allowanceDue(plan({ startDate: '2026-10-25' }), '2026-10-24', new Set())).toEqual([]);
    });

    it('is not credited while paused', () => {
      expect(allowanceDue(plan({ active: false }), '2026-10-24', new Set())).toEqual([]);
    });

    it('is written out for the family in each language', () => {
      expect(allowanceText(plan(), 'en')).toBe('$2.00 every Saturday');
      expect(allowanceText(plan({ amount: 4000, currency: 'KHR', weekday: 0 }), 'en')).toBe('4,000៛ every Sunday');
      expect(allowanceText(plan(), 'km')).toBe('$2.00 រៀងរាល់ថ្ងៃ សៅរ៍');
    });
  });

  describe('what is saved', () => {
    it('accepts whole cents and whole riel only', () => {
      expect(pocketEntrySchema.safeParse(entry()).success).toBe(true);
      expect(pocketEntrySchema.safeParse(entry({ amount: 0.005 })).success).toBe(false);
      expect(pocketEntrySchema.safeParse(entry({ amount: 0 })).success).toBe(false);
      expect(pocketEntrySchema.safeParse(entry({ amount: 1500.5, currency: 'KHR' })).success).toBe(false);
      expect(pocketEntrySchema.safeParse(entry({ kind: 'steal' as never })).success).toBe(false);
    });

    it('keeps one allowance per child', () => {
      expect(pocketPlanSchema.safeParse(plan()).success).toBe(true);
      expect(pocketPlanSchema.safeParse(plan({ id: 'something-else' })).success).toBe(false);
      expect(pocketPlanSchema.safeParse(plan({ weekday: 7 })).success).toBe(false);
      expect(pocketPlanSchema.safeParse(plan({ startDate: '2026-02-30' })).success).toBe(false);
    });

    it('needs a title for a request', () => {
      const request: PocketRequest = { id: 'r1', owner: 'vichea', title: 'Ice cream', amount: 1, currency: 'USD', date: '2026-10-24', status: 'pending' };
      expect(pocketRequestSchema.safeParse(request).success).toBe(true);
      expect(pocketRequestSchema.safeParse({ ...request, title: '   ' }).success).toBe(false);
      expect(pocketRequestSchema.safeParse({ ...request, status: 'maybe' }).success).toBe(false);
    });
  });

  describe('a child’s view', () => {
    it('shows each child their own allowance, balance, waiting requests first, and the newest entries first', () => {
      const request = (patch: Partial<PocketRequest>): PocketRequest => ({
        id: 'r',
        owner: 'vichea',
        title: 'Toy',
        amount: 1,
        currency: 'USD',
        date: '2026-10-20',
        status: 'pending',
        ...patch,
      });
      const view = pocketView(
        [
          { username: 'vichea', name: 'Vichea' },
          { username: 'mia', name: 'Mia' },
        ],
        [plan()],
        [entry({ id: 'a', date: '2026-10-10' }), entry({ id: 'b', date: '2026-10-17' }), entry({ id: 'c', owner: 'mia', amount: 5 })],
        [
          request({ id: 'old', status: 'approved', date: '2026-10-01' }),
          request({ id: 'new', date: '2026-10-22' }),
          request({ id: 'other', owner: 'mia', date: '2026-10-22' }),
        ],
      );
      const [vichea, mia] = view;
      expect(vichea.plan?.weekday).toBe(6);
      expect(vichea.balances).toEqual({ USD: 400 });
      expect(vichea.entries.map((e) => e.id)).toEqual(['b', 'a']);
      expect(vichea.requests.map((r) => r.id)).toEqual(['new', 'old']);
      expect(mia.plan).toBeNull();
      expect(mia.balances).toEqual({ USD: 500 });
      expect(mia.requests.map((r) => r.id)).toEqual(['other']);
    });

    it('keeps entries of the same day in the order they were made, newest first, whatever their ids are', () => {
      const day = '2026-10-24';
      const [vichea] = pocketView(
        [{ username: 'vichea', name: 'Vichea' }],
        [],
        [
          entry({ id: 'z', date: day, at: '2026-10-24T01:00:00.000Z', kind: 'allowance' }),
          entry({ id: 'a', date: day, at: '2026-10-24T03:00:00.000Z', kind: 'spend' }),
          entry({ id: 'm', date: day, at: '2026-10-24T02:00:00.000Z', kind: 'bonus' }),
        ],
        [],
      );
      expect(vichea.entries.map((e) => e.kind)).toEqual(['spend', 'bonus', 'allowance']);
    });
  });
});
