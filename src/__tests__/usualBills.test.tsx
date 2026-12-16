import { translate } from '@shared/translate';
import type { Payment } from '@shared/usualBills';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UsualBillsCard } from '../components/UsualBills';

const bill = (date: string, amount: number): Payment => ({ title: 'Electricity bill', amount, category: 'Electricity', date, isSubscription: false });
const history = [bill('2026-07-12', 36), bill('2026-08-11', 40), bill('2026-09-13', 38)];
const render = (payments: Payment[], today: string, lang = 'en') =>
  renderToStaticMarkup(<UsualBillsCard payments={payments} today={today} t={(k: string) => translate(lang, k)} />);

describe('bills you usually pay (Finance → Utilities)', () => {
  it('lists a regular bill with its usual day and amount, and how this month stands', () => {
    const html = render(history, '2026-10-05');
    expect(html).toContain('Bills you usually pay');
    expect(html).toContain('Electricity bill');
    expect(html).toContain('Usually paid around day 12 · about $38.00');
    expect(html).toContain('Later');
  });

  it('counts down to the day, says "Paid this month" once recorded, and "Not recorded" when it is well past', () => {
    expect(render(history, '2026-10-10')).toContain('in 2 days');
    expect(render([...history, bill('2026-10-09', 39)], '2026-10-10')).toContain('Paid this month');
    expect(render(history, '2026-10-20')).toContain('Not recorded');
  });

  it('is in Khmer for a Khmer account', () => {
    const html = render(history, '2026-10-05', 'km');
    expect(html).toContain('វិក្កយបត្រដែលអ្នកបង់ជាប្រចាំ');
    expect(html).toContain('ជាធម្មតាបង់ប្រហែលថ្ងៃទី 12');
  });

  it('shows nothing until a bill has been paid in three different months', () => {
    expect(render(history.slice(0, 2), '2026-10-05')).toBe('');
  });
});
