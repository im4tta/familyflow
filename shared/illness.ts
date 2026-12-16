import { z } from 'zod';
import { isRealDate } from './dates.js';
import { answeringSlot, type DoseLog, type Drug, dayOf, doseLogFor, drugEnded, type MedCourse } from './medicine.js';
import { guideFor } from './medicineGuide.js';
import { parseWhen } from './medicineParse.js';

/**
 * Being ill, day by day: the temperature and symptoms written down while someone is sick, and medicine given at home without a
 * prescription. An illness itself is a Health record (type "Illness"); a temperature or a dose points at it. Home medicine is kept as
 * a "home" medicine course for the illness, so its doses follow the same spacing rules, history and reminders as a prescription's,
 * with the spacing taken from the children's dose guide (shared/medicineGuide.ts) where the medicine is one it knows.
 */

const id = z.string().min(1).max(80);

export const SYMPTOMS = ['fever', 'cough', 'runnyNose', 'soreThroat', 'vomiting', 'diarrhea', 'rash', 'earPain', 'headache', 'tired', 'notEating'] as const;
export type Symptom = (typeof SYMPTOMS)[number];

export const symptomLogSchema = z
  .object({
    id,
    memberId: id,
    /** The illness in Health it belongs to. */
    illnessId: id.nullish(),
    /** When it was taken (an instant), and its Phnom Penh day. */
    at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Use a real time'),
    day: z.string().refine(isRealDate, 'Use a real date (YYYY-MM-DD)'),
    /** The temperature in °C. */
    celsius: z.number().min(33).max(44).nullish(),
    symptoms: z.array(z.enum(SYMPTOMS)).max(SYMPTOMS.length),
    note: z.string().trim().max(300).nullish(),
    by: z.string().max(80).nullish(),
    /** Asked "was medicine given for this temperature?" and answered no: not asked again. */
    noMedicine: z.boolean().nullish(),
  })
  .refine((l) => dayOf(new Date(l.at)) === l.day, { message: 'The day does not match the time', path: ['day'] })
  .refine((l) => l.celsius != null || l.symptoms.length > 0 || !!l.note?.trim(), { message: 'Write down a temperature, a symptom or a note' });

export type SymptomLog = z.infer<typeof symptomLogSchema>;

/** A Health illness record, as much of it as this needs. */
export interface IllnessRecord {
  id: string;
  type: string;
  title: string;
  date: string;
  endDate?: string;
  status?: string;
  memberId?: string;
}

export const isCurrentIllness = (r: Pick<IllnessRecord, 'type' | 'status'>): boolean =>
  r.type === 'Illness' && (r.status === 'Active' || r.status === 'Recovering');

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** Whether a medicine on a course is the one called `name` (its name or its generic name, ignoring case). */
export const sameMedicine = (drug: Pick<Drug, 'name' | 'generic'>, name: string): boolean =>
  !!norm(name) && (norm(drug.name) === norm(name) || norm(drug.generic) === norm(name));

/** A medicine the family has given before, newest first: what to offer first when they give one again. */
interface KnownMedicine {
  name: string;
  /** The amount given last time, and what the bottle contains. */
  amount: string;
  strength: string | null;
  lastAt: string | null;
  /** Given to this person before (as opposed to someone else in the family). */
  mine: boolean;
}

/**
 * The medicines given before, to offer when giving one again: this person's own first (newest first), then the rest of the family's,
 * each with the amount and bottle used last time. A medicine on a prescription that was never given is included too, after those.
 */
export const knownMedicines = (courses: readonly MedCourse[], logs: readonly DoseLog[], memberId: string | null): KnownMedicine[] => {
  const byId = new Map(courses.map((c) => [c.id, c]));
  const out = new Map<string, KnownMedicine>();
  const given = [...logs].filter((l) => !l.skipped).sort((a, b) => Date.parse(b.givenAt) - Date.parse(a.givenAt));
  for (const pass of [true, false]) {
    for (const log of given) {
      const course = byId.get(log.courseId);
      const drug = course?.drugs.find((d) => d.id === log.drugId);
      if (!course || !drug || (course.memberId === memberId) !== pass) continue;
      const key = norm(drug.name);
      if (out.has(key)) continue;
      out.set(key, { name: drug.name, amount: log.dose || drug.dose, strength: drug.strength ?? null, lastAt: log.givenAt, mine: pass });
    }
  }
  for (const course of courses)
    for (const drug of course.drugs)
      if (!out.has(norm(drug.name)))
        out.set(norm(drug.name), { name: drug.name, amount: drug.dose, strength: drug.strength ?? null, lastAt: null, mine: course.memberId === memberId });
  return [...out.values()];
};

// ---------- giving home medicine ----------

export interface QuickGive {
  memberId: string;
  /** The illness it is for (an existing record's id). */
  illnessId: string;
  illnessTitle: string;
  name: string;
  /** The active ingredient, when it is known ("Paracetamol" for "Pediacetamol"). */
  generic?: string | null;
  amount: string;
  strength: string | null;
  at: Date;
  by: string;
  note?: string | null;
}

/**
 * Where a dose given from the quick sheet is written: on a prescription of this person that has the medicine and is still going for
 * it (the doctor's plan wins; a prescription that ran its course weeks ago does not), or else on the illness's home-medicine course,
 * which is made, or given the medicine, or made to last until today, as needed. `logs` are the doses given so far, to tell whether a
 * prescription is still going. Returns the course to save (when it changed) and the dose.
 */
export const planQuickGive = (
  input: QuickGive,
  courses: readonly MedCourse[],
  makeId: () => string,
  logs: readonly DoseLog[] = [],
): { course: MedCourse; changed: boolean; drug: Drug; log: DoseLog } => {
  const isIt = (d: Pick<Drug, 'name' | 'generic'>) => sameMedicine(d, input.name) || (!!input.generic?.trim() && sameMedicine(d, input.generic));
  const day = dayOf(input.at);
  const amount = input.amount.trim();
  const log = (course: MedCourse, drug: Drug) =>
    doseLogFor(course, drug, input.at, {
      id: makeId(),
      by: input.by,
      // A dose of a prescribed medicine answers its planned time, so that time's reminder stops.
      ...(!course.home && drug.kind === 'scheduled' ? { slot: answeringSlot(course, drug, logs, input.at) } : {}),
      ...(amount ? { dose: amount } : {}),
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    });

  const going = (c: MedCourse, d: Drug) => isIt(d) && !drugEnded(c, d, logs, input.at);
  const prescribed = courses.find((c) => !c.home && !c.stopped && c.memberId === input.memberId && c.drugs.some((d) => going(c, d)));
  if (prescribed) {
    const drug = prescribed.drugs.find((d) => going(prescribed, d)) as Drug;
    return { course: prescribed, changed: false, drug, log: log(prescribed, drug) };
  }

  const existing = courses.find((c) => c.home && !c.stopped && c.memberId === input.memberId && c.illnessId === input.illnessId);
  let course: MedCourse = existing ?? {
    id: makeId(),
    memberId: input.memberId,
    patientName: null,
    diagnosis: input.illnessTitle.trim().slice(0, 200) || null,
    prescribedOn: day,
    startOn: day,
    prescriber: null,
    notes: null,
    drugs: [],
    gaps: [],
    stopped: null,
    illnessId: input.illnessId,
    home: true,
  };
  let changed = !existing;
  // A dose written down for a day before the course began moves its start back.
  if (day < course.startOn) {
    const later = Math.round((Date.parse(course.startOn) - Date.parse(day)) / 86_400_000);
    course = {
      ...course,
      startOn: day,
      prescribedOn: [day, course.prescribedOn].sort()[0],
      drugs: course.drugs.map((d) => ({ ...d, days: Math.min(365, d.days + later) })),
    };
    changed = true;
  }
  const daysToToday = Math.min(365, Math.round((Date.parse(day) - Date.parse(course.startOn)) / 86_400_000) + 1);
  const guide = guideFor(input.name, input.generic);
  let drug = course.drugs.find(isIt);
  if (!drug) {
    drug = {
      id: makeId(),
      name: input.name.trim().slice(0, 80),
      generic: input.generic?.trim().slice(0, 80) || (guide && guide.name.toLowerCase() !== input.name.trim().toLowerCase() ? guide.name : null),
      strength: input.strength?.trim() || null,
      dose: amount || 'As needed',
      kind: 'asNeeded',
      times: [],
      everyHours: null,
      minGapHours: guide?.minGapHours ?? null,
      maxPerDay: guide?.maxPerDay ?? null,
      days: Math.max(daysToToday, 3),
      instructions: null,
      useWhen: null,
      withFood: null,
    };
    course = { ...course, drugs: [...course.drugs, drug] };
    changed = true;
  } else {
    const next: Drug = {
      ...drug,
      // The amount and bottle used are remembered for next time.
      dose: amount || drug.dose,
      strength: input.strength?.trim() || drug.strength || null,
      // An as-needed medicine is "over" after its days; giving it again keeps it going.
      days: Math.max(drug.days, daysToToday),
    };
    if (next.dose !== drug.dose || next.strength !== drug.strength || next.days !== drug.days) {
      course = { ...course, drugs: course.drugs.map((d) => (d.id === next.id ? next : d)) };
      drug = next;
      changed = true;
    }
  }
  if (course.drugs.length > 12) throw new Error('A home medicine list holds at most 12 medicines');
  return { course, changed, drug, log: log(course, drug) };
};

/**
 * Every dose of the same medicine this person was given, whichever list it was written on (another illness, a brand name for the
 * same drug), seen as doses of `drug` on `course`, together with the course's own doses of its other medicines. A home dose is checked
 * against these, so paracetamol given yesterday evening for a cold still counts when it is given again this morning for a fever.
 */
export const sameMedicineLogs = (course: MedCourse, drug: Drug, courses: readonly MedCourse[], logs: readonly DoseLog[]): DoseLog[] => {
  const guide = guideFor(drug.name, drug.generic);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const out: DoseLog[] = [];
  for (const log of logs) {
    if (log.courseId === course.id && log.drugId !== drug.id) {
      out.push(log);
      continue;
    }
    const c = byId.get(log.courseId);
    const d = c?.drugs.find((x) => x.id === log.drugId);
    if (!c || !d || c.memberId !== course.memberId) continue;
    const same = sameMedicine(d, drug.name) || (!!drug.generic && sameMedicine(d, drug.generic)) || (!!guide && guideFor(d.name, d.generic)?.key === guide.key);
    if (same) out.push(log.courseId === course.id && log.drugId === drug.id ? log : { ...log, courseId: course.id, drugId: drug.id });
  }
  return out;
};

/** The home-medicine courses of an illness that should stop when it is over. */
export const homeCoursesOf = (courses: readonly MedCourse[], illnessId: string): MedCourse[] =>
  courses.filter((c) => c.home && !c.stopped && c.illnessId === illnessId);

/** The day an illness has reached: day 1 is the day it started. */
export const illnessDay = (illness: Pick<IllnessRecord, 'date'>, today: string): number =>
  Math.max(1, Math.round((Date.parse(today) - Date.parse(illness.date)) / 86_400_000) + 1);

/** A name for a new illness from what was written down: "Fever" for a temperature of 38 °C or more, else the first symptom. */
export const illnessTitleFrom = (celsius: number | null | undefined, symptoms: readonly Symptom[]): Symptom | null =>
  celsius != null && celsius >= 38 ? 'fever' : (symptoms[0] ?? (celsius != null && celsius >= 37.5 ? 'fever' : null));

// ---------- typing it in one line ----------

interface QuickEntry {
  medicine: string | null;
  amount: string | null;
  day: string | null;
  time: string | null;
  celsius: number | null;
  symptoms: Symptom[];
}

/** The words that mean each symptom, in English and Khmer (lower case). */
export const SYMPTOM_WORDS: Record<Symptom, RegExp> = {
  fever: /\bfever(?:s|ish)?\b|\bfeverish|\bhot\b|គ្រុន|ក្តៅខ្លួន|ក្ដៅខ្លួន/,
  cough: /\bcough|ក្អក/,
  runnyNose: /runny|\bsnot|stuffy|blocked nose|ហៀរសំបោរ|តឹងច្រមុះ/,
  soreThroat: /sore throat|throat|ឈឺបំពង់ក/,
  vomiting: /vomit|throw(?:ing)? up|threw up|ក្អួត/,
  diarrhea: /diarrh|loose stool|រាគ/,
  rash: /\brash(?:es)?\b|កន្ទួល/,
  earPain: /\bears?\b|\bearache|ear pain|ឈឺត្រចៀក/,
  headache: /headache|ឈឺក្បាល/,
  tired: /\btired\b|sleepy|lethargic|អស់កម្លាំង/,
  notEating: /not eating|won'?t eat|no appetite|(?:poor|reduced|low|less|lost)\s+(?:\w+\s+)?appetite|appetite\s+(?:down|reduced|low)|មិនព្រមញ៉ាំ|មិនញ៉ាំ/,
};

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
const western = (s: string) => s.replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)));

const AMOUNT = /(\d+(?:[.,]\d+)?|½|¼|¾|1\/2|1\/4|3\/4)\s*(ml|mL|cc|mg|drops?|tabs?|tablets?|caplets?|sachets?|spoons?|tsp|ដំណក់|គ្រាប់|ស្លាបព្រា)(?![a-z])/i;
const TEMP = /(?:\b(?:temp(?:erature)?|t)\s*[:=]?\s*)?(3[3-9]|4[0-3])(?:[.,](\d))?\s*(?:°\s*c?|º\s*c?|\bc\b|degrees?)?/i;

/**
 * A dose or a temperature typed (or said) in one line: "paracetamol 5 mL at 8pm, temp 38.6, coughing" fills the medicine, amount,
 * time, temperature and symptoms; whatever the line does not say stays null. `known` are the medicine names to look for first (the
 * family's own); a name the guide knows ("panadol") is found too, and otherwise the words before the amount are taken as the name.
 */
export const parseQuickEntry = (line: string, opts: { now: Date; known: readonly string[] }): QuickEntry => {
  let s = western(line).replace(/\s+/g, ' ').trim();
  const lower = () => s.toLowerCase();
  const out: QuickEntry = { medicine: null, amount: null, day: null, time: null, celsius: null, symptoms: [] };

  const amount = AMOUNT.exec(s);
  if (amount) {
    const unit = amount[2].toLowerCase();
    const n = amount[1].replace(',', '.');
    out.amount = /^(ml|cc)$/.test(unit) ? `${n} mL` : unit === 'mg' ? `${n} mg` : `${n} ${amount[2]}`;
  }

  // A temperature is a number from 33 to 43 that is said to be one (temp, °, C) or has a decimal point; a bare "38" next to a
  // medicine could be anything.
  const tempRe = new RegExp(TEMP.source, 'gi');
  for (const m of s.matchAll(tempRe)) {
    if (amount && m.index !== undefined && m.index >= amount.index && m.index < amount.index + amount[0].length) continue;
    const said = /temp|°|º|\bc\b|degree|^t\s*[:=]?\s*\d/i.test(m[0]) || m[2] !== undefined;
    if (!said) continue;
    out.celsius = Number(`${m[1]}.${m[2] ?? 0}`);
    s = s.replace(m[0], ' ');
    break;
  }
  if (amount) s = s.replace(amount[0], ' ');

  for (const symptom of Object.keys(SYMPTOM_WORDS) as Symptom[]) if (SYMPTOM_WORDS[symptom].test(lower())) out.symptoms.push(symptom);
  if (out.celsius != null && out.celsius >= 38 && !out.symptoms.includes('fever')) out.symptoms.unshift('fever');

  const known = [...opts.known].sort((a, b) => b.length - a.length).find((k) => k.trim() && lower().includes(k.toLowerCase()));
  if (known) out.medicine = known;
  else {
    const guide = guideFor(s);
    if (guide) out.medicine = guide.name;
    else if (amount) {
      // The words just before the amount: "Fluvir 1 mL" → "Fluvir".
      const before = western(line)
        .slice(0, amount.index)
        .replace(/\b(give|gave|given|ឲ្យ|ផ្តល់)\b/gi, '')
        .trim()
        .split(/[,;]/)
        .pop()
        ?.trim();
      if (before && /\p{L}/u.test(before)) out.medicine = before.slice(0, 80);
    }
  }
  if (out.medicine) s = s.replace(new RegExp(out.medicine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');

  const when = /\d|yesterday|today|ម្សិល|ថ្ងៃនេះ/.test(s) ? parseWhen(s, { now: opts.now }) : null;
  if (when) {
    out.day = when.day;
    out.time = when.time;
  }
  return out;
};
