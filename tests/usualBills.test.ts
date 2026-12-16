import { describe, expect, it } from 'vitest';
import { billKey, type Payment, usualBills, usualReminder, usualState } from '../shared/usualBills';

const pay = (date: string, o: Partial<Payment> = {}): Payment => ({
  title: 'Electricity',
  amount: 38,
  category: 'Electricity',
  date,
  isSubscription: false,
  ...o,
});
const TODAY = '2026-10-20';

describe('which bill a payment belongs to', () => {
  it('ignores months, years, numbers and filler words, so each month’s title lands on the same bill', () => {
    const key = billKey(pay('2026-08-12'));
    for (const title of [
      'Electricity bill',
      'electricity bill Oct 2026',
      'Electricity - September',
      'EDC electricity'.replace('EDC ', ''),
      'Electricity payment #4821',
    ])
      expect(billKey(pay('2026-08-12', { title })), title).toBe(key);
    expect(billKey(pay('2026-08-12', { title: 'Internet', category: 'Bills' }))).not.toBe(key);
  });
});

describe('the bills the family pays regularly', () => {
  it('needs three months of payments before it calls a bill regular, and finds the usual day and amount', () => {
    expect(usualBills([pay('2026-09-12'), pay('2026-10-12')], TODAY)).toEqual([]);
    const [bill] = usualBills([pay('2026-08-11', { amount: 36 }), pay('2026-09-12', { amount: 40 }), pay('2026-10-13', { amount: 38 })], TODAY);
    expect(bill).toMatchObject({ title: 'Electricity', category: 'Electricity', day: 12, amount: 38, currency: 'USD', months: 3, lastPaid: '2026-10-13' });
  });

  it('counts one payment a month, so a correction in the same month is not a second bill', () => {
    const list = usualBills([pay('2026-08-12'), pay('2026-09-12'), pay('2026-09-14', { amount: 41 }), pay('2026-10-12')], TODAY);
    expect(list).toHaveLength(1);
    expect(list[0].months).toBe(3);
  });

  it('leaves out a bill whose day jumps around, and the ones that are not bills', () => {
    const jumpy = [pay('2026-06-02'), pay('2026-07-27'), pay('2026-08-09'), pay('2026-09-22'), pay('2026-10-15')];
    expect(usualBills(jumpy, TODAY)).toEqual([]);
    const lunches = ['2026-08-12', '2026-09-12', '2026-10-12'].map((d) => pay(d, { title: 'Lunch', category: 'Food' }));
    expect(usualBills(lunches, TODAY)).toEqual([]);
    const subs = ['2026-08-12', '2026-09-12', '2026-10-12'].map((d) => pay(d, { isSubscription: true }));
    expect(usualBills(subs, TODAY)).toEqual([]);
    // A water bill that carries its own due date has its own reminders.
    const water = ['2026-08-12', '2026-09-12', '2026-10-12'].map((d) => pay(d, { title: 'Water', category: 'Water', bill: { dueDate: '2026-10-20' } }));
    expect(usualBills(water, TODAY)).toEqual([]);
  });

  it('forgets a bill that stopped long ago, and ignores a payment dated in the future', () => {
    const old = ['2025-01-12', '2025-02-12', '2025-03-12'].map((d) => pay(d));
    expect(usualBills(old, TODAY)).toEqual([]);
    expect(usualBills([pay('2026-08-12'), pay('2026-09-12'), pay('2026-12-12')], TODAY)).toEqual([]);
  });

  it('keeps separate bills separate, soonest day first', () => {
    const internet = ['2026-08-03', '2026-09-03', '2026-10-03'].map((d) => pay(d, { title: 'Internet', category: 'Bills', amount: 15 }));
    const electric = ['2026-08-12', '2026-09-12', '2026-10-12'].map((d) => pay(d));
    expect(usualBills([...electric, ...internet], TODAY).map((b) => [b.title, b.day])).toEqual([
      ['Internet', 3],
      ['Electricity', 12],
    ]);
  });

  it('shows riel when most payments were made in riel', () => {
    const khr = ['2026-08-12', '2026-09-12', '2026-10-12'].map((d, i) => pay(d, { currency: 'KHR', amount: 38 + i, riel: 152_000 + i * 4000 }));
    const [bill] = usualBills(khr, TODAY);
    expect(bill).toMatchObject({ currency: 'KHR', riel: 156_000 });
  });
});

describe('where a regular bill stands this month', () => {
  const history = ['2026-07-12', '2026-08-12', '2026-09-12'].map((d) => pay(d));
  const [bill] = usualBills(history, '2026-09-30');
  const at = (today: string, extra: Payment[] = []) => usualState(bill, [...history, ...extra], today);

  it('is later until two days before its day, soon from then, due for three days after it, and late after that', () => {
    expect(at('2026-10-09')).toEqual({ state: 'later', days: 3 });
    expect(at('2026-10-10')).toEqual({ state: 'soon', days: 2 });
    expect(at('2026-10-12')).toEqual({ state: 'soon', days: 0 });
    expect(at('2026-10-13')).toEqual({ state: 'due', days: -1 });
    expect(at('2026-10-15')).toEqual({ state: 'due', days: -3 });
    expect(at('2026-10-16')).toEqual({ state: 'late', days: -4 });
  });

  it('is paid once this month has a payment for it, whenever in the month', () => {
    expect(at('2026-10-20', [pay('2026-10-05')]).state).toBe('paid');
    expect(at('2026-10-02', [pay('2026-10-01')]).state).toBe('paid');
    // A payment last month does not count, and neither does a different bill.
    expect(at('2026-10-20').state).toBe('late');
    expect(at('2026-10-20', [pay('2026-10-05', { title: 'Internet', category: 'Bills' })]).state).toBe('late');
  });

  it('uses the last day of a short month for a bill that is usually paid on the 31st', () => {
    const late = ['2026-07-31', '2026-08-31', '2026-10-31'].map((d) => pay(d));
    const [end] = usualBills(late, '2026-10-31');
    expect(usualState(end, late.slice(0, 2), '2026-11-27').state).toBe('later');
    expect(usualState(end, late.slice(0, 2), '2026-11-30')).toEqual({ state: 'soon', days: 0 });
  });

  it('asks for one reminder when the day is near or has just passed, and one more when it is late', () => {
    expect(usualReminder('later')).toBeNull();
    expect(usualReminder('paid')).toBeNull();
    expect(usualReminder('soon')).toBe('soon');
    expect(usualReminder('due')).toBe('soon');
    expect(usualReminder('late')).toBe('late');
  });
});
