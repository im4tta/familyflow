import { describe, expect, it } from 'vitest';
import type { MonthlyReport } from '../api/_lib/monthlyReport';
import { renderReportPdf } from '../api/_lib/reportPdf';
import { previousMonth, reportMoney } from '../shared/monthlyReport';
import type { Expense } from '../shared/types';

const spend = (id: string, date: string, amount: number, category: Expense['category'] = 'Food', patch: Partial<Expense> = {}): Expense => ({
  id,
  title: `Payment ${id}`,
  amount,
  category,
  date,
  isSubscription: false,
  ...patch,
});

describe('the month in numbers', () => {
  const expenses = [
    spend('a', '2026-10-02', 100, 'Food'),
    spend('b', '2026-10-02', 50, 'Food'),
    spend('c', '2026-10-15', 300, 'Bills'),
    spend('d', '2026-10-31', 25, 'Fuel', { currency: 'KHR', riel: 100_000 }),
    spend('e', '2026-09-10', 400, 'Food'),
    spend('f', '2026-10-20', 99, 'Subscription', { isSubscription: true }), // a template, not a payment
    spend('g', '2026-12-01', 77, 'Food'), // not yet
  ];

  it('adds up what was spent in a finished month, and compares it with the month before', () => {
    const m = reportMoney(expenses, '2026-10', '2026-11-01', 600, 1000);
    expect(m.total).toBe(475);
    expect(m.count).toBe(4);
    expect(m.previousTotal).toBe(400);
    expect(m.changePct).toBe(19);
    expect(m.budget).toBe(600);
    expect(m.income).toBe(1000);
  });

  it('leaves out subscription templates and anything dated after today', () => {
    expect(reportMoney(expenses, '2026-12', '2026-11-01').total).toBe(0);
    expect(reportMoney(expenses, '2026-10', '2026-11-01').total).toBe(475);
  });

  it("ranks the categories, with each one's share of the month", () => {
    const { byCategory } = reportMoney(expenses, '2026-10', '2026-11-01');
    expect(byCategory.map((c) => [c.category, c.total, c.share])).toEqual([
      ['Bills', 300, 63],
      ['Food', 150, 32],
      ['Fuel', 25, 5],
    ]);
  });

  it('lists the five biggest payments and the spending of each day', () => {
    const m = reportMoney(expenses, '2026-10', '2026-11-01');
    expect(m.biggest.map((p) => [p.date, p.amount])).toEqual([
      ['2026-10-15', 300],
      ['2026-10-02', 100],
      ['2026-10-02', 50],
      ['2026-10-31', 25],
    ]);
    expect(m.daily).toHaveLength(31);
    expect([m.daily[1], m.daily[14], m.daily[30], m.daily[0]]).toEqual([150, 300, 25, 0]);
    expect(m.daily.reduce((a, b) => a + b, 0)).toBe(m.total);
  });

  it('counts the payments made in riel', () => {
    expect(reportMoney(expenses, '2026-10', '2026-11-01').riel).toEqual({ count: 1, total: 100_000 });
  });

  it('compares a month still going with the same days of the one before, and says nothing when there was nothing before', () => {
    const m = reportMoney(expenses, '2026-10', '2026-10-15');
    expect(m.total).toBe(450); // up to the 15th
    expect(m.previousTotal).toBe(400); // September's first 15 days
    expect(m.changePct).toBe(13);
    expect(reportMoney([spend('x', '2026-10-05', 10)], '2026-10', '2026-11-01').changePct).toBeNull();
  });

  it('leaves the budget and income out when they are not set', () => {
    const m = reportMoney(expenses, '2026-10', '2026-11-01', 0, 0);
    expect([m.budget, m.income]).toEqual([null, null]);
  });

  it('knows the month before, across a year', () => {
    expect(previousMonth('2026-10')).toBe('2026-09');
    expect(previousMonth('2026-01')).toBe('2025-12');
  });
});

describe('the report as a PDF', () => {
  const base: MonthlyReport = {
    month: '2026-10',
    generatedOn: '2026-11-01',
    partial: false,
    money: reportMoney([spend('a', '2026-10-02', 100), spend('b', '2026-10-15', 300, 'Bills')], '2026-10', '2026-11-01', 500, 1000),
    subscriptions: { monthlyCost: 19.98, count: 2, coming: [{ title: 'Netflix', date: '2026-11-02', amount: 9.99 }] },
    health: {
      vaccines: [{ child: 'Vichea', code: 'v_dtp1', dueDate: '2026-10-20', overdue: true }],
      appointments: [{ date: '2026-11-05', time: '09:30', title: 'Paediatrician' }],
    },
    coming: {
      events: [{ date: '2026-11-03', title: 'ទៅលេងជីដូន', place: 'ខេត្តកំពត' }],
      dates: [{ date: '2026-11-12', title: 'Vichea', kind: 'birthday', years: 4 }],
      trips: [{ date: '2026-11-25', title: 'Italy', location: 'Rome' }],
      loans: [{ loan: 'House loan', date: '2026-11-10', amount: 540, currency: 'USD', late: true }],
    },
  };
  const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;

  it('is a real PDF in English and in Khmer, with the Kantumruy faces embedded', async () => {
    for (const lang of ['en', 'km'] as const) {
      const pdf = await renderReportPdf(base, lang);
      const text = pdf.toString('latin1');
      expect(text.startsWith('%PDF-'), lang).toBe(true);
      expect(text.trimEnd().endsWith('%%EOF'), lang).toBe(true);
      expect(text, lang).toContain('Kantumruy');
      expect(text, lang).toContain('FamilyFlow');
      expect(pdf.length, lang).toBeGreaterThan(5_000);
      expect(pdf.length, lang).toBeLessThan(400_000);
    }
  });

  it('is made for a month with nothing spent, and for one with a long list, over more than one page', async () => {
    const empty = await renderReportPdf({ ...base, money: reportMoney([], '2026-10', '2026-11-01') }, 'en');
    expect(empty.toString('latin1').startsWith('%PDF-')).toBe(true);
    const lots = Array.from({ length: 40 }, (_, i) => ({
      date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
      title: `Visit number ${i}`,
      time: '10:00',
    }));
    const long = await renderReportPdf({ ...base, coming: { ...base.coming, events: lots } }, 'en');
    expect(pages(long)).toBeGreaterThan(pages(empty));
    expect(pages(empty)).toBeGreaterThanOrEqual(1);
  });

  it('copes with very long names and with Khmer and Latin mixed in one line', async () => {
    const title = `${'ឈ្មោះវែងណាស់ '.repeat(12)}and a very long English name ${'x'.repeat(200)}`;
    const pdf = await renderReportPdf(
      {
        ...base,
        coming: { ...base.coming, events: [{ date: '2026-11-03', title, place: title }] },
        money: { ...base.money, biggest: [{ date: '2026-10-02', title, category: 'Food', amount: 1 }] },
      },
      'km',
    );
    expect(pdf.toString('latin1').startsWith('%PDF-')).toBe(true);
  });
});
