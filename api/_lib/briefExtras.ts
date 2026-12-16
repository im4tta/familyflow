import { addDays } from '../../shared/dates.js';
import { eventsOn } from '../../shared/events.js';
import { renderNotification } from '../../shared/notifCopy.js';
import type { FamilyEvent } from '../../shared/records.js';
import { medicineLine } from './botMedicine.js';
import type { Db } from './db.js';
import { medicinePlanToday } from './medicine.js';

/**
 * What the morning brief and /today say about the family's own calendar and lists (parents only): the events today and tomorrow, the
 * pocket money requests waiting for an answer, and how much is on the shopping list. The same lines in both places.
 */

export interface BriefExtras {
  events: { title: string; time?: string; days: 0 | 1 }[];
  shopping: number;
  requests: number;
  /** The medicine still planned today, for each person. */
  medicine: { name: string; drugs: { name: string; times: string[] }[] }[];
}

const TEXT = {
  en: {
    requests: (n: number) => `🙋 ${n} pocket money request${n === 1 ? '' : 's'} waiting (/pocket)`,
    shopping: (n: number) => `🛒 ${n} on the shopping list (/list)`,
  },
  km: {
    requests: (n: number) => `🙋 សំណើប្រាក់ហោប៉ៅ ${n} កំពុងរង់ចាំ (/pocket)`,
    shopping: (n: number) => `🛒 ${n} ក្នុងបញ្ជីទិញ (/list)`,
  },
} as const;

const count = async (db: Db, text: string) => Number((await db.query<{ n: number }>(text))[0]?.n ?? 0);

export const loadBriefExtras = async (db: Db, today: string, now: Date = new Date()): Promise<BriefExtras> => {
  const tomorrow = addDays(today, 1);
  const [rows, shopping, requests, medicine] = await Promise.all([
    db.query<{ data: FamilyEvent }>(
      `SELECT data FROM family_records WHERE collection = 'familyEvent' AND date <= $2
       AND (coalesce(nullif(data->>'endDate', ''), date) >= $1 OR coalesce(data->>'repeat', '') <> '')`,
      [today, tomorrow],
    ),
    count(db, `SELECT count(*)::int AS n FROM family_records WHERE collection = 'shoppingItem' AND data->>'done' = 'false'`),
    count(db, `SELECT count(*)::int AS n FROM family_records WHERE collection = 'pocketRequest' AND data->>'status' = 'pending'`),
    medicinePlanToday(db, now),
  ]);
  const events = rows.map((r) => r.data);
  return {
    events: ([0, 1] as const).flatMap((days) =>
      eventsOn(events, days === 0 ? today : tomorrow).map((e) => ({ title: e.title, time: e.time || undefined, days })),
    ),
    shopping,
    requests,
    medicine,
  };
};

/** Whether there is anything here worth sending a morning message for (a shopping list alone is not). */
export const worthSaying = (x: BriefExtras): boolean => x.events.length > 0 || x.requests > 0 || x.medicine.length > 0;

export const briefLines = (x: BriefExtras, lang: 'en' | 'km'): string[] => [
  ...x.events.map((e) => `📅 ${renderNotification(lang, 'eventDue', { title: e.title, time: e.time, days: e.days }).body}`),
  ...x.medicine.map((m) => medicineLine(lang, m.name, m.drugs)),
  ...(x.requests ? [TEXT[lang].requests(x.requests)] : []),
  ...(x.shopping ? [TEXT[lang].shopping(x.shopping)] : []),
];
