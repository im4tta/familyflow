import { illnessDay, sameMedicineLogs } from '../../shared/illness.js';
import { clockOf, clockText, dayOf, drugStatus } from '../../shared/medicine.js';
import type { Lang } from './botCommon.js';
import type { Db } from './db.js';
import { currentIllnesses, loadSymptoms } from './illness.js';
import { loadAllDoses, loadCourses } from './medicine.js';
import { notify } from './push.js';

/** A child is reminded to be weighed and measured this many days after the last time (the dose guide goes by weight). */
const WEIGH_EVERY_DAYS = 30;

const firstName = (name: string) => name.replace(/\s*\(.*\)$/, '').trim();

const WORDS = {
  en: {
    ill: (who: string, title: string, day: number) => `🤒 ${who}: ${title}, day ${day}`,
    temp: (c: string, time: string) => `last ${c} °C at ${time}`,
    next: (drug: string, time: string) => `${drug} from ${time}`,
    okNow: (drug: string) => `${drug} OK now`,
    weigh: (who: string, days: number | null) =>
      days == null
        ? `📏 ${who}: no weight yet. Weigh and measure for the dose guide and the growth chart.`
        : `📏 ${who}: last weighed ${days} days ago. Time to weigh and measure.`,
  },
  km: {
    ill: (who: string, title: string, day: number) => `🤒 ${who}៖ ${title} ថ្ងៃទី ${day}`,
    temp: (c: string, time: string) => `ចុងក្រោយ ${c} °C ម៉ោង ${time}`,
    next: (drug: string, time: string) => `${drug} ពី ${time}`,
    okNow: (drug: string) => `${drug} អាចឲ្យឥឡូវ`,
    weigh: (who: string, days: number | null) =>
      days == null ? `📏 ${who}៖ មិនទាន់មានទម្ងន់។ ថ្លឹង និងវាស់ សម្រាប់ការណែនាំដូស និងតារាងលូតលាស់។` : `📏 ${who}៖ ថ្លឹងចុងក្រោយ ${days} ថ្ងៃមុន។ ដល់ពេលថ្លឹង និងវាស់ហើយ។`,
  },
} as const;

/**
 * The family's health for the morning message: each illness going on (its day, the newest temperature, and when each medicine for it
 * may be given next), and each child not weighed for a month. Empty when there is nothing to say. `count` is how many things it says.
 */
export const healthBrief = async (db: Db, now: Date) => {
  const today = dayOf(now);
  const [illnesses, children, weighed] = await Promise.all([
    currentIllnesses(db),
    db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers WHERE role = 'Child' ORDER BY name`),
    db.query<{ child_id: string | null; last: string }>(`SELECT child_id, max(date) AS last FROM growth_records WHERE weightkg > 0 GROUP BY child_id`),
  ]);
  const [courses, logs, checks] = illnesses.length ? await Promise.all([loadCourses(db), loadAllDoses(db), loadSymptoms(db)]) : [[], [], []];
  const names = new Map((await db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers`)).map((c) => [c.id, firstName(c.name)]));
  const lastWeighed = (childId: string) => {
    const own = weighed.find((w) => w.child_id === childId)?.last;
    // A measurement that names no child is the only child's.
    return own ?? (children.length === 1 ? weighed.find((w) => !w.child_id)?.last : undefined);
  };
  const due = children.flatMap((c) => {
    const last = lastWeighed(c.id);
    const days = last ? Math.round((Date.parse(today) - Date.parse(String(last).slice(0, 10))) / 86_400_000) : null;
    return days == null || days >= WEIGH_EVERY_DAYS ? [{ who: firstName(c.name), days }] : [];
  });

  return {
    count: illnesses.length + due.length,
    lines: (lang: Lang): string[] => {
      const w = WORDS[lang];
      const out: string[] = [];
      for (const illness of illnesses) {
        const parts = [w.ill(names.get(illness.memberId) ?? '', illness.title, illnessDay(illness, today))];
        const temp = checks
          .filter((c) => c.illnessId === illness.id && c.celsius != null)
          .sort((a, b) => a.at.localeCompare(b.at))
          .at(-1);
        if (temp) parts.push(w.temp((temp.celsius as number).toFixed(1), clockText(clockOf(new Date(temp.at)), lang)));
        for (const course of courses.filter((c) => c.illnessId === illness.id && !c.stopped))
          for (const drug of course.drugs) {
            if (drug.kind !== 'asNeeded') continue;
            const status = drugStatus(course, drug, course.home ? sameMedicineLogs(course, drug, courses, logs) : logs, now);
            if (status.ended || !status.lastAt) continue;
            parts.push(
              status.okFrom && status.okFrom.getTime() > now.getTime() ? w.next(drug.name, clockText(clockOf(status.okFrom), lang)) : w.okNow(drug.name),
            );
          }
        out.push(parts.join(' · '));
      }
      for (const d of due) out.push(w.weigh(d.who, d.days));
      return out;
    },
  };
};

/**
 * The morning push, to every parent's phone (and the inbox), once a day from 6:30: who is ill and for how long, or else a plain good
 * morning, so the app is opened and the day's health is written down. Telegram has the full morning message.
 */
export const morningPush = async (db: Db, now: Date): Promise<string | null> => {
  const minutes = ((now.getUTCHours() + 7) % 24) * 60 + now.getUTCMinutes();
  if (minutes < 6 * 60 + 30) return null;
  const today = dayOf(now);
  const [illness] = await currentIllnesses(db);
  const name = illness ? ((await db.query<{ name: string }>(`SELECT name FROM caregivers WHERE id = $1`, [illness.memberId]))[0]?.name ?? '') : '';
  const key = `brief:${today}`;
  const id = await notify(db, {
    kind: 'morningBrief',
    params: illness ? { name: firstName(name), title: illness.title, days: illnessDay(illness, today), module: 'Health' } : { module: 'Dashboard' },
    url: illness ? '/health' : '/',
    dedupeKey: key,
    telegram: false,
  });
  return id === null ? null : key;
};
