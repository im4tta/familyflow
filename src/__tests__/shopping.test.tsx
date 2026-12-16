import type { ShoppingItem, Supply } from '@shared/shopping';
import { translate } from '@shared/translate';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ doc: {} as { shoppingItem?: unknown[]; supply?: unknown[] }, pending: false }));
vi.mock('../hooks/useRecords', () => ({
  useRecords: () => ({ data: state.doc, isPending: state.pending, isError: false, refetch: () => {} }),
  useRecordActions: () => ({ save: () => {}, remove: () => {} }),
}));
vi.mock('../hooks/useShopping', () => ({ useBought: () => ({ mutate: () => {} }) }));
vi.mock('@shared/dates', async (original) => ({ ...(await original<typeof import('@shared/dates')>()), todayISO: () => '2026-10-24' }));

import { ShoppingView } from '../components/views/Shopping';

const item = (patch: Partial<ShoppingItem>): ShoppingItem => ({ id: 'i', title: 'Milk', done: false, addedOn: '2026-10-20', addedBy: 'Dad', ...patch });
const supply = (patch: Partial<Supply>): Supply => ({ id: 's', name: 'Rice', everyDays: 30, lastBought: '2026-10-01', remind: true, ...patch });
const render = (lang = 'en') => renderToStaticMarkup(<ShoppingView t={(k) => translate(lang, k)} userName="Dad" />);

describe('the shopping screen', () => {
  beforeEach(() => {
    state.pending = false;
    state.doc = {};
  });

  it('says there is nothing to buy, and how to start', () => {
    const html = render();
    expect(html).toContain('Nothing to buy');
    expect(html).toContain('/buy milk, eggs');
    expect(html).toContain('Rice, soap, gas');
  });

  it('lists what is left to buy with a way to tick or remove each, and what was bought lately', () => {
    state.doc = {
      shoppingItem: [item({ id: 'a', title: 'Milk' }), item({ id: 'b', title: 'Eggs' }), item({ id: 'c', title: 'Soap', done: true, doneOn: '2026-10-23' })],
    };
    const html = render();
    expect(html).toContain('To buy (2)');
    expect(html).toContain('Mark as bought: Milk');
    expect(html).toContain('Remove from the list: Eggs');
    expect(html).toContain('Bought recently');
    expect(html).toContain('Put back');
    expect(html).not.toContain('Mark as bought: Soap');
  });

  it('shows each supply with how long it lasts and when it runs out, the one to buy first on top', () => {
    state.doc = {
      supply: [
        supply({ id: 'rice', name: 'Rice', lastBought: '2026-10-01' }), // runs out 10-31, in 7 days
        supply({ id: 'gas', name: 'Gas', everyDays: 60, lastBought: '2026-08-01' }), // overdue
        supply({ id: 'soap', name: 'Soap', everyDays: 20, lastBought: '2026-10-04' }), // runs out today
      ],
    };
    const html = render();
    expect(html).toContain('Every 30 days · runs out in 7 days');
    expect(html).toContain('Every 60 days · 24 days past');
    expect(html).toContain('Every 20 days · runs out today');
    expect(html.indexOf('Gas')).toBeLessThan(html.indexOf('Soap'));
    expect(html.indexOf('Soap')).toBeLessThan(html.indexOf('Rice'));
  });

  it('is in Khmer', () => {
    state.doc = { shoppingItem: [item({ title: 'ទឹកដោះគោ' })], supply: [supply({})] };
    const html = render('km');
    expect(html).toContain('ត្រូវទិញ (1)');
    expect(html).toContain('រៀងរាល់ 30 ថ្ងៃ');
    expect(html).toContain('ទឹកដោះគោ');
  });
});
