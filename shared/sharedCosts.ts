/**
 * Shared costs: someone pays, several people owe a part, and later someone pays someone back. Everything here is in whole minor
 * units (cents for USD, riel for KHR) so shares add up exactly, and USD and KHR are never added together: each currency has its own
 * balances. People are named by what the family calls them; "Sok", "sok " and "SOK" are one person.
 */

export type Money = 'USD' | 'KHR';
export const MONEYS: readonly Money[] = ['USD', 'KHR'];

export interface CostPart {
  name: string;
  /** What this person owes, for a cost split by amounts (ignored when split equally). */
  amount?: number | null;
}

export interface CostInput {
  amount: number;
  currency: Money;
  paidBy: string;
  split: 'equal' | 'amounts';
  parts: readonly CostPart[];
}

export interface SettlementInput {
  from: string;
  to: string;
  amount: number;
  currency: Money;
}

interface Balance {
  name: string;
  /** Minor units: above zero this person is owed money, below zero they owe it. */
  net: number;
}

interface Transfer {
  from: string;
  to: string;
  amount: number;
  currency: Money;
}

export const toMinor = (amount: number, currency: Money): number => Math.round(currency === 'USD' ? amount * 100 : amount);
const fromMinor = (minor: number, currency: Money): number => (currency === 'USD' ? minor / 100 : minor);

export const moneyText = (minor: number, currency: Money): string => {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return currency === 'USD' ? `${sign}$${(abs / 100).toFixed(2)}` : `${sign}${abs.toLocaleString('en-US')}៛`;
};

/** Two spellings of a name that differ in case or spaces are one person. */
export const nameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** An amount the currency can hold: cents for USD, whole riel for KHR. */
export const isExactAmount = (amount: number, currency: Money): boolean =>
  Number.isFinite(amount) && Math.abs(fromMinor(toMinor(amount, currency), currency) - amount) < 1e-9;

export type SplitProblem = 'precision' | 'nobody' | 'duplicate' | 'amounts';

/** Why a cost cannot be shared as written, or null when it can. */
export const splitProblem = (cost: CostInput): SplitProblem | null => {
  if (!isExactAmount(cost.amount, cost.currency)) return 'precision';
  if (cost.parts.length === 0) return 'nobody';
  const keys = cost.parts.map((p) => nameKey(p.name));
  if (new Set(keys).size !== keys.length) return 'duplicate';
  if (cost.split === 'equal') return null;
  if (!cost.parts.every((p) => p.amount != null && p.amount >= 0 && isExactAmount(p.amount, cost.currency))) return 'precision';
  const sum = cost.parts.reduce((s, p) => s + toMinor(p.amount ?? 0, cost.currency), 0);
  return sum === toMinor(cost.amount, cost.currency) ? null : 'amounts';
};

/**
 * What each person owes of a cost, in minor units, adding up to the total. Split equally, an amount that does not divide leaves a few
 * minor units over: they go one each to the first people in the list, so nobody pays more than one cent (or riel) extra.
 */
export const owedShares = (cost: CostInput): { name: string; owed: number }[] => {
  const total = toMinor(cost.amount, cost.currency);
  if (cost.split === 'amounts') return cost.parts.map((p) => ({ name: p.name, owed: toMinor(p.amount ?? 0, cost.currency) }));
  const base = Math.floor(total / cost.parts.length);
  const extra = total - base * cost.parts.length;
  return cost.parts.map((p, i) => ({ name: p.name, owed: base + (i < extra ? 1 : 0) }));
};

/** Everyone's balance in each currency that has any activity: costs paid and owed, and settlements made. */
export const balances = (costs: readonly CostInput[], settlements: readonly SettlementInput[]): Partial<Record<Money, Balance[]>> => {
  const books: Record<Money, Map<string, Balance>> = { USD: new Map(), KHR: new Map() };
  const entry = (currency: Money, name: string): Balance => {
    const key = nameKey(name);
    let b = books[currency].get(key);
    if (!b) {
      b = { name: name.trim().replace(/\s+/g, ' '), net: 0 };
      books[currency].set(key, b);
    }
    return b;
  };
  for (const cost of costs) {
    entry(cost.currency, cost.paidBy).net += toMinor(cost.amount, cost.currency);
    for (const share of owedShares(cost)) entry(cost.currency, share.name).net -= share.owed;
  }
  for (const s of settlements) {
    const minor = toMinor(s.amount, s.currency);
    entry(s.currency, s.from).net += minor;
    entry(s.currency, s.to).net -= minor;
  }
  const out: Partial<Record<Money, Balance[]>> = {};
  for (const currency of MONEYS) {
    const list = [...books[currency].values()].sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
    if (list.length) out[currency] = list;
  }
  return out;
};

/** The fewest payments that settle everyone: the person owed most is paid by the person who owes most, until all are square. */
export const settleUp = (list: readonly Balance[], currency: Money): Transfer[] => {
  const owed = list.filter((b) => b.net > 0).map((b) => ({ ...b }));
  const owing = list.filter((b) => b.net < 0).map((b) => ({ name: b.name, net: -b.net }));
  const byMost = (a: Balance, b: Balance) => b.net - a.net || a.name.localeCompare(b.name);
  const out: Transfer[] = [];
  while (owed.length && owing.length) {
    owed.sort(byMost);
    owing.sort(byMost);
    const pay = Math.min(owed[0].net, owing[0].net);
    out.push({ from: owing[0].name, to: owed[0].name, amount: fromMinor(pay, currency), currency });
    owed[0].net -= pay;
    owing[0].net -= pay;
    if (owed[0].net === 0) owed.shift();
    if (owing[0].net === 0) owing.shift();
  }
  return out;
};

/** Whether everyone is square in every currency. */
export const allSettled = (books: Partial<Record<Money, Balance[]>>): boolean => Object.values(books).every((list) => list.every((b) => b.net === 0));
