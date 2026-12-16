import { z } from 'zod';
import { addDays, isRealDate } from './dates.js';

/**
 * The family's shopping list and the things the home runs out of. A supply (rice, detergent, a gas cylinder) says how often it needs
 * replacing and when it was last bought; a few days before it is probably gone it is put on the list (once) and the parents are told.
 * Ticking it bought starts the next round.
 */

const id = z.string().min(1).max(80);
const date = z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)');
const optDate = z
  .string()
  .max(10)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)')
  .nullish();
const text = (max: number) => z.string().trim().max(max);

export const shoppingItemSchema = z.object({
  id,
  title: text(80).min(1),
  done: z.boolean(),
  addedBy: text(80).nullish(),
  addedOn: date,
  /** When it was added (a timestamp), so things added the same day keep the order they were added in. */
  addedAt: text(30).nullish(),
  doneOn: optDate,
  doneBy: text(80).nullish(),
  /** The supply this item was added for; buying it starts that supply's next round. */
  supplyId: id.nullish(),
});

export const supplySchema = z.object({
  id,
  name: text(60).min(1),
  /** About how many days one lot lasts. */
  everyDays: z.number().int().min(1).max(730),
  lastBought: date,
  remind: z.boolean(),
});

export type ShoppingItem = z.infer<typeof shoppingItemSchema>;
export type Supply = z.infer<typeof supplySchema>;

/** How many days before it is probably gone a supply goes on the list. */
export const SUPPLY_LEAD_DAYS = 3;

/** The day a supply is probably gone. */
export const supplyDue = (s: Pick<Supply, 'lastBought' | 'everyDays'>): string => addDays(s.lastBought, s.everyDays);

const daysFromTo = (from: string, to: string): number => {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
};

type SupplyState = 'ok' | 'soon' | 'due';

/** Days until it is probably gone (negative when it should have run out already) and whether it is time to buy more. */
export const supplyState = (s: Pick<Supply, 'lastBought' | 'everyDays'>, today: string): { state: SupplyState; days: number; due: string } => {
  const due = supplyDue(s);
  const days = daysFromTo(today, due);
  return { due, days, state: days <= 0 ? 'due' : days <= SUPPLY_LEAD_DAYS ? 'soon' : 'ok' };
};

/** The id of the list item a supply puts on the list for one round, so the daily job adds it once however often it runs. */
export const supplyItemId = (supplyId: string, due: string) => `supply-${supplyId}-${due}`;

const MAX_AT_ONCE = 20;

/** "milk, eggs\nrice" → ["milk", "eggs", "rice"]: one item per comma, semicolon or line, trimmed, without repeats, a few at most. */
export const splitItems = (input: string): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(/[\n,;،]+/)) {
    const title = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (title && !seen.has(title.toLowerCase())) {
      seen.add(title.toLowerCase());
      out.push(title);
    }
  }
  return out.slice(0, MAX_AT_ONCE);
};

/** What is still to buy, in the order it was added. */
export const openItems = (items: readonly ShoppingItem[]): ShoppingItem[] =>
  items.filter((i) => !i.done).sort((a, b) => (a.addedAt ?? a.addedOn).localeCompare(b.addedAt ?? b.addedOn) || a.id.localeCompare(b.id));

/** What was bought lately, newest first. */
export const boughtItems = (items: readonly ShoppingItem[], limit = 10): ShoppingItem[] =>
  items
    .filter((i) => i.done)
    .sort((a, b) => (b.doneOn ?? '').localeCompare(a.doneOn ?? '') || b.id.localeCompare(a.id))
    .slice(0, limit);

/** Supplies, the ones that need buying first. */
export const sortedSupplies = (supplies: readonly Supply[], today: string): Supply[] =>
  [...supplies].sort((a, b) => supplyState(a, today).days - supplyState(b, today).days || a.name.localeCompare(b.name));
