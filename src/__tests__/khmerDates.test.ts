import { describe, expect, it } from 'vitest';
import { formatKhmerDate, installKhmerDates, khmerDateParts } from '../khmerDates';

// Node has full Khmer locale data, so what it prints is what the shim must print in a browser that has none.
const Native = Intl.DateTimeFormat;
const nodeHasKhmer = Native.supportedLocalesOf(['km']).length > 0;

const OPTIONS: Intl.DateTimeFormatOptions[] = [
  { day: 'numeric', month: 'short', year: 'numeric' },
  { day: 'numeric', month: 'short' },
  { month: 'long', year: 'numeric' },
  { month: 'short' },
  { month: 'long' },
  { month: 'narrow' },
  { weekday: 'narrow' },
  { weekday: 'short' },
  { weekday: 'long' },
  { weekday: 'short', day: 'numeric', month: 'short' },
  { weekday: 'long', day: 'numeric', month: 'long' },
  { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' },
  { year: 'numeric', month: 'long', day: 'numeric' },
  { hour: 'numeric', minute: '2-digit' },
  { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' },
  { dateStyle: 'medium' },
  { dateStyle: 'long' },
  {},
];

// Every month and weekday, morning and afternoon.
const DATES = Array.from({ length: 12 }, (_, m) => new Date(2026, m, 3 + m * 2, m % 2 ? 9 : 15, 5));

describe.runIf(nodeHasKhmer)('Khmer dates where the browser has no Khmer data', () => {
  it('prints what Khmer ICU prints for every format the app uses', () => {
    for (const options of OPTIONS)
      for (const d of DATES) expect(formatKhmerDate(d, options), JSON.stringify(options)).toBe(new Native('km', options).format(d));
  });

  it('fills in the same defaults as toLocaleDateString, toLocaleTimeString and toLocaleString', () => {
    const d = new Date(2026, 11, 27, 15, 5, 9);
    expect(formatKhmerDate(d, {}, 'date')).toBe(d.toLocaleDateString('km'));
    expect(formatKhmerDate(d, {}, 'time')).toBe(d.toLocaleTimeString('km'));
    expect(formatKhmerDate(d, {}, 'all')).toBe(d.toLocaleString('km'));
    expect(formatKhmerDate(d, { hour: 'numeric', minute: '2-digit' }, 'time')).toBe(d.toLocaleTimeString('km', { hour: 'numeric', minute: '2-digit' }));
  });

  it('keeps the time zone it is given', () => {
    const late = new Date('2026-12-31T20:00:00Z'); // already 1 January in Phnom Penh
    const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Phnom_Penh' };
    expect(formatKhmerDate(late, opts)).toBe(new Native('km', opts).format(late));
  });

  it('gives the parts with their types', () => {
    expect(khmerDateParts(new Date(2026, 11, 27), { day: 'numeric', month: 'short', year: 'numeric' })).toEqual([
      { type: 'day', value: '27' },
      { type: 'literal', value: ' ' },
      { type: 'month', value: 'ធ្នូ' },
      { type: 'literal', value: ' ' },
      { type: 'year', value: '2026' },
    ]);
  });
});

describe('installing it', () => {
  it('answers Khmer requests and leaves every other locale alone', () => {
    const d = new Date(2026, 11, 27, 15, 5);
    const english = d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
    installKhmerDates(true);
    expect(d.toLocaleDateString('km', { day: 'numeric', month: 'short' })).toBe('27 ធ្នូ');
    expect(d.toLocaleDateString('km-KH', { weekday: 'long' })).toBe('អាទិត្យ');
    expect(d.toLocaleTimeString('km', { hour: 'numeric', minute: '2-digit' })).toBe('3:05 PM');
    expect(new Intl.DateTimeFormat('km-KH', { month: 'long', year: 'numeric' }).format(d)).toBe('ធ្នូ 2026');
    expect(new Intl.DateTimeFormat('km', { month: 'short' }).formatToParts(d)).toEqual([{ type: 'month', value: 'ធ្នូ' }]);
    expect(d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })).toBe(english);
    expect(new Intl.DateTimeFormat('en-US', { month: 'short' }).format(d)).toBe('Dec');
    expect(new Date(Number.NaN).toLocaleDateString('km')).toBe('Invalid Date');
  });
});
