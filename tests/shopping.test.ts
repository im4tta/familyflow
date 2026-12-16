import { describe, expect, it } from 'vitest';
import {
  boughtItems,
  openItems,
  type ShoppingItem,
  SUPPLY_LEAD_DAYS,
  type Supply,
  shoppingItemSchema,
  sortedSupplies,
  splitItems,
  supplyDue,
  supplyItemId,
  supplySchema,
  supplyState,
} from '../shared/shopping';

const item = (patch: Partial<ShoppingItem> = {}): ShoppingItem => ({ id: 'i1', title: 'Milk', done: false, addedOn: '2026-10-20', ...patch });
const rice: Supply = { id: 'rice', name: 'Rice', everyDays: 30, lastBought: '2026-10-01', remind: true };

describe('shopping list and supplies', () => {
  describe('typing several things at once', () => {
    it('splits on commas, semicolons and lines, trims, and drops repeats', () => {
      expect(splitItems('milk, eggs\n  rice ;  MILK,, ')).toEqual(['milk', 'eggs', 'rice']);
      expect(splitItems('   ')).toEqual([]);
      expect(splitItems('ទឹកដោះគោ، ស៊ុត')).toEqual(['ទឹកដោះគោ', 'ស៊ុត']);
    });

    it('keeps each item short and the batch small', () => {
      expect(splitItems('x'.repeat(200))[0]).toHaveLength(80);
      expect(splitItems(Array.from({ length: 50 }, (_, i) => `item ${i}`).join(','))).toHaveLength(20);
    });
  });

  describe('when a supply runs out', () => {
    it('is probably gone a number of days after it was bought', () => {
      expect(supplyDue(rice)).toBe('2026-10-31');
      expect(supplyDue({ lastBought: '2026-12-20', everyDays: 15 })).toBe('2027-01-04');
    });

    it('is fine, then soon, then due, then overdue', () => {
      expect(supplyState(rice, '2026-10-20')).toEqual({ state: 'ok', days: 11, due: '2026-10-31' });
      expect(supplyState(rice, '2026-10-28').state).toBe('soon');
      expect(supplyState(rice, '2026-10-28').days).toBe(SUPPLY_LEAD_DAYS);
      expect(supplyState(rice, '2026-10-27').state).toBe('ok');
      expect(supplyState(rice, '2026-10-31')).toMatchObject({ state: 'due', days: 0 });
      expect(supplyState(rice, '2026-11-05')).toMatchObject({ state: 'due', days: -5 });
    });

    it('puts the one that needs buying first', () => {
      const gas: Supply = { id: 'gas', name: 'Gas', everyDays: 60, lastBought: '2026-08-01', remind: true };
      const soap: Supply = { id: 'soap', name: 'Soap', everyDays: 20, lastBought: '2026-10-10', remind: false };
      expect(sortedSupplies([rice, soap, gas], '2026-10-24').map((s) => s.id)).toEqual(['gas', 'soap', 'rice']);
    });

    it('has one list item per round, so the daily job adds it once', () => {
      expect(supplyItemId('rice', '2026-10-31')).toBe('supply-rice-2026-10-31');
      expect(supplyItemId('rice', '2026-10-31')).not.toBe(supplyItemId('rice', '2026-11-30'));
    });
  });

  describe('the list', () => {
    it('shows what is left to buy in the order it was added, and what was bought lately newest first', () => {
      const items = [
        item({ id: 'b', title: 'Eggs', addedOn: '2026-10-22' }),
        item({ id: 'a', title: 'Milk', addedOn: '2026-10-20' }),
        item({ id: 'c', title: 'Soap', done: true, doneOn: '2026-10-21' }),
        item({ id: 'd', title: 'Salt', done: true, doneOn: '2026-10-23' }),
      ];
      expect(openItems(items).map((i) => i.title)).toEqual(['Milk', 'Eggs']);
      // Things added on the same day keep the order they were added in, whatever their ids are.
      const sameDay = [
        item({ id: 'z', title: 'First', addedAt: '2026-10-20T01:00:00.000Z' }),
        item({ id: 'a', title: 'Second', addedAt: '2026-10-20T01:00:00.001Z' }),
      ];
      expect(openItems(sameDay).map((i) => i.title)).toEqual(['First', 'Second']);
      expect(boughtItems(items).map((i) => i.title)).toEqual(['Salt', 'Soap']);
      expect(boughtItems(items, 1)).toHaveLength(1);
    });
  });

  describe('what is saved', () => {
    it('needs a title, a real date and a sensible time between purchases', () => {
      expect(shoppingItemSchema.safeParse(item()).success).toBe(true);
      expect(shoppingItemSchema.safeParse(item({ title: '  ' })).success).toBe(false);
      expect(shoppingItemSchema.safeParse(item({ addedOn: '2026-02-30' })).success).toBe(false);
      expect(supplySchema.safeParse(rice).success).toBe(true);
      expect(supplySchema.safeParse({ ...rice, everyDays: 0 }).success).toBe(false);
      expect(supplySchema.safeParse({ ...rice, everyDays: 2.5 }).success).toBe(false);
      expect(supplySchema.safeParse({ ...rice, everyDays: 1000 }).success).toBe(false);
      expect(supplySchema.safeParse({ ...rice, name: '' }).success).toBe(false);
    });
  });
});
