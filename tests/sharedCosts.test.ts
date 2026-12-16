import { describe, expect, it } from 'vitest';
import { allSettled, balances, type CostInput, moneyText, nameKey, owedShares, settleUp, splitProblem, toMinor } from '../shared/sharedCosts';

const cost = (patch: Partial<CostInput> = {}): CostInput => ({
  amount: 90,
  currency: 'USD',
  paidBy: 'Dad',
  split: 'equal',
  parts: [{ name: 'Dad' }, { name: 'Mom' }, { name: 'Uncle' }],
  ...patch,
});

describe('shared costs', () => {
  describe('money', () => {
    it('counts whole cents and whole riel', () => {
      expect(toMinor(12.5, 'USD')).toBe(1250);
      expect(toMinor(0.1 + 0.2, 'USD')).toBe(30);
      expect(toMinor(12_500, 'KHR')).toBe(12_500);
      expect(moneyText(1250, 'USD')).toBe('$12.50');
      expect(moneyText(-1250, 'USD')).toBe('-$12.50');
      expect(moneyText(12_500, 'KHR')).toBe('12,500៛');
    });

    it('treats "Sok", " sok " and "SOK" as one person', () => {
      expect(nameKey('  Sok  ')).toBe(nameKey('SOK'));
      expect(nameKey('Sok  Dara')).toBe(nameKey('sok dara'));
    });
  });

  describe('who owes what of one cost', () => {
    it('splits equally', () => {
      expect(owedShares(cost()).map((s) => s.owed)).toEqual([3000, 3000, 3000]);
    });

    it('puts the leftover cents on the first people, never more than one cent each, and always adds up', () => {
      const shares = owedShares(cost({ amount: 100 })).map((s) => s.owed);
      expect(shares).toEqual([3334, 3333, 3333]);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(10_000);
      const riel = owedShares(cost({ amount: 10_000, currency: 'KHR' })).map((s) => s.owed);
      expect(riel).toEqual([3334, 3333, 3333]);
    });

    it('uses the amounts typed when split by amounts', () => {
      const c = cost({
        split: 'amounts',
        parts: [
          { name: 'Dad', amount: 50 },
          { name: 'Mom', amount: 25.5 },
          { name: 'Uncle', amount: 14.5 },
        ],
      });
      expect(owedShares(c).map((s) => s.owed)).toEqual([5000, 2550, 1450]);
      expect(splitProblem(c)).toBeNull();
    });

    it('says why a cost cannot be shared', () => {
      expect(splitProblem(cost())).toBeNull();
      expect(splitProblem(cost({ parts: [] }))).toBe('nobody');
      expect(splitProblem(cost({ parts: [{ name: 'Dad' }, { name: ' dad ' }] }))).toBe('duplicate');
      expect(splitProblem(cost({ amount: 10.005 }))).toBe('precision');
      expect(splitProblem(cost({ amount: 1000.5, currency: 'KHR' }))).toBe('precision');
      expect(
        splitProblem(
          cost({
            split: 'amounts',
            parts: [
              { name: 'Dad', amount: 50 },
              { name: 'Mom', amount: 30 },
            ],
          }),
        ),
      ).toBe('amounts');
      expect(splitProblem(cost({ split: 'amounts', parts: [{ name: 'Dad', amount: 90 }, { name: 'Mom' }] }))).toBe('precision');
    });
  });

  describe('balances', () => {
    it('credits the one who paid and debits those who share', () => {
      const books = balances([cost()], []);
      expect(books.USD).toEqual([
        { name: 'Dad', net: 6000 },
        { name: 'Mom', net: -3000 },
        { name: 'Uncle', net: -3000 },
      ]);
      expect(books.KHR).toBeUndefined();
    });

    it('lets someone who paid not share it (a gift or someone else’s bill)', () => {
      const books = balances([cost({ parts: [{ name: 'Mom' }, { name: 'Uncle' }] })], []);
      expect(books.USD).toEqual([
        { name: 'Dad', net: 9000 },
        { name: 'Mom', net: -4500 },
        { name: 'Uncle', net: -4500 },
      ]);
    });

    it('keeps USD and riel apart', () => {
      const books = balances([cost(), cost({ amount: 40_000, currency: 'KHR', paidBy: 'Mom', parts: [{ name: 'Dad' }, { name: 'Mom' }] })], []);
      expect(books.USD?.find((b) => b.name === 'Dad')?.net).toBe(6000);
      expect(books.KHR).toEqual([
        { name: 'Mom', net: 20_000 },
        { name: 'Dad', net: -20_000 },
      ]);
    });

    it('merges spellings of a name (the first one seen is shown) and reduces the debt when someone pays back', () => {
      const books = balances([cost({ paidBy: 'dad ' })], [{ from: 'MOM', to: 'Dad', amount: 30, currency: 'USD' }]);
      expect(books.USD).toEqual([
        { name: 'dad', net: 3000 },
        { name: 'Mom', net: 0 },
        { name: 'Uncle', net: -3000 },
      ]);
      expect(allSettled(books)).toBe(false);
    });

    it('is settled once everyone has paid back', () => {
      const books = balances(
        [cost()],
        [
          { from: 'Mom', to: 'Dad', amount: 30, currency: 'USD' },
          { from: 'Uncle', to: 'Dad', amount: 30, currency: 'USD' },
        ],
      );
      expect(allSettled(books)).toBe(true);
      expect(settleUp(books.USD ?? [], 'USD')).toEqual([]);
    });
  });

  describe('settling up', () => {
    it('suggests who pays whom, with the fewest payments', () => {
      // Dad is owed 60, Mom owes 20, Uncle owes 40.
      const books = balances(
        [
          cost({
            amount: 90,
            parts: [
              { name: 'Dad', amount: 30 },
              { name: 'Mom', amount: 20 },
              { name: 'Uncle', amount: 40 },
            ],
            split: 'amounts',
          }),
        ],
        [],
      );
      expect(settleUp(books.USD ?? [], 'USD')).toEqual([
        { from: 'Uncle', to: 'Dad', amount: 40, currency: 'USD' },
        { from: 'Mom', to: 'Dad', amount: 20, currency: 'USD' },
      ]);
    });

    it('settles a chain of debts in fewer payments than there are debts', () => {
      // A paid for B, B paid for C, C paid for A: everyone is square.
      const books = balances(
        [
          cost({ amount: 10, paidBy: 'A', parts: [{ name: 'B' }] }),
          cost({ amount: 10, paidBy: 'B', parts: [{ name: 'C' }] }),
          cost({ amount: 10, paidBy: 'C', parts: [{ name: 'A' }] }),
        ],
        [],
      );
      expect(allSettled(books)).toBe(true);
      expect(settleUp(books.USD ?? [], 'USD')).toEqual([]);
    });

    it('always ends with everyone square, for any mix of costs (the transfers cancel every balance exactly)', () => {
      let seed = 7;
      const next = (n: number) => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed % n;
      };
      const people = ['Dad', 'Mom', 'Uncle', 'Aunt', 'Grandma'];
      for (let round = 0; round < 60; round++) {
        const currency = next(2) ? 'USD' : 'KHR';
        const costs: CostInput[] = Array.from({ length: 1 + next(6) }, () => ({
          amount: currency === 'USD' ? (1 + next(50_000)) / 100 : 100 + next(500_000),
          currency,
          paidBy: people[next(5)],
          split: 'equal',
          parts: people.filter((_, i) => i === 0 || next(2) === 1).map((name) => ({ name })),
        }));
        const books = balances(costs, [])[currency] ?? [];
        expect(books.reduce((s, b) => s + b.net, 0)).toBe(0);
        const paid = balances(
          costs,
          settleUp(books, currency).map((t) => ({ from: t.from, to: t.to, amount: t.amount, currency })),
        );
        expect(allSettled(paid)).toBe(true);
        expect(settleUp(books, currency).length).toBeLessThan(Math.max(books.length, 1));
      }
    });
  });
});
