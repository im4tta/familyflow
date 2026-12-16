import { addDays } from './dates.js';
import type { IllnessRecord, Symptom, SymptomLog } from './illness.js';
import { type DoseLog, dayOf, type MedCourse } from './medicine.js';

/**
 * A child's illnesses as a doctor's chart keeps them: each illness (an "episode") with when it began and ended, how many days it
 * lasted, the highest temperature, the symptoms, the medicines given (how many doses, prescribed or given at home), and the doctors
 * and diagnoses of its prescriptions. Searchable by any of those, with the patterns a doctor asks about: how many illnesses lately,
 * which come back, which medicines are used most. Everything comes from what was written down; nothing is guessed.
 */

export interface HistoryIllness extends IllnessRecord {
  notes?: string | null;
  doctorName?: string | null;
}

export interface Episode {
  illness: HistoryIllness;
  start: string;
  /** The last day: when it was marked over, else the last thing written down (or today while it goes on). */
  end: string;
  current: boolean;
  days: number;
  peak: { celsius: number; at: string } | null;
  readings: number;
  symptoms: Symptom[];
  medicines: { name: string; generic: string | null; doses: number; prescribed: boolean }[];
  diagnoses: string[];
  doctors: string[];
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const norm = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const episodes = (input: {
  illnesses: readonly HistoryIllness[];
  courses: readonly MedCourse[];
  logs: readonly DoseLog[];
  checks: readonly SymptomLog[];
  now: Date;
}): Episode[] => {
  const today = dayOf(input.now);
  return input.illnesses
    .filter((i) => i.type === 'Illness')
    .map((illness): Episode => {
      const current = illness.status === 'Active' || illness.status === 'Recovering';
      const checks = input.checks.filter((c) => c.illnessId === illness.id);
      const courses = input.courses.filter((c) => c.illnessId === illness.id);
      const doses = input.logs.filter((l) => !l.skipped && courses.some((c) => c.id === l.courseId));
      const lastEntry = [...checks.map((c) => c.day), ...doses.map((d) => d.day)].sort().at(-1);
      const end = current ? today : illness.endDate || lastEntry || illness.date;
      // Never before it began (an end date typed earlier than the start).
      const last = [illness.date, end].sort()[1];
      const temps = checks.filter((c) => c.celsius != null);
      const top = temps.reduce<SymptomLog | null>((a, b) => (!a || (b.celsius as number) > (a.celsius as number) ? b : a), null);
      const medicines = new Map<string, Episode['medicines'][number]>();
      for (const course of courses)
        for (const drug of course.drugs) {
          const n = doses.filter((d) => d.courseId === course.id && d.drugId === drug.id).length;
          const key = norm(drug.name);
          const had = medicines.get(key);
          medicines.set(key, {
            name: drug.name,
            generic: drug.generic ?? null,
            doses: (had?.doses ?? 0) + n,
            prescribed: (had?.prescribed ?? false) || !course.home,
          });
        }
      return {
        illness,
        start: illness.date,
        end: last,
        current,
        days: daysBetween(illness.date, last) + 1,
        peak: top ? { celsius: top.celsius as number, at: top.at } : null,
        readings: temps.length,
        symptoms: [...new Set(checks.flatMap((c) => c.symptoms))],
        medicines: [...medicines.values()],
        diagnoses: [...new Set(courses.filter((c) => !c.home && c.diagnosis).map((c) => c.diagnosis as string))],
        doctors: [...new Set([illness.doctorName, ...courses.map((c) => c.prescriber)].filter((d): d is string => !!d?.trim()))],
      };
    })
    .sort((a, b) => b.start.localeCompare(a.start) || b.illness.id.localeCompare(a.illness.id));
};

/**
 * The episodes a search means: every word typed must be found in the illness, its notes, diagnoses, doctors, medicines (name or
 * ingredient) or symptoms (`symptomNames` gives their words in the language shown). Accents and case do not matter.
 */
export const searchEpisodes = (all: readonly Episode[], query: string, symptomNames: Partial<Record<Symptom, string>> = {}): Episode[] => {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [...all];
  return all.filter((e) => {
    const text = norm(
      [
        e.illness.title,
        e.illness.notes,
        ...e.diagnoses,
        ...e.doctors,
        ...e.medicines.flatMap((m) => [m.name, m.generic]),
        ...e.symptoms.flatMap((s) => [s, symptomNames[s]]),
        e.start,
      ]
        .filter(Boolean)
        .join(' '),
    );
    return words.every((w) => text.includes(w));
  });
};

/** How often the illnesses come: in the last 3, 6 and 12 months, the ones that come back, and the medicines used most. */
export const patterns = (all: readonly Episode[], now: Date) => {
  const today = dayOf(now);
  const since = (days: number) => all.filter((e) => e.start >= addDays(today, -days)).length;
  const kinds = new Map<string, { title: string; count: number; last: string }>();
  for (const e of all)
    for (const label of new Set([e.illness.title, ...e.diagnoses])) {
      const key = norm(label);
      if (!key) continue;
      const had = kinds.get(key);
      kinds.set(key, { title: had?.title ?? label, count: (had?.count ?? 0) + 1, last: had && had.last > e.start ? had.last : e.start });
    }
  const meds = new Map<string, { name: string; episodes: number; doses: number }>();
  for (const e of all)
    for (const m of e.medicines) {
      const key = norm(m.generic || m.name);
      const had = meds.get(key);
      meds.set(key, { name: had?.name ?? m.name, episodes: (had?.episodes ?? 0) + 1, doses: (had?.doses ?? 0) + m.doses });
    }
  return {
    months3: since(91),
    months6: since(182),
    months12: since(365),
    recurring: [...kinds.values()].filter((k) => k.count >= 2).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)),
    // Only medicines used for more than one illness: what keeps coming back.
    medicines: [...meds.values()]
      .filter((m) => m.episodes >= 2)
      .sort((a, b) => b.episodes - a.episodes || b.doses - a.doses)
      .slice(0, 5),
  };
};

/**
 * Where an illness stands among the ones before it: which illness it is in the last 90 days (3 means the third), the earlier ones in
 * that time, and how many times the same illness (by name or diagnosis) has come before.
 */
export const recurrence = (all: readonly Episode[], episode: Episode) => {
  const from = addDays(episode.start, -90);
  const before = all.filter((e) => e.illness.id !== episode.illness.id && e.start >= from && e.start <= episode.start);
  const labels = new Set([episode.illness.title, ...episode.diagnoses].map(norm).filter(Boolean));
  const same = all.filter(
    (e) => e.illness.id !== episode.illness.id && e.start <= episode.start && [e.illness.title, ...e.diagnoses].some((l) => labels.has(norm(l))),
  );
  return { nth: before.length + 1, previous: before, sameBefore: same.length };
};
