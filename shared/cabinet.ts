import { z } from 'zod';
import { isRealDate } from './dates.js';
import { guideFor } from './medicineGuide.js';

/**
 * The medicine cabinet: the bottles, drops and tablets the family keeps at home, each with its strength, the day it was opened and
 * its expiry date. Giving a dose looks the medicine up here: the strength is filled in from the bottle, and a bottle that has expired
 * (or has been open longer than it keeps: most syrups about a month, drops about 2 weeks once opened) is said so before it is given.
 */

const optDate = z
  .string()
  .max(10)
  .refine((v) => v === '' || isRealDate(v), 'Use a real date (YYYY-MM-DD)')
  .nullish();

export const BOTTLE_FORMS = ['syrup', 'drops', 'tablet', 'cream', 'inhaler', 'other'] as const;

export const medBottleSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  generic: z.string().max(80).nullish(),
  strength: z.string().max(60).nullish(),
  form: z.enum(BOTTLE_FORMS),
  /** The day the bottle was opened; empty while it is still sealed. */
  openedOn: optDate,
  /** The expiry date printed on the box. */
  expiresOn: optDate,
  /** How many days it keeps once opened (written on the box; empty uses the usual for its form). */
  keepDays: z.number().int().min(1).max(3650).nullish(),
  /** Who it is for, when it is someone's own (a prescription); empty for the family's. */
  memberId: z.string().max(80).nullish(),
  note: z.string().max(300).nullish(),
  /** Used up or thrown away: kept in the list of what the family had, not offered any more. */
  finished: z.boolean().optional(),
});
export type MedBottle = z.infer<typeof medBottleSchema>;

/** The usual days a form keeps once opened, when the box does not say. */
const KEEPS: Record<MedBottle['form'], number | null> = { syrup: 30, drops: 14, tablet: null, cream: 90, inhaler: null, other: null };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type BottleState = 'ok' | 'expiresSoon' | 'expired' | 'openTooLong' | 'finished';

/** Whether a bottle may still be used today, and until when. */
export const bottleStatus = (b: MedBottle, today: string): { state: BottleState; useBy: string | null; daysLeft: number | null } => {
  if (b.finished) return { state: 'finished', useBy: null, daysLeft: null };
  const keep = b.keepDays ?? KEEPS[b.form];
  const openLimit = b.openedOn && keep ? addDays(b.openedOn, keep) : null;
  const useBy = [b.expiresOn || null, openLimit].filter((d): d is string => !!d).sort()[0] ?? null;
  if (!useBy) return { state: 'ok', useBy: null, daysLeft: null };
  const daysLeft = daysBetween(today, useBy);
  if (daysLeft < 0) return { state: openLimit === useBy && b.expiresOn !== useBy ? 'openTooLong' : 'expired', useBy, daysLeft };
  return { state: daysLeft <= 30 ? 'expiresSoon' : 'ok', useBy, daysLeft };
};

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The bottles in the cabinet a medicine could be given from: the same name, or the same ingredient (any paracetamol for
 * "Panadol"), not finished, the ones still good first. Someone's own bottle only for them.
 */
export const bottlesFor = (bottles: readonly MedBottle[], name: string, opts: { generic?: string | null; memberId?: string | null; today: string }) => {
  const want = norm(name);
  const guide = guideFor(name, opts.generic);
  if (!want) return [];
  return bottles
    .filter((b) => !b.finished && (!b.memberId || !opts.memberId || b.memberId === opts.memberId))
    .filter((b) => {
      const n = norm(b.name);
      if (n && (n === want || n.includes(want) || want.includes(n))) return true;
      return !!guide && guideFor(b.name, b.generic)?.key === guide.key;
    })
    .map((b) => ({ bottle: b, status: bottleStatus(b, opts.today) }))
    .sort(
      (a, b) =>
        Number(a.status.state === 'expired' || a.status.state === 'openTooLong') - Number(b.status.state === 'expired' || b.status.state === 'openTooLong'),
    );
};
