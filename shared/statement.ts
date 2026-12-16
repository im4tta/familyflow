import { rielOf, rielToUsd } from './constants.js';
import type { Expense, ExpenseCategory, StatementLink } from './types.js';

/**
 * Bank statements → expenses. Understands ABA Bank's "Account activity" export (xlsx or csv) and generic statements with
 * Date / Description / Money in / Money out (or Debit / Credit, or a signed Amount) columns. Pure functions: the browser
 * reads the file, this turns its rows into lines, a summary and suggested expenses.
 */

export type LineKind = 'purchase' | 'transfer-out' | 'transfer-in' | 'payment' | 'cash' | 'fee' | 'other';

export interface StatementLine {
  date: string;
  time?: string;
  details: string;
  moneyIn: number;
  moneyOut: number;
  balance?: number;
  ref?: string;
  kind: LineKind;
  /** Who the money went to or came from, cleaned up for display. */
  counterparty: string;
  originalAmount?: number;
  originalCurrency?: 'USD' | 'KHR';
}

export interface ParsedStatement {
  bank: string;
  currency: 'USD' | 'KHR';
  lines: StatementLine[];
  periodStart: string;
  periodEnd: string;
  openingBalance?: number;
  closingBalance?: number;
  moneyIn: number;
  moneyOut: number;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => (y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null);

/** "Apr 01, 2026", "01 Apr 2026", "2026-04-01", "01/04/2026" (day first, as banks in Cambodia print it) or an Excel serial. */
export const parseDate = (value: unknown): string | null => {
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000);
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(value ?? '').trim();
  let m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/.exec(s);
  if (m && MONTHS[m[1].toLowerCase()]) return iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]+(\d{4})/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(Number(s));
  return null;
};

/** "1,084.05" → 1084.05, "(3.26)" or "-3.26" → -3.26, "" → 0. */
export const parseAmount = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const s = String(value ?? '')
    .replace(/[\s,$៛]|USD|KHR/gi, '')
    .trim();
  if (!s) return 0;
  const negative = /^\(.*\)$/.test(s) || s.startsWith('-');
  const n = Number.parseFloat(s.replace(/[()-]/g, ''));
  return Number.isFinite(n) ? (negative ? -n : n) : 0;
};

/** "EA PHEARA" → "Ea Pheara"; names that already mix case ("KOI The Cambodia", "foodpanda") are left alone. */
const display = (name: string) => {
  const cleaned = name.replace(/\s+/g, ' ').trim();
  if (/[a-z]/.test(cleaned)) return cleaned;
  return cleaned.toLowerCase().replace(/(^|[\s(/&.-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
};

const DATE_IN_TEXT = /\sON [A-Z][a-z]{2} \d{1,2}, \d{4}/;

/** Reads what kind of transaction a line is and who it was with, from ABA-style descriptions; other banks fall back to the text. */
export const describe = (
  details: string,
  moneyIn: number,
): Pick<StatementLine, 'kind' | 'counterparty' | 'ref' | 'time' | 'originalAmount' | 'originalCurrency'> => {
  const text = details.replace(/\s+/g, ' ').trim();
  const ref = /REF#\s*([A-Z0-9]+)/i.exec(text)?.[1];
  const time = /ON [A-Z][a-z]{2} \d{1,2}, \d{4} (\d{1,2}):(\d{2}) ?([AP]M)/i.exec(text);
  const hhmm = time ? `${pad(((+time[1] % 12) + (time[3].toUpperCase() === 'PM' ? 12 : 0)) % 24)}:${time[2]}` : undefined;
  const original = /ORIGINAL AMOUNT ([\d,]+(?:\.\d+)?) (USD|KHR)/i.exec(text);
  const base = {
    ref,
    time: hhmm,
    originalAmount: original ? parseAmount(original[1]) : undefined,
    originalCurrency: original?.[2].toUpperCase() as 'USD' | 'KHR' | undefined,
  };
  const strip = (name: string) =>
    display(
      name
        .replace(/ by [A-Z]\.?\s?\S*.*$/i, '') // "Daem Cafe by S.KEN" → "Daem Cafe"
        .replace(/\s+\d[\d\s-]{5,}$/, '') // trailing account numbers
        .replace(/\s+\(.*$/, ''),
    );

  let m = /^PURCHASE AT (.+?)(?:\sON [A-Z][a-z]{2} \d|\sORIGINAL AMOUNT|\sREF#|$)/i.exec(text);
  if (m) return { ...base, kind: 'purchase', counterparty: strip(m[1]) };
  m = /^(?:FUNDS TRANSFERRED|TRANSFER(?:RED)?) TO (.+?)(?:\sORIGINAL AMOUNT|\sREF#|$)/i.exec(text);
  if (m) return { ...base, kind: 'transfer-out', counterparty: strip(m[1]) };
  m = /^(?:FUNDS RECEIVED|RECEIVED|PAYMENT|TRANSFER) FROM (.+?)(?:\sORIGINAL AMOUNT|\sBANK |\sREF#|$)/i.exec(text);
  if (m) return { ...base, kind: 'transfer-in', counterparty: strip(m[1]) };
  m = /^(?:PAYMENT|BILL PAYMENT) TO (.+?)(?:\sORIGINAL AMOUNT|\sREF#|$)/i.exec(text);
  if (m) return { ...base, kind: 'payment', counterparty: strip(m[1]) };
  if (/^(E-CASH|CASH WITHDRAWAL|ATM)/i.test(text)) return { ...base, kind: 'cash', counterparty: 'Cash withdrawal' };
  if (/\b(FEE|CHARGE|COMMISSION)\b/i.test(text)) return { ...base, kind: 'fee', counterparty: 'Bank fee' };
  const short = text.replace(DATE_IN_TEXT, '').replace(/\s(ORIGINAL AMOUNT|REF#|REMARK:).*$/i, '');
  return { ...base, kind: moneyIn > 0 ? 'transfer-in' : 'other', counterparty: display(short.slice(0, 60)) || 'Transaction' };
};

const findColumn = (header: string[], ...patterns: RegExp[]) => header.findIndex((h) => patterns.some((p) => p.test(h)));

/** Finds the header row and turns every row under it into a statement line. Throws a readable message when it can't. */
export const parseStatement = (rows: unknown[][]): ParsedStatement => {
  const text = (v: unknown) => String(v ?? '').trim();
  const headerIndex = rows.findIndex((r) => {
    const h = r.map((c) => text(c).toLowerCase());
    return (
      h.some((c) => /^(transaction )?date$|^posting date$|^value date$/.test(c)) && h.some((c) => /details|description|narrative|particulars|remark/.test(c))
    );
  });
  if (headerIndex < 0) throw new Error('No header row with Date and Transaction Details / Description columns was found.');
  const header = rows[headerIndex].map((c) => text(c).toLowerCase());
  const col = {
    date: findColumn(header, /^(transaction )?date$|^posting date$|^value date$/),
    details: findColumn(header, /details|description|narrative|particulars/),
    moneyIn: findColumn(header, /^money in$|^credit|^deposit|^paid in/),
    moneyOut: findColumn(header, /^money out$|^debit|^withdraw|^paid out/),
    amount: findColumn(header, /^amount$/),
    balance: findColumn(header, /^balance|running balance/),
  };
  if (col.moneyOut < 0 && col.amount < 0) throw new Error('No Money out / Debit / Amount column was found.');
  // ABA puts each amount's currency in the column right after it.
  const currencyAfter = (i: number, row: unknown[]) => (i >= 0 ? text(row[i + 1]).toUpperCase() : '');

  const lines: StatementLine[] = [];
  let currency: 'USD' | 'KHR' | null = null;
  for (const row of rows.slice(headerIndex + 1)) {
    const date = parseDate(row[col.date]);
    if (!date) continue; // totals, blank and page-break rows
    const details = text(row[col.details]);
    let moneyIn = col.moneyIn >= 0 ? Math.abs(parseAmount(row[col.moneyIn])) : 0;
    let moneyOut = col.moneyOut >= 0 ? Math.abs(parseAmount(row[col.moneyOut])) : 0;
    if (col.amount >= 0 && col.moneyOut < 0) {
      const a = parseAmount(row[col.amount]);
      moneyIn = a > 0 ? a : 0;
      moneyOut = a < 0 ? -a : 0;
    }
    if (!moneyIn && !moneyOut) continue;
    const ccy = currencyAfter(col.balance, row) || currencyAfter(moneyOut ? col.moneyOut : col.moneyIn, row);
    if (!currency && (ccy === 'USD' || ccy === 'KHR')) currency = ccy;
    const balanceText = col.balance >= 0 ? text(row[col.balance]) : '';
    lines.push({
      date,
      details,
      moneyIn: Math.round(moneyIn * 100) / 100,
      moneyOut: Math.round(moneyOut * 100) / 100,
      balance: balanceText ? parseAmount(balanceText) : undefined,
      ...describe(details, moneyIn),
    });
  }
  if (!lines.length) throw new Error('The file has a header row but no transactions under it.');

  const sum = (f: (l: StatementLine) => number) => Math.round(lines.reduce((t, l) => t + f(l), 0) * 100) / 100;
  const first = lines[0];
  const last = lines[lines.length - 1];
  const dates = lines.map((l) => l.date).sort();
  const ascending = first.date <= last.date;
  const opening = ascending ? first : last;
  const closing = ascending ? last : first;
  return {
    bank:
      /ABA|ACCOUNT ACTIVITY/i.test(
        rows
          .slice(0, headerIndex + 1)
          .flat()
          .join(' '),
      ) || lines.some((l) => /REF# ?100FT/i.test(l.details))
        ? 'ABA Bank'
        : 'Bank',
    currency: currency ?? 'USD',
    lines,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    openingBalance: opening.balance !== undefined ? Math.round((opening.balance - opening.moneyIn + opening.moneyOut) * 100) / 100 : undefined,
    closingBalance: closing.balance,
    moneyIn: sum((l) => l.moneyIn),
    moneyOut: sum((l) => l.moneyOut),
  };
};

// ---------- categories ----------

const RULES: [ExpenseCategory, RegExp][] = [
  ['Electricity', /\b(edc|electricit[ée] du cambodge|electric)/],
  ['Water', /\b(ppwsa|water supply|wasa)\b/],
  // Petrol stations sell gasoline: Fuel, not Gas (cooking gas, tracked with refills and litres).
  ['Fuel', /\b(total|ptt|caltex|tela|sokimex|petro\w*|fuel|esso|lhr|star ?fuel)\b/],
  ['Subscription', /\b(netflix|spotify|youtube|apple\.com|icloud|google|disney|tv360|chatgpt|openai|anthropic|claude\.ai|canva|microsoft|adobe)\b/],
  ['Bills', /\b(cell ?card|smart axiata|smart|metfone|seatel|ezecom|opennet|sinet|internet|wifi|nssf|insurance|forte|prudential|manulife|tax|gdt)\b/],
  ['Medical', /\b(pharma\w*|clinic|hospital|dental|dentist|medic\w*|health|laborator\w*|optic\w*|calmette|sunrise japan|royal phnom penh)\b/],
  ['Childcare', /\b(baby|babies|kid|kids|mother ?care|nursery|diaper\w*|formula|school|kindergarten|tutor|funifun|playground)\b/],
  ['Toys', /\b(toy\w*|lego)\b/],
  ['Clothes', /\b(fashion|cloth\w*|apparel|uniqlo|h&m|zara|shoes?|boutique)\b/],
  [
    'Travel',
    /\b(hotel|resort|guesthouse|airline|airways|air asia|cambodia angkor air|booking\.com|agoda|airbnb|giant ibis|vireak buntham|larryta|grab|passapp|tada|taxi|bus|parking)\b/,
  ],
  [
    'Food',
    /\b(caf[eé]|coffee|tea|koi|bakery|restaurant|food\w*|kitchen|noodle|bbq|pizza|burger|kfc|lotteria|starbucks|brown|tube|mart|market|supermarket|aeon|lucky|makro|grocer\w*|7-eleven|circle k|bistro|nham24|wownow|e-gets|chicken|rice|soup|juice|milk ?tea|chatime|gong cha|castella|tous les jours|paris baguette)\b/,
  ],
  ['Shopping', /\b(shop\w*|store|outlet|mall|lazada|shopee|aliexpress|amazon|ikea|electronics?|hardware|home ?pro)\b/],
];

/** Lower-cased name used to match the same merchant across statements and existing expenses. */
const merchantKey = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();

/** What the family filed each merchant under before, so a second statement follows their own choices. */
export const learnCategories = (expenses: Pick<Expense, 'title' | 'category'>[]): Map<string, ExpenseCategory> => {
  const counts = new Map<string, Map<ExpenseCategory, number>>();
  for (const e of expenses) {
    const key = merchantKey(e.title);
    const byCategory = counts.get(key) ?? new Map<ExpenseCategory, number>();
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + 1);
    counts.set(key, byCategory);
  }
  const learned = new Map<string, ExpenseCategory>();
  for (const [key, byCategory] of counts) learned.set(key, [...byCategory].sort((a, b) => b[1] - a[1])[0][0]);
  return learned;
};

export const suggestCategory = (line: Pick<StatementLine, 'kind' | 'counterparty' | 'details'>, learned?: Map<string, ExpenseCategory>): ExpenseCategory => {
  const remembered = learned?.get(merchantKey(line.counterparty));
  if (remembered) return remembered;
  if (line.kind === 'cash') return 'Cash';
  if (line.kind === 'fee') return 'Bills';
  const name = line.counterparty.toLowerCase();
  for (const [category, rule] of RULES) if (rule.test(name)) return category;
  if (line.kind === 'transfer-out') return 'Transfer';
  if (line.kind === 'payment') return 'Bills';
  return 'Other';
};

/** True when the other side is one of the family (moving money between their own accounts is not spending). */
export const isFamilyTransfer = (line: Pick<StatementLine, 'counterparty' | 'kind'>, familyNames: string[]): boolean => {
  if (line.kind === 'cash' || line.kind === 'fee') return false;
  const words = new Set(
    line.counterparty
      .toLowerCase()
      .split(/[^a-zក-៿]+/)
      .filter((w) => w.length >= 3),
  );
  return familyNames.some((n) =>
    n
      .toLowerCase()
      .split(/[^a-zក-៿]+/)
      .some((w) => w.length >= 3 && words.has(w)),
  );
};

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};

/** Stable id: the bank's reference when there is one, so importing the same statement twice changes nothing. */
export const lineId = (line: Pick<StatementLine, 'ref' | 'date' | 'details' | 'moneyOut' | 'moneyIn'>) =>
  `stmt-${line.ref ?? hash(`${line.date}|${line.details}|${line.moneyOut}|${line.moneyIn}`)}`;

export const toExpense = (line: StatementLine, category: ExpenseCategory, currency: 'USD' | 'KHR'): Expense => ({
  id: lineId(line),
  title: line.counterparty.slice(0, 200),
  // Amounts are kept in US dollars for totals. A riel payment from a dollar account keeps what the bank charged (its
  // own rate) and the exact riel; a riel account has no dollar figure, so it is converted at the app's rate.
  amount: currency === 'KHR' ? rielToUsd(line.moneyOut) : line.moneyOut,
  category,
  date: line.date,
  isSubscription: false,
  currency: currency === 'KHR' || line.originalCurrency === 'KHR' ? 'KHR' : 'USD',
  riel: currency === 'KHR' ? line.moneyOut : line.originalCurrency === 'KHR' ? line.originalAmount : undefined,
  source: 'statement',
  ref: line.ref,
  details: line.details.slice(0, 500),
});

/** Ties a bank line to the entry typed in by hand for it: the entry gains the reference and what the bank paid. */
export const statementLink = (line: StatementLine & { ref: string }, entry: Expense, currency: 'USD' | 'KHR'): StatementLink => {
  const bank = toExpense(line, entry.category, currency);
  return { id: entry.id, ref: line.ref, details: line.details.slice(0, 500), amount: bank.amount, riel: bank.riel };
};

export const statementId = (bank: string, periodStart: string, periodEnd: string) => `${merchantKey(bank).replace(/\W+/g, '-')}-${periodStart}-${periodEnd}`;

// ---------- the same payment entered by hand ----------

/** A payment reduced to what two records of it have in common: the day, dollars, and riel when it was paid in riel. */
interface Payment {
  date: string;
  usd: number;
  riel?: number;
  category?: ExpenseCategory;
}

const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000;
};

const MAX_DAYS_APART = 2;

// Utility bills are typed in when the bill arrives and paid a few days later, often for a slightly different amount
// (the bill's own rounding, or a late fee): one bill per month, so a wider window can't match the wrong one.
const BILLS = new Set<ExpenseCategory>(['Electricity', 'Water']);
const BILL_DAYS_APART = 7;
const BILL_TOLERANCE = 0.03;

/**
 * True when two records are probably one payment: at most two days apart and the same amount. A riel payment is
 * compared in riel, because the bank converts at its own rate (200,000៛ is $49.45 on the statement but $50.00 in the
 * app); dollars typed for a riel payment (or the other way round) are allowed 3% for the same reason.
 */
export const samePayment = (a: Payment, b: Payment) => {
  if (a.category && a.category === b.category && BILLS.has(a.category)) {
    if (Math.abs(day(a.date) - day(b.date)) > BILL_DAYS_APART) return false;
    if (a.riel !== undefined && b.riel !== undefined) return Math.abs(a.riel - b.riel) <= a.riel * BILL_TOLERANCE;
    return Math.abs(a.usd - b.usd) <= Math.max(0.05, a.usd * BILL_TOLERANCE);
  }
  if (Math.abs(day(a.date) - day(b.date)) > MAX_DAYS_APART) return false;
  if (a.riel !== undefined && b.riel !== undefined) return Math.abs(a.riel - b.riel) <= Math.max(100, a.riel * 0.005);
  if (a.riel !== undefined || b.riel !== undefined) return Math.abs(a.usd - b.usd) <= Math.max(0.05, a.usd * 0.03);
  return Math.abs(a.usd - b.usd) < 0.015;
};

const linePayment = (
  line: Pick<StatementLine, 'date' | 'moneyOut' | 'originalAmount' | 'originalCurrency'>,
  currency: 'USD' | 'KHR',
  category?: ExpenseCategory,
): Payment => ({
  date: line.date,
  category,
  usd: currency === 'KHR' ? rielToUsd(line.moneyOut) : line.moneyOut,
  riel: line.originalCurrency === 'KHR' ? line.originalAmount : currency === 'KHR' ? line.moneyOut : undefined,
});

export const expensePayment = (e: Pick<Expense, 'date' | 'amount' | 'currency' | 'details' | 'category' | 'riel'>): Payment => {
  // A bank copy keeps the bank's text, which says what was actually paid in riel.
  const original = e.details ? describe(e.details, 0) : undefined;
  return {
    date: e.date,
    category: e.category,
    usd: e.amount,
    riel: original?.originalCurrency === 'KHR' ? original.originalAmount : e.currency === 'KHR' ? rielOf(e) : undefined,
  };
};

/** Came from the bank (a statement line, or a forwarded ABA message): it carries the bank's reference. */
export const fromBank = (e: Pick<Expense, 'source' | 'ref'>) => e.source === 'statement' || !!e.ref;

/** Typed in by someone (app, bot or a subscription renewal) and not yet tied to a bank line. */
const enteredByHand = (e: Pick<Expense, 'source' | 'ref' | 'isSubscription'>) => !fromBank(e) && !e.isSubscription;

/**
 * Pairs each item with at most one hand-entered expense for the same payment, nearest dates first (then the same
 * category), so two $5 coffees on Monday and Tuesday each find their own entry.
 */
const pairUp = <T>(items: { item: T; payment: Payment; category?: ExpenseCategory }[], manual: Expense[]) => {
  const entered = manual.map((e) => ({ e, payment: expensePayment(e) }));
  const candidates = items.flatMap(({ item, payment, category }, i) =>
    entered.flatMap(({ e, payment: other }) =>
      samePayment(payment, other) ? [{ i, item, e, distance: Math.abs(day(payment.date) - day(e.date)), sameCategory: e.category === category }] : [],
    ),
  );
  candidates.sort((a, b) => a.distance - b.distance || Number(b.sameCategory) - Number(a.sameCategory));
  const usedItems = new Set<number>();
  const usedExpenses = new Set<string>();
  const pairs: { item: T; e: Expense }[] = [];
  for (const c of candidates) {
    if (usedItems.has(c.i) || usedExpenses.has(c.e.id)) continue;
    usedItems.add(c.i);
    usedExpenses.add(c.e.id);
    pairs.push({ item: c.item, e: c.e });
  }
  return pairs;
};

/** Statement lines someone already entered by hand (in the app, or by telling the bot), keyed by lineId. */
export const findManualMatches = (lines: StatementLine[], currency: 'USD' | 'KHR', expenses: Expense[], learned?: Map<string, ExpenseCategory>) =>
  new Map(
    pairUp(
      lines
        .filter((l) => l.moneyOut > 0)
        .map((line) => {
          const category = suggestCategory(line, learned);
          return { item: lineId(line), payment: linePayment(line, currency, category), category };
        }),
      expenses.filter(enteredByHand),
    ).map(({ item, e }) => [item, e]),
  );

/** Payments saved twice, once from the bank and once by hand: what was imported before the check above existed. */
export const findDuplicates = (expenses: Expense[]): { bank: Expense; manual: Expense }[] =>
  pairUp(
    expenses.filter(fromBank).map((bank) => ({ item: bank, payment: expensePayment(bank), category: bank.category })),
    expenses.filter(enteredByHand),
  )
    .map(({ item, e }) => ({ bank: item, manual: e }))
    .sort((a, b) => b.bank.date.localeCompare(a.bank.date));
