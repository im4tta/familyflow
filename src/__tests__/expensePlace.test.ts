import { categoryForPlace } from '@shared/places';
import type { Expense } from '@shared/types';
import { describe, expect, it } from 'vitest';
import { fromPlace } from '../components/ExpensePlace';

const place = (name: string, kind?: string) => ({ name, address: '', lat: 11.55, lng: 104.92, kind });
const past: Expense[] = [
  { id: '1', title: 'Iced latte', amount: 2.5, category: 'Food', date: '2026-11-20', isSubscription: false, location: 'Brown Coffee' },
  { id: '2', title: 'Groceries', amount: 30, category: 'Shopping', date: '2026-11-25', isSubscription: false, location: 'Lucky Supermarket' },
];

describe('where an expense was paid', () => {
  it('knows what kind of spending a kind of place is', () => {
    expect(categoryForPlace('fuel')).toBe('Gas');
    expect(categoryForPlace('cafe')).toBe('Food');
    expect(categoryForPlace('fast food')).toBe('Food');
    expect(categoryForPlace('pharmacy')).toBe('Medical');
    expect(categoryForPlace('supermarket')).toBe('Shopping');
    expect(categoryForPlace('hotel')).toBe('Travel');
    expect(categoryForPlace('city')).toBeNull();
    expect(categoryForPlace(undefined)).toBeNull();
  });

  it('fills the place, and the category and title paid there last time, while they are not chosen yet', () => {
    expect(fromPlace({ category: 'Other', date: '2026-11-30' }, place('Brown Coffee', 'cafe'), past, 'Other')).toMatchObject({
      location: 'Brown Coffee',
      category: 'Food',
      title: 'Iced latte',
    });
    // A new place: the category from its kind, the title left for the person.
    expect(fromPlace({ category: 'Other' }, place('Total Station', 'fuel'), past, 'Other')).toMatchObject({ location: 'Total Station', category: 'Gas' });
    expect(fromPlace({ category: 'Other' }, place('Total Station', 'fuel'), past, 'Other').title).toBeUndefined();
  });

  it('never changes what the person already chose or typed', () => {
    expect(fromPlace({ category: 'Toys', title: 'Lego' }, place('Brown Coffee', 'cafe'), past, 'Other')).toMatchObject({
      category: 'Toys',
      title: 'Lego',
      location: 'Brown Coffee',
    });
    expect(fromPlace({ category: 'Other', location: 'Home' }, place('Brown Coffee', 'cafe'), past, 'Other')).toEqual({ category: 'Other', location: 'Home' });
  });
});
