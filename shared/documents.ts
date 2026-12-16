import { addDays } from './dates.js';
import { daysUntil, type LeadReminder, leadReminder } from './leadTimes.js';
import type { FamilyDocument } from './records.js';

/**
 * The family's documents (passports, ID cards, insurance, vehicle papers, school records) and when they run out. A document
 * without an expiry never expires. Pure functions; "today" is a YYYY-MM-DD string.
 */

type DocumentStatus = 'expired' | 'soon' | 'valid' | 'noExpiry';

/** Days before the expiry that a document counts as "expiring soon" in the list. */
const EXPIRING_SOON_DAYS = 90;

/** When the family has not chosen a reminder date: a month before, a week before and on the day. */
const DEFAULT_DOCUMENT_LEADS = [30, 7, 0];

export const documentStatus = (d: Pick<FamilyDocument, 'expiry'>, today: string): DocumentStatus => {
  if (!d.expiry) return 'noExpiry';
  if (d.expiry < today) return 'expired';
  return d.expiry <= addDays(today, EXPIRING_SOON_DAYS) ? 'soon' : 'valid';
};

/** Days left (negative once expired); null without an expiry. */
export const daysLeft = (d: Pick<FamilyDocument, 'expiry'>, today: string): number | null => (d.expiry ? daysUntil(d.expiry, today) : null);

/** Expired first, then soonest to expire, then those that never expire; ties by title. */
export const sortDocuments = <T extends Pick<FamilyDocument, 'expiry' | 'title'>>(docs: readonly T[]): T[] =>
  [...docs].sort((a, b) => (a.expiry ?? '9999-12-31').localeCompare(b.expiry ?? '9999-12-31') || a.title.localeCompare(b.title));

interface DocumentReminder extends LeadReminder {
  expired: boolean;
}

/** How long after it expired a document is still mentioned (once). */
const EXPIRED_NOTICE_DAYS = 30;

/**
 * Today's reminder about a document: at the chosen reminder date (when the family set one) and on the day it expires, or at the default
 * lead times; once after it expired, if nobody dealt with it. Nothing for a document without an expiry.
 */
export const documentReminder = (d: Pick<FamilyDocument, 'expiry' | 'reminderDate'>, today: string): DocumentReminder | null => {
  if (!d.expiry) return null;
  if (d.expiry < today) {
    const ago = -daysUntil(d.expiry, today);
    return ago <= EXPIRED_NOTICE_DAYS ? { stage: 'expired', days: ago, expired: true } : null;
  }
  const leads = d.reminderDate && d.reminderDate <= d.expiry ? [daysUntil(d.expiry, d.reminderDate), 0] : DEFAULT_DOCUMENT_LEADS;
  const r = leadReminder(d.expiry, leads, today);
  return r ? { ...r, expired: false } : null;
};
