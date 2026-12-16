import { z } from 'zod';
import { addDays, isRealDate } from './dates.js';
import { isExactAmount, MONEYS, type Money, moneyText, toMinor } from './sharedCosts.js';

/**
 * Pocket money for children. Each Child account has a weekly allowance (credited by the daily job, on the chosen weekday), a balance
 * made of what has come in and gone out, and requests: "can I spend $2 on an ice cream?", which a parent approves or declines.
 * Money is counted in whole cents and whole riel, and dollars and riel are never added together. A balance never goes below zero.
 */

const id = z.string().min(1).max(80);
const owner = z.string().min(1).max(80);
const date = z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)');
const optDate = z
  .string()
  .max(10)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)')
  .nullish();
const text = (max: number) => z.string().trim().max(max);
const money = z.enum(MONEYS as [string, ...string[]]) as z.ZodType<Money>;
const amount = z.number().positive().max(1_000_000_000);
const exactly = (v: { amount: number; currency: Money }) => isExactAmount(v.amount, v.currency);
const EXACT = { message: 'Use cents for dollars and whole riel', path: ['amount'] };

const POCKET_KINDS = ['allowance', 'bonus', 'spend', 'deduct'] as const;
type PocketKind = (typeof POCKET_KINDS)[number];
const REQUEST_STATUSES = ['pending', 'approved', 'declined'] as const;

/** One allowance per child: the id is made from the account name, so saving it again replaces it. */
export const pocketPlanId = (username: string) => `pocket-plan-${username}`;

export const pocketPlanSchema = z
  .object({
    id,
    owner,
    amount,
    currency: money,
    /** 0 is Sunday, as in `Date.getDay()`. */
    weekday: z.number().int().min(0).max(6),
    /** The first day an allowance can be credited (never earlier than a month back, whatever is typed). */
    startDate: date,
    active: z.boolean(),
  })
  .refine(exactly, EXACT)
  .refine((p) => p.id === pocketPlanId(p.owner), { message: 'A child has one allowance', path: ['id'] });

export const pocketEntrySchema = z
  .object({
    id,
    owner,
    date,
    kind: z.enum(POCKET_KINDS),
    amount,
    currency: money,
    note: text(120).nullish(),
    /** The approved request a spend came from. */
    requestId: id.nullish(),
    /** When it was made (a timestamp), so entries of the same day keep their order. */
    at: text(30).nullish(),
  })
  .refine(exactly, EXACT);

export const pocketRequestSchema = z
  .object({
    id,
    owner,
    title: text(80).min(1),
    amount,
    currency: money,
    date,
    status: z.enum(REQUEST_STATUSES),
    decidedOn: optDate,
    decidedBy: text(80).nullish(),
    /** What the parent wrote back. */
    reply: text(120).nullish(),
    /** When it was asked (a timestamp), so requests of the same day keep their order. */
    at: text(30).nullish(),
  })
  .refine(exactly, EXACT);

export type PocketPlan = z.infer<typeof pocketPlanSchema>;
export type PocketEntry = z.infer<typeof pocketEntrySchema>;
export type PocketRequest = z.infer<typeof pocketRequestSchema>;

const SIGN: Record<PocketKind, 1 | -1> = { allowance: 1, bonus: 1, spend: -1, deduct: -1 };

/** What is in the pocket, per currency, in minor units (only currencies that have had any movement). */
export const pocketBalances = (entries: readonly Pick<PocketEntry, 'kind' | 'amount' | 'currency'>[]): Partial<Record<Money, number>> => {
  const out: Partial<Record<Money, number>> = {};
  for (const e of entries) out[e.currency] = (out[e.currency] ?? 0) + SIGN[e.kind] * toMinor(e.amount, e.currency);
  return out;
};

/** Whether taking `amount` out would leave less than nothing. */
export const overdrawn = (balances: Partial<Record<Money, number>>, amount: number, currency: Money): boolean =>
  toMinor(amount, currency) > (balances[currency] ?? 0);

export const allowanceId = (username: string, day: string) => `allow-${username}-${day}`;

/** How far back a missed allowance is made up (the job may not have run for a while, but a start date long ago is not a debt). */
export const CATCH_UP_DAYS = 28;

const weekdayOf = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};

/** The days an allowance should have been credited, up to today, that have not been (oldest first). */
export const allowanceDue = (plan: Pick<PocketPlan, 'weekday' | 'startDate' | 'active'>, today: string, credited: ReadonlySet<string>): string[] => {
  if (!plan.active) return [];
  const from = [plan.startDate, addDays(today, -(CATCH_UP_DAYS - 1))].reduce((a, b) => (a > b ? a : b));
  const days: string[] = [];
  for (let day = from; day <= today; day = addDays(day, 1)) if (weekdayOf(day) === plan.weekday && !credited.has(day)) days.push(day);
  return days;
};

export const WEEKDAY_NAMES = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  km: ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'],
} as const;

/** What one child's screen and the bot show: their allowance, what is in the pocket and what is waiting. */
export interface PocketChild {
  username: string;
  name: string;
  plan: PocketPlan | null;
  /** Minor units per currency. */
  balances: Partial<Record<Money, number>>;
  /** Waiting for a parent first, then the latest decided. */
  requests: PocketRequest[];
  /** Newest first. */
  entries: PocketEntry[];
}

const RECENT_ENTRIES = 30;
const RECENT_REQUESTS = 8;

export const pocketView = (
  children: readonly { username: string; name: string }[],
  plans: readonly PocketPlan[],
  entries: readonly PocketEntry[],
  requests: readonly PocketRequest[],
): PocketChild[] =>
  children.map((c) => {
    const mine = entries.filter((e) => e.owner === c.username);
    const asks = requests.filter((r) => r.owner === c.username);
    const byNewest = (a: { date: string; at?: string | null; id: string }, b: { date: string; at?: string | null; id: string }) =>
      b.date.localeCompare(a.date) || (b.at ?? '').localeCompare(a.at ?? '') || b.id.localeCompare(a.id);
    return {
      username: c.username,
      name: c.name,
      plan: plans.find((p) => p.owner === c.username) ?? null,
      balances: pocketBalances(mine),
      requests: [
        ...asks.filter((r) => r.status === 'pending').sort(byNewest),
        ...asks
          .filter((r) => r.status !== 'pending')
          .sort(byNewest)
          .slice(0, RECENT_REQUESTS),
      ],
      entries: [...mine].sort(byNewest).slice(0, RECENT_ENTRIES),
    };
  });

/** "$4.50", or "$4.50 · 3,000៛" when there is some of both; "$0.00" for an empty pocket. */
export const balanceText = (balances: Partial<Record<Money, number>>): string => {
  const parts = MONEYS.filter((m) => balances[m] !== undefined).map((m) => moneyText(balances[m] ?? 0, m));
  return parts.length ? parts.join(' · ') : '$0.00';
};

/** "$2.00 every Saturday". */
export const allowanceText = (plan: Pick<PocketPlan, 'amount' | 'currency' | 'weekday'>, lang: 'en' | 'km'): string =>
  `${moneyText(toMinor(plan.amount, plan.currency), plan.currency)} ${lang === 'km' ? 'រៀងរាល់ថ្ងៃ' : 'every'} ${WEEKDAY_NAMES[lang][plan.weekday]}`;
