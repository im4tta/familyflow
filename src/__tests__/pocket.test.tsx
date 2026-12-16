import type { PocketChild } from '@shared/pocket';
import { translate } from '@shared/translate';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ children: [] as unknown[], pending: false }));
vi.mock('../hooks/usePocket', () => ({
  usePocket: () => ({ data: { children: state.children }, isPending: state.pending, isError: false, refetch: () => {} }),
  usePocketActions: () => new Proxy({}, { get: () => ({ mutate: () => {} }) }),
}));

import { ChildPocketView } from '../components/views/ChildPocket';
import { PocketMoneyView } from '../components/views/PocketMoney';

const vichea: PocketChild = {
  username: 'vichea',
  name: 'Vichea',
  plan: { id: 'pocket-plan-vichea', owner: 'vichea', amount: 2, currency: 'USD', weekday: 6, startDate: '2026-10-01', active: true },
  balances: { USD: 350 },
  requests: [
    { id: 'r1', owner: 'vichea', title: 'Ice cream', amount: 1.5, currency: 'USD', date: '2026-10-24', status: 'pending' },
    { id: 'r0', owner: 'vichea', title: 'Toy', amount: 4, currency: 'USD', date: '2026-10-10', status: 'declined', reply: 'Not this week' },
  ],
  entries: [
    { id: 'e2', owner: 'vichea', date: '2026-10-24', kind: 'bonus', amount: 1.5, currency: 'USD', note: 'Good report' },
    { id: 'e1', owner: 'vichea', date: '2026-10-17', kind: 'allowance', amount: 2, currency: 'USD' },
  ],
};
const mia: PocketChild = { username: 'mia', name: 'Mia', plan: null, balances: {}, requests: [], entries: [] };

const t = (lang: string) => (key: string) => translate(lang, key);
const child = (lang = 'en') => renderToStaticMarkup(<ChildPocketView t={t(lang)} lang={lang as 'en' | 'km'} />);
const parent = (lang = 'en') => renderToStaticMarkup(<PocketMoneyView t={t(lang)} lang={lang as 'en' | 'km'} />);

describe('pocket money screens', () => {
  beforeEach(() => {
    state.pending = false;
    state.children = [vichea];
  });

  describe('a child’s own pocket', () => {
    it('shows what is in it, the allowance, a way to ask, what they asked for and what came in', () => {
      const html = child();
      expect(html).toContain('Pocket money');
      expect(html).toContain('$3.50');
      expect(html).toContain('$2.00 every Saturday');
      expect(html).toContain('Ask to spend');
      expect(html).toContain('Ice cream');
      expect(html).toContain('Waiting');
      expect(html).toContain('Not this time');
      expect(html).toContain('“Not this week”');
      expect(html).toContain('+$1.50');
      expect(html).toContain('Good report');
      expect(html).toContain('Only you and your parents can see this.');
    });

    it('does not offer a child any way to answer a request or change the allowance', () => {
      const html = child();
      for (const word of ['Approve', 'Decline', 'Take away', 'Add money', 'Allowance</button>']) expect(html).not.toContain(word);
    });

    it('is in Khmer for a Khmer child', () => {
      const html = child('km');
      expect(html).toContain('ប្រាក់ហោប៉ៅ');
      expect(html).toContain('$2.00 រៀងរាល់ថ្ងៃ សៅរ៍');
      expect(html).toContain('សុំចំណាយ');
    });

    it('says when there is no allowance yet', () => {
      state.children = [{ ...vichea, plan: null, requests: [], entries: [] }];
      expect(child()).toContain('No weekly allowance');
    });
  });

  describe('the parents’ screen', () => {
    it('lists each child with their balance and allowance, and the request waiting with Approve and Decline', () => {
      state.children = [vichea, mia];
      const html = parent();
      expect(html).toContain('Vichea');
      expect(html).toContain('Mia');
      expect(html).toContain('$3.50');
      expect(html).toContain('$2.00 every Saturday');
      expect(html).toContain('No weekly allowance');
      expect(html).toContain('Waiting for you');
      expect(html).toContain('Approve');
      expect(html).toContain('Decline');
      expect(html).toContain('Add money');
      expect(html).toContain('Take away');
      // Only the one waiting request has answer buttons, not the one already declined.
      expect(html.match(/Approve/g)).toHaveLength(1);
    });

    it('shows a paused allowance as paused', () => {
      state.children = [{ ...vichea, plan: { ...vichea.plan!, active: false } }];
      expect(parent()).toContain('(paused)');
    });

    it('says how to add a child when there is none', () => {
      state.children = [];
      const html = parent();
      expect(html).toContain('No child accounts yet');
      expect(html).toContain('Settings → People');
    });

    it('is in Khmer', () => {
      state.children = [vichea];
      expect(parent('km')).toContain('ប្រាក់ហោប៉ៅ');
    });
  });
});
