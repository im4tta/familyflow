import type { LoanCurrency } from '@shared/loans';
import { uiLocale } from '../UI';

/** "$1,234.56" in dollars, "1,234,567៛" in riel: amounts are always shown in the currency they are owed in. */
export const fmtMoney = (n: number, currency: LoanCurrency): string =>
  currency === 'KHR'
    ? `${Math.round(n).toLocaleString(uiLocale())}៛`
    : `$${n.toLocaleString(uiLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const fmtDate = (iso: string, long = false): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), long ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });

/** Month and year only ("Aug 2051"), for the end of a loan. */
export const fmtMonth = (iso: string): string => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { month: 'short', year: 'numeric' });

export const num = (v: string): number | undefined => (v.trim() === '' || Number.isNaN(Number(v.replace(/,/g, ''))) ? undefined : Number(v.replace(/,/g, '')));
