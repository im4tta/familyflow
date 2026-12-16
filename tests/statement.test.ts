import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readCsv, readXlsx } from '../shared/spreadsheet';
import {
  describe as describeLine,
  findDuplicates,
  findManualMatches,
  isFamilyTransfer,
  learnCategories,
  lineId,
  parseAmount,
  parseDate,
  parseStatement,
  statementLink,
  suggestCategory,
  toExpense,
} from '../shared/statement';
import type { Expense } from '../shared/types';

// The shape of ABA Bank's "Account activity" export (names and numbers made up).
const ABA_ROWS = [
  ['ACCOUNT ACTIVITY'],
  ['Date', 'Transaction Details', 'Money In', 'Ccy', 'Money Out', 'Ccy', 'Balance', 'Ccy'],
  [
    'Apr 01, 2026',
    'PURCHASE AT ONNIK TK by K.SOK ON Apr 01, 2026 08:06 AM  ORIGINAL AMOUNT 3.26 USD  REMARK: 1 ^ NONUNICODE-  REF# 100FT00000000001 PURCHASE# 1 APV 2',
    '0.00',
    '',
    '3.26',
    'USD',
    '1,084.05',
    'USD',
  ],
  [
    'Apr 01, 2026',
    'FUNDS TRANSFERRED TO SOK DARA 001234567 ORIGINAL AMOUNT 100.18 USD REF# 100FT00000000002 ON Apr 01, 2026 08:07 AM REMARK: x',
    '0.00',
    '',
    '100.18',
    'USD',
    '983.87',
    'USD',
  ],
  ['Apr 01, 2026', 'E-CASH QR ORIGINAL AMOUNT 50.07 USD REF# 100FT00000000003 ON Apr 01, 2026 06:39 PM', '0.00', '', '50.07', 'USD', '933.80', 'USD'],
  [
    'Apr 02, 2026',
    'FUNDS RECEIVED FROM EA CHANTHY (000 660 258) ORIGINAL AMOUNT 500.00 USD REF# 100FT00000000004 ON Apr 02, 2026 07:09 AM',
    '500.00',
    'USD',
    '0.00',
    '',
    '1,433.80',
    'USD',
  ],
  [
    'Apr 02, 2026',
    'PAYMENT TO Cell Card 1 (PIN-less) 85578919197 ORIGINAL AMOUNT 1.50 USD REF# 100FT00000000005 EXT# 2 ON Apr 02, 2026 05:54 PM',
    '0.00',
    '',
    '1.50',
    'USD',
    '1,432.30',
    'USD',
  ],
  [
    'Apr 06, 2026',
    'PAYMENT TO NSSF Self-Employed 1970518-1390566 ORIGINAL AMOUNT 15,600.00 KHR REF# 100FT00000000006 ON Apr 06, 2026 07:19 AM',
    '0.00',
    '',
    '3.91',
    'USD',
    '1,428.39',
    'USD',
  ],
  [
    'Apr 07, 2026',
    'PURCHASE AT KOI The Cambodia ON Apr 07, 2026 03:01 PM PURCHASE# 7 APV 7 ORIGINAL AMOUNT 5.70 USD REF# 100FT00000000007',
    '0.00',
    '',
    '5.70',
    'USD',
    '1,422.69',
    'USD',
  ],
  [
    'Apr 08, 2026',
    'PURCHASE AT SOK KOSAL ON Apr 08, 2026 02:52 PM BANK CIMB ORIGINAL AMOUNT 200.00 USD  REF# 100FT00000000008 BAKONG# f4',
    '0.00',
    '',
    '200.00',
    'USD',
    '1,222.69',
    'USD',
  ],
  [
    'Apr 09, 2026',
    'PURCHASE AT TOTAL SANTHORMUK ON Apr 09, 2026 04:08 PM ORIGINAL AMOUNT 3.87 USD REMARK: 1 REF# 100FT00000000009',
    '0.00',
    '',
    '3.87',
    'USD',
    '1,218.82',
    'USD',
  ],
  [],
  ['Total', '', '500.00', '', '368.49', '', '', ''],
];

describe('reading bank statements', () => {
  it('parses dates and amounts the way banks print them', () => {
    expect(parseDate('Apr 01, 2026')).toBe('2026-04-01');
    expect(parseDate('01 Apr 2026')).toBe('2026-04-01');
    expect(parseDate('2026-04-01')).toBe('2026-04-01');
    expect(parseDate('01/04/2026')).toBe('2026-04-01');
    expect(parseDate(46113)).toBe('2026-04-01');
    expect(parseDate('Total')).toBeNull();
    expect(parseAmount('1,084.05')).toBe(1084.05);
    expect(parseAmount('(3.26)')).toBe(-3.26);
    expect(parseAmount('')).toBe(0);
  });

  it('reads an ABA account activity export', () => {
    const s = parseStatement(ABA_ROWS);
    expect(s.bank).toBe('ABA Bank');
    expect(s.currency).toBe('USD');
    expect(s.lines).toHaveLength(9);
    expect(s.periodStart).toBe('2026-04-01');
    expect(s.periodEnd).toBe('2026-04-09');
    expect(s.openingBalance).toBe(1087.31);
    expect(s.closingBalance).toBe(1218.82);
    expect(s.moneyIn).toBe(500);
    expect(s.moneyOut).toBe(368.49);

    const [purchase, transfer, cash, received, phone, nssf] = s.lines;
    expect(purchase).toMatchObject({ kind: 'purchase', counterparty: 'Onnik Tk', ref: '100FT00000000001', time: '08:06', moneyOut: 3.26 });
    expect(transfer).toMatchObject({ kind: 'transfer-out', counterparty: 'Sok Dara' });
    expect(cash).toMatchObject({ kind: 'cash', time: '18:39' });
    expect(received).toMatchObject({ kind: 'transfer-in', counterparty: 'Ea Chanthy', moneyIn: 500 });
    expect(phone).toMatchObject({ kind: 'payment', counterparty: 'Cell Card 1' });
    expect(nssf).toMatchObject({ originalAmount: 15600, originalCurrency: 'KHR', moneyOut: 3.91 });
    // Exports without the "ON <date>" part still end the merchant name at the reference.
    expect(describeLine('PURCHASE AT KOI THE REF# 100FT903', 0)).toMatchObject({ counterparty: 'Koi The', ref: '100FT903' });
  });

  it('suggests categories, and prefers what the family chose before', () => {
    const lines = parseStatement(ABA_ROWS).lines;
    const by = (name: string) => lines.find((l) => l.counterparty === name)!;
    expect(suggestCategory(by('KOI The Cambodia'))).toBe('Food');
    expect(suggestCategory(by('Total Santhormuk'))).toBe('Fuel');
    expect(suggestCategory(by('Cell Card 1'))).toBe('Bills');
    expect(suggestCategory(by('Cash withdrawal'))).toBe('Cash');
    expect(suggestCategory(by('Sok Dara'))).toBe('Transfer');
    expect(suggestCategory(by('Onnik Tk'))).toBe('Other');
    const learned = learnCategories([
      { title: 'Onnik TK', category: 'Food' },
      { title: 'onnik tk', category: 'Food' },
      { title: 'Onnik Tk', category: 'Shopping' },
    ]);
    expect(suggestCategory(by('Onnik Tk'), learned)).toBe('Food');
  });

  it("recognises money moved between the family's own accounts", () => {
    const lines = parseStatement(ABA_ROWS).lines;
    const family = ['Kosal', 'Dad', 'Chanthy', 'Chanthy (Mom)'];
    expect(isFamilyTransfer(lines.find((l) => l.counterparty === 'Sok Kosal')!, family)).toBe(true);
    expect(isFamilyTransfer(lines.find((l) => l.counterparty === 'Ea Chanthy')!, family)).toBe(true);
    expect(isFamilyTransfer(lines.find((l) => l.counterparty === 'Sok Dara')!, family)).toBe(false);
    expect(isFamilyTransfer(lines.find((l) => l.kind === 'cash')!, family)).toBe(false);
  });

  it('turns a line into an expense with an id from the bank reference', () => {
    const line = parseStatement(ABA_ROWS).lines[0];
    expect(lineId(line)).toBe('stmt-100FT00000000001');
    expect(toExpense(line, 'Food', 'USD')).toMatchObject({
      id: 'stmt-100FT00000000001',
      title: 'Onnik Tk',
      amount: 3.26,
      category: 'Food',
      date: '2026-04-01',
      source: 'statement',
      ref: '100FT00000000001',
    });
    // No reference: a stable id from the line itself.
    const noRef = describeLine('POS PURCHASE CORNER SHOP', 0);
    expect(noRef.ref).toBeUndefined();
    const a = lineId({ date: '2026-01-01', details: 'POS PURCHASE CORNER SHOP', moneyOut: 2, moneyIn: 0 });
    expect(a).toBe(lineId({ date: '2026-01-01', details: 'POS PURCHASE CORNER SHOP', moneyOut: 2, moneyIn: 0 }));
    expect(a).not.toBe(lineId({ date: '2026-01-02', details: 'POS PURCHASE CORNER SHOP', moneyOut: 2, moneyIn: 0 }));
  });

  it('reads generic CSV statements with debit/credit or a signed amount', () => {
    const debitCredit = parseStatement(
      readCsv('Date,Description,Debit,Credit,Balance\n2026-05-01,"Lucky Supermarket, BKK1",12.50,,100.00\n2026-05-02,Salary,,900,1000\n'),
    );
    expect(debitCredit.lines.map((l) => [l.counterparty, l.moneyOut, l.moneyIn])).toEqual([
      ['Lucky Supermarket, BKK1', 12.5, 0],
      ['Salary', 0, 900],
    ]);
    expect(suggestCategory(debitCredit.lines[0])).toBe('Food');
    const signed = parseStatement(readCsv('Date;Description;Amount\n01/05/2026;Pharmacy Ucare;-8.00\n02/05/2026;Refund;3\n'));
    expect(signed.lines.map((l) => [l.date, l.moneyOut, l.moneyIn])).toEqual([
      ['2026-05-01', 8, 0],
      ['2026-05-02', 0, 3],
    ]);
    expect(() => parseStatement([['hello'], ['world']])).toThrow(/header/i);
  });

  it('reads xlsx files, including the namespaced XML ABA produces', () => {
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const strings: string[] = [];
    const sheetRows = ABA_ROWS.slice(0, 4)
      .map(
        (row, r) =>
          `<x:row r="${r + 1}">${row
            .map((v, c) => {
              strings.push(String(v));
              return `<x:c r="${String.fromCharCode(65 + c)}${r + 1}" t="s"><x:v>${strings.length - 1}</x:v></x:c>`;
            })
            .join('')}</x:row>`,
      )
      .join('');
    const zip = zipSync({
      'xl/worksheets/sheet1.xml': strToU8(
        `<?xml version="1.0"?><x:worksheet xmlns:x="main"><x:sheetData>${sheetRows}<x:row r="9"><x:c r="A9"><x:v>46113</x:v></x:c><x:c r="C9" t="inlineStr"><x:is><x:t>A &amp; B</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>`,
      ),
      'xl/sharedStrings.xml': strToU8(`<?xml version="1.0"?><x:sst xmlns:x="main">${strings.map((v) => `<x:si><x:t>${esc(v)}</x:t></x:si>`).join('')}</x:sst>`),
    });
    const rows = readXlsx(zip);
    expect(rows[1].slice(0, 3)).toEqual(['Date', 'Transaction Details', 'Money In']);
    expect(rows[2][4]).toBe('3.26');
    expect(rows[4]).toEqual([46113, '', 'A & B']);
    expect(parseStatement(rows.slice(0, 4)).lines).toHaveLength(2);
  });
});

describe('payments entered by hand and also on the statement', () => {
  const statementLine = (date: string, details: string, moneyOut: number) => ({
    date,
    details,
    moneyIn: 0,
    moneyOut,
    ...describeLine(details, 0),
  });
  const qrGas = statementLine(
    '2026-09-28',
    'PURCHASE AT Lun Savat ON Sep 28, 2026 12:30 PM BANK ACLEDA Bank Plc. ORIGINAL AMOUNT 200,000.00 KHR  REF# 100FT39148174922',
    49.45,
  );
  const coffeeMon = statementLine('2026-09-28', 'PURCHASE AT DAK DAM COFFEE ON Sep 28, 2026 12:28 PM ORIGINAL AMOUNT 5.00 USD REF# 100FT1', 5);
  const coffeeTue = statementLine('2026-09-29', 'PURCHASE AT DAK DAM COFFEE ON Sep 29, 2026 12:28 PM ORIGINAL AMOUNT 5.00 USD REF# 100FT2', 5);
  const manual = (id: string, over: Partial<Expense>): Expense => ({
    id,
    title: 'Entry',
    amount: 5,
    category: 'Food',
    date: '2026-09-28',
    isSubscription: false,
    ...over,
  });

  it('matches a riel payment by riel, whatever rate the bank used', () => {
    // 200,000៛ typed in the app is $50.00; the bank charged $49.45 for it.
    const gas = manual('g', { title: 'Gas', amount: 50, currency: 'KHR', category: 'Gas', date: '2026-09-27' });
    expect(findManualMatches([qrGas], 'USD', [gas]).get(lineId(qrGas))?.id).toBe('g');
    // The same refill typed in dollars is close enough too.
    expect(findManualMatches([qrGas], 'USD', [{ ...gas, currency: 'USD' }]).size).toBe(1);
    // A different amount, or more than two days away, is a different payment.
    expect(findManualMatches([qrGas], 'USD', [{ ...gas, amount: 40 }]).size).toBe(0);
    expect(findManualMatches([qrGas], 'USD', [{ ...gas, date: '2026-09-24' }]).size).toBe(0);
  });

  it('keeps the exact riel of a riel payment and the dollars the bank charged for it', () => {
    expect(toExpense(qrGas, 'Gas', 'USD')).toMatchObject({ amount: 49.45, currency: 'KHR', riel: 200_000 });
    // A riel account has no dollar figure: converted at the app's rate.
    expect(toExpense({ ...qrGas, moneyOut: 85_100 }, 'Gas', 'KHR')).toMatchObject({ amount: 21.28, currency: 'KHR', riel: 85_100 });
    // A dollar payment stays in dollars.
    expect(toExpense(coffeeMon, 'Food', 'USD')).toMatchObject({ amount: 5, currency: 'USD', riel: undefined });
    const typed = manual('g', { title: 'Gas', amount: 50, riel: 200_000, currency: 'KHR', category: 'Gas', date: '2026-09-28' });
    expect(statementLink({ ...qrGas, ref: '100FT39148174922' }, typed, 'USD')).toEqual({
      id: 'g',
      ref: '100FT39148174922',
      details: qrGas.details,
      amount: 49.45,
      riel: 200_000,
    });
  });

  it('pairs each entry with one line, nearest date first', () => {
    const tue = manual('tue', { date: '2026-09-29' });
    const matches = findManualMatches([coffeeMon, coffeeTue], 'USD', [tue]);
    expect([...matches]).toEqual([[lineId(coffeeTue), tue]]);
    const both = findManualMatches([coffeeMon, coffeeTue], 'USD', [tue, manual('mon', {})]);
    expect(both.get(lineId(coffeeMon))?.id).toBe('mon');
    expect(both.get(lineId(coffeeTue))?.id).toBe('tue');
    // Dollars must match to the cent.
    expect(findManualMatches([coffeeMon], 'USD', [manual('x', { amount: 5.2 })]).size).toBe(0);
  });

  it('never matches bank copies or subscriptions', () => {
    const bankCopy = manual('b', { source: 'statement', ref: '100FT9' });
    const forwarded = manual('f', { source: 'telegram', ref: '100FT8' });
    const subscription = manual('s', { isSubscription: true });
    expect(findManualMatches([coffeeMon], 'USD', [bankCopy, forwarded, subscription]).size).toBe(0);
  });

  it('finds payments already saved twice', () => {
    const bankGas = toExpense(qrGas, 'Other', 'USD');
    const bankCoffee = toExpense(coffeeMon, 'Food', 'USD');
    const handGas = manual('g', { title: 'Gas', amount: 50, currency: 'KHR', category: 'Gas', date: '2026-09-28', liters: 12.5 });
    const handLunch = manual('l', { title: 'Lunch', amount: 7 });
    const pairs = findDuplicates([bankGas, bankCoffee, handGas, handLunch]);
    expect(pairs).toEqual([{ bank: bankGas, manual: handGas }]);
  });

  it('matches utility bills typed on arrival with the payment a few days later', () => {
    // The bill says 327,760៛; the app paid 324,800៛ three days earlier (late fees, rounding, a discount).
    const edc = statementLine('2026-08-04', 'PAYMENT TO EDC APP ONLINE PAYMENT ORIGINAL AMOUNT 324,800.00 KHR REF# 100FT77', 81.2);
    const bill = manual('bill', {
      title: 'Aug 2026',
      amount: 81.94,
      currency: 'KHR',
      category: 'Electricity',
      date: '2026-08-07',
      previousReading: 1000,
      currentReading: 1449,
    });
    expect(findManualMatches([edc], 'USD', [bill]).get(lineId(edc))?.id).toBe('bill');
    // A week and more apart, or another category, is a different payment.
    expect(findManualMatches([edc], 'USD', [{ ...bill, date: '2026-08-15' }]).size).toBe(0);
    expect(findManualMatches([edc], 'USD', [{ ...bill, category: 'Water' }]).size).toBe(0);
    // Saved twice already: offered for merging.
    const bankEdc = toExpense(edc, 'Electricity', 'USD');
    expect(findDuplicates([bankEdc, bill])).toEqual([{ bank: bankEdc, manual: bill }]);
    // Everyday payments stay strict: the same few days and percent do not match a lunch.
    const lunchLine = statementLine('2026-08-04', 'PURCHASE AT DAK DAM COFFEE ON Aug 04, 2026 ORIGINAL AMOUNT 5.00 USD REF# 100FT78', 5);
    expect(findManualMatches([lunchLine], 'USD', [manual('l', { amount: 5.05, date: '2026-08-07' })]).size).toBe(0);
  });
});
