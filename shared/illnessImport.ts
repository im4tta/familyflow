import { isRealDate } from './dates.js';
import { planQuickGive, SYMPTOM_WORDS, type Symptom, type SymptomLog, sameMedicine, sameMedicineLogs, symptomLogSchema } from './illness.js';
import { type DoseLog, dayOf, giveBlocks, instantAt, type MedCourse, tidyAmount } from './medicine.js';
import { extractJson } from './medicineParse.js';

/**
 * A log of an illness kept somewhere else (a note, a chat with an assistant) pasted in as JSON, read into entries the family checks
 * before anything is saved. Each entry can hold a temperature, symptoms, a note and a medicine given; the app works the spacing out
 * itself, so a pasted "next safe dose" is not kept. Pasting the same log again later, with more entries, only adds the new ones.
 *
 * The shape read is loose on purpose: `{ logs: [...] }` (or `entries`, `log`, `records`), or a bare list; each entry has `date`
 * (YYYY-MM-DD), `time` (HH:MM, or null when it was not noted), `temperature_c`, `medication`, `dose`, `symptoms` (a list or a line)
 * and `notes`. `patient.weight_kg` and `dosing_status.precautions` are read too.
 */

export interface ImportEntry {
  day: string;
  /** HH:MM; noon when the log did not say (`timeKnown` false). */
  time: string;
  timeKnown: boolean;
  celsius: number | null;
  symptoms: Symptom[];
  /** The note, with the symptoms that are not on the app's list ("preferring milk") and a temperature range in front of it. */
  note: string | null;
  medicine: string | null;
  generic: string | null;
  amount: string | null;
}

export interface IllnessImport {
  entries: ImportEntry[];
  weightKg: number | null;
  ageMonths: number | null;
  /** Things to keep in mind for this illness ("Avoid ibuprofen until dengue is ruled out"). */
  precautions: string[];
  /** Entries left out because their day could not be read. */
  unreadable: number;
}

const ENTRY_LISTS = ['logs', 'entries', 'log', 'records', 'events', 'timeline'];
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const pick = (o: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return undefined;
};
const num = (v: unknown): number | null => {
  const n =
    typeof v === 'number'
      ? v
      : Number(
          str(v)
            .replace(',', '.')
            .replace(/[^\d.]/g, ''),
        );
  return str(v) && Number.isFinite(n) ? n : null;
};

/** "13:05", "1:30", "1:30 PM", "0130" as HH:MM; null when it is not a time. */
const readTime = (v: unknown): string | null => {
  const s = str(v).toLowerCase();
  const m = /^(\d{1,2})(?::|\.|h)?(\d{2})?\s*(am|pm)?$/.exec(s.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

/** A medicine as the log names it: "Pediacetamol (Paracetamol)" is Pediacetamol, whose ingredient is paracetamol. */
const readMedicine = (v: unknown): { name: string; generic: string | null } | null => {
  const s = str(v);
  if (!s || /^(none|no|null|-|—)$/i.test(s)) return null;
  const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(s);
  return m?.[1] ? { name: m[1].trim().slice(0, 80), generic: m[2].trim().slice(0, 80) } : { name: s.slice(0, 80), generic: null };
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Reads a pasted log. Null when there is no list of entries in it at all. */
export const parseIllnessImport = (text: string): IllnessImport | null => {
  let root: unknown;
  try {
    root = JSON.parse(text.trim());
  } catch {
    root = extractJson(text)?.value;
  }
  if (root == null) return null;
  const obj = (Array.isArray(root) ? {} : root) as Record<string, unknown>;
  const list = Array.isArray(root) ? root : ENTRY_LISTS.map((k) => obj[k]).find(Array.isArray);
  if (!Array.isArray(list)) return null;

  const patient = (obj.patient ?? obj.child ?? {}) as Record<string, unknown>;
  const status = (obj.dosing_status ?? obj.dosingStatus ?? {}) as Record<string, unknown>;
  const precautions = [pick(status, ['precautions', 'precaution', 'warnings']), pick(obj, ['precautions', 'warnings'])]
    .flatMap((p) => (Array.isArray(p) ? p.map(str) : [str(p)]))
    .filter(Boolean);

  const entries: ImportEntry[] = [];
  let unreadable = 0;
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const e = raw as Record<string, unknown>;
    const day = str(pick(e, ['date', 'day'])).slice(0, 10);
    if (!isRealDate(day)) {
      unreadable++;
      continue;
    }
    const time = readTime(pick(e, ['time', 'at', 'clock']));
    const c = num(pick(e, ['temperature_c', 'temp_c', 'temperature', 'temp', 'celsius']));
    const celsius = c != null && c >= 33 && c <= 44 ? Math.round(c * 10) / 10 : null;
    const said = pick(e, ['symptoms', 'symptom']);
    const phrases = (Array.isArray(said) ? said.map(str) : str(said).split(/[,;]/)).map((p) => p.trim()).filter(Boolean);
    const symptoms: Symptom[] = [];
    const others: string[] = [];
    for (const phrase of phrases) {
      const found = (Object.keys(SYMPTOM_WORDS) as Symptom[]).filter((s) => SYMPTOM_WORDS[s].test(phrase.toLowerCase()));
      if (found.length) for (const f of found) if (!symptoms.includes(f)) symptoms.push(f);
      // A phrase that says more than its symptom ("hot head") is kept in the note too, unless it is just the symptom's name.
      if (!found.length || !/^(fever|cough|runny nose|sore throat|vomiting|diarrh(o)?ea|rash|ear pain|headache|tired|not eating)$/i.test(phrase))
        others.push(phrase);
    }
    const range = str(pick(e, ['temperature_range_c', 'temp_range', 'temperature_range']));
    const note = [
      range ? `${range.replace(/-/g, '–')} °C` : '',
      others.length ? capital(others.join(', ')) : '',
      str(pick(e, ['notes', 'note', 'comment'])),
      time ? '' : 'Time not noted',
    ]
      .filter(Boolean)
      .join('. ')
      .slice(0, 300);
    const medicine = readMedicine(pick(e, ['medication', 'medicine', 'drug', 'med']));
    const amount = str(pick(e, ['dose', 'amount', 'dosage']));
    entries.push({
      day,
      time: time ?? '12:00',
      timeKnown: !!time,
      celsius,
      symptoms,
      note: note || null,
      medicine: medicine?.name ?? null,
      generic: medicine?.generic ?? null,
      amount: medicine && amount ? tidyAmount(amount).slice(0, 160) : null,
    });
  }
  entries.sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
  const weight = num(pick(patient, ['weight_kg', 'weightKg', 'weight']));
  const age = num(pick(patient, ['age_months', 'ageMonths']));
  return {
    entries,
    weightKg: weight != null && weight > 0 && weight < 200 ? weight : null,
    ageMonths: age != null && age >= 0 && age < 300 ? age : null,
    precautions: [...new Set(precautions)],
    unreadable,
  };
};

type RowState = 'new' | 'saved';

/** One entry as it will be saved, for the preview. */
interface ImportRow {
  entry: ImportEntry;
  at: Date;
  /** The temperature or symptoms: new, already saved, or none in this entry. */
  check: RowState | null;
  /** The medicine given: new, already saved, or none. */
  dose: RowState | null;
  /** The dose came sooner than its spacing allows, as the app sees it (shown, never stops a dose that was given). */
  warning: boolean;
  /** The id of the new dose, when there is one. */
  logId: string | null;
}

interface ImportPlan {
  rows: ImportRow[];
  /** The medicine lists to save (made or changed), the doses and the temperatures to add. */
  courses: MedCourse[];
  doses: DoseLog[];
  checks: SymptomLog[];
}

/**
 * What saving a pasted log would add for one person and illness: a temperature or symptom entry and a dose for each entry, except
 * what is already saved (the same time and temperature, or the same medicine at the same time), so pasting a longer version of the
 * same log only adds what is new. Medicine goes where it would from the Give sheet (a prescription still going for it, or else the
 * illness's home medicine), with the bottle's strength given for each medicine.
 */
export const planImport = (
  draft: IllnessImport,
  opts: {
    memberId: string;
    illnessId: string;
    illnessTitle: string;
    by: string;
    courses: readonly MedCourse[];
    logs: readonly DoseLog[];
    checks: readonly SymptomLog[];
    /** The strength of each medicine's bottle, by the name in the log. */
    strengths: Record<string, string>;
    makeId: () => string;
  },
): ImportPlan => {
  let courses = [...opts.courses];
  const logs = [...opts.logs];
  const changed = new Map<string, MedCourse>();
  const doses: DoseLog[] = [];
  const checks: SymptomLog[] = [];
  const rows: ImportRow[] = [];
  const byId = () => new Map(opts.courses.map((c) => [c.id, c]));

  // What is already saved is matched one entry to one record, so two entries alike (two untimed doses on one day) are both kept,
  // and the same log pasted again matches each of them to its own saved copy.
  const claimedChecks = new Set<string>();
  const claimedDoses = new Set<string>();
  const original = byId();
  for (const entry of draft.entries) {
    const at = instantAt(entry.day, entry.time);
    let check: RowState | null = null;
    if (entry.celsius != null || entry.symptoms.length || entry.note) {
      const saved = opts.checks.find(
        (c) => !claimedChecks.has(c.id) && c.memberId === opts.memberId && Date.parse(c.at) === at.getTime() && (c.celsius ?? null) === entry.celsius,
      );
      if (saved) {
        claimedChecks.add(saved.id);
        check = 'saved';
      } else {
        const log: SymptomLog = {
          id: opts.makeId(),
          memberId: opts.memberId,
          illnessId: opts.illnessId,
          at: at.toISOString(),
          day: dayOf(at),
          celsius: entry.celsius,
          symptoms: entry.symptoms,
          note: entry.note,
          by: opts.by,
        };
        if (symptomLogSchema.safeParse(log).success) {
          checks.push(log);
          check = 'new';
        }
      }
    }

    let dose: RowState | null = null;
    let logId: string | null = null;
    let warning = false;
    if (entry.medicine) {
      const saved = opts.logs.find((l) => {
        const c = original.get(l.courseId);
        const d = c?.drugs.find((x) => x.id === l.drugId);
        return (
          !claimedDoses.has(l.id) &&
          !!d &&
          c?.memberId === opts.memberId &&
          Date.parse(l.givenAt) === at.getTime() &&
          (sameMedicine(d, entry.medicine as string) || (!!entry.generic && sameMedicine(d, entry.generic)))
        );
      });
      if (saved) {
        claimedDoses.add(saved.id);
        dose = 'saved';
      } else {
        const plan = planQuickGive(
          {
            memberId: opts.memberId,
            illnessId: opts.illnessId,
            illnessTitle: opts.illnessTitle,
            name: entry.medicine,
            generic: entry.generic,
            amount: entry.amount ?? '',
            strength: opts.strengths[entry.medicine]?.trim() || null,
            at,
            by: opts.by,
            note: check ? null : entry.note,
          },
          courses,
          opts.makeId,
          logs,
        );
        if (plan.changed) {
          courses = courses.some((c) => c.id === plan.course.id) ? courses.map((c) => (c.id === plan.course.id ? plan.course : c)) : [...courses, plan.course];
          changed.set(plan.course.id, plan.course);
        }
        // Too soon for the spacing rules, judged as the Give sheet does: home medicine against every dose of it this person had.
        const seen = plan.course.home ? sameMedicineLogs(plan.course, plan.drug, courses, logs) : logs.filter((l) => l.courseId === plan.course.id);
        warning = giveBlocks(plan.course, plan.drug, seen, at).some((b) => b.kind !== 'ended');
        logs.push(plan.log);
        doses.push(plan.log);
        dose = 'new';
        logId = plan.log.id;
      }
    }
    rows.push({ entry, at, check, dose, warning, logId });
  }

  return { rows, courses: [...changed.values()], doses, checks };
};
