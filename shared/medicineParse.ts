import { isRealDate } from './dates.js';
import { answeringSlot, type DoseLog, type Drug, dayOf, defaultTimes, doseLogFor, instantAt, type MedCourse, usualAmount } from './medicine.js';

/**
 * Smart fill for a prescription. A pasted summary (the prescription as JSON, a log of doses already given, the spacing rules, a
 * table of planned times) is read into a draft the person checks before anything is saved. Nothing is guessed about a drug: a dose,
 * a number of days or an interval comes from the text, or is left for the person to fill in and flagged. The same draft is what the AI
 * returns for a photo or a prescription typed in words, so there is one review screen for all of them.
 */

export interface PrescriptionDraft {
  patient: { name: string; age: string; gender: string };
  diagnosis: string;
  /** The date on the prescription, or "" when it is not there. */
  prescribedOn: string;
  drugs: Drug[];
  gaps: MedCourse['gaps'];
  /** Doses already given, found in a pasted log. */
  doses: { drugId: string; givenAt: string; dose: string }[];
  warnings: DraftWarning[];
}

/** Something to check on the review screen. `code` is translated there. */
export interface DraftWarning {
  code: 'noDays' | 'noDose' | 'noFrequency' | 'pairGap' | 'logDrug' | 'noDrugs';
  drug?: string;
  other?: string;
  text?: string;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (s: string) => Number(s.replace(',', '.'));

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'drug';

/** "FLUVIR" becomes "Fluvir"; a name that already has lower-case letters is left as it is. */
const niceName = (name: string) => (name && name === name.toUpperCase() ? name.charAt(0) + name.slice(1).toLowerCase() : name);

const HOURS = String.raw`(\d+(?:[.,]\d+)?)(?:\s*(?:to|-|–|—)\s*(\d+(?:[.,]\d+)?))?\s*(?:h|hr|hrs|hour|hours)\b`;

interface Frequency {
  kind: 'scheduled' | 'asNeeded';
  perDay: number | null;
  everyHours: number | null;
  minGapHours: number | null;
  maxPerDay: number | null;
  window: 'morning' | 'afternoon' | 'evening' | 'night' | undefined;
}

/** What a prescription's "Twice daily (every 12 hours)" or "Every 6 to 8 hours as needed (Max 3 doses/day)" means. `type` is its kind of medicine, if it says. */
export const parseFrequency = (frequency: string, type = ''): Frequency => {
  const f = frequency.toLowerCase();
  const asNeeded = /\bas[- ]needed\b|\bprn\b|\bwhen needed\b|\bif needed\b/.test(`${f} ${type.toLowerCase()}`) && !/\bscheduled\b/.test(type.toLowerCase());
  const range = new RegExp(String.raw`every\s+${HOURS}`).exec(f);
  const hours = range ? num(range[1]) : null;

  let perDay: number | null = null;
  const times = /(\d)\s*(?:x|times)\s*(?:a|per|\/)?\s*day/.exec(f);
  if (times) perDay = Number(times[1]);
  else if (/\b(?:twice|two times|bid|b\.i\.d)\b/.test(f)) perDay = 2;
  else if (/\b(?:three times|thrice|tid|t\.i\.d)\b/.test(f)) perDay = 3;
  else if (/\b(?:four times|qid|q\.i\.d)\b/.test(f)) perDay = 4;
  else if (/\b(?:once|one time)\b|\bdaily\b|\bevery day\b|\bat bedtime\b|\bnocte\b/.test(f)) perDay = 1;
  if (!perDay && hours && !asNeeded) perDay = Math.max(1, Math.round(24 / hours));

  const max = /max(?:imum)?\.?\s*(?:of\s*)?(\d+)/.exec(f);
  const window = /\bevening\b/.test(f)
    ? 'evening'
    : /\bmorning\b/.test(f)
      ? 'morning'
      : /\bafternoon\b/.test(f)
        ? 'afternoon'
        : /\bnight\b|\bbedtime\b/.test(f)
          ? 'night'
          : undefined;
  return {
    kind: asNeeded ? 'asNeeded' : 'scheduled',
    perDay: asNeeded ? null : perDay,
    everyHours: asNeeded ? null : (hours ?? (perDay ? 24 / perDay : null)),
    minGapHours: asNeeded ? hours : null,
    maxPerDay: max ? Number(max[1]) : null,
    window,
  };
};

/** "5", "5 days", "1 week", "2 weeks" as a number of days (null when it says nothing usable). */
const parseDays = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 1 ? Math.round(v) : null;
  const m = /(\d+)\s*(day|week|month)?/i.exec(str(v));
  if (!m) return null;
  const n = Number(m[1]) * (/^week/i.test(m[2] ?? '') ? 7 : /^month/i.test(m[2] ?? '') ? 30 : 1);
  return n >= 1 ? n : null;
};

/** The lower number of "6 hours" or "4 to 6 hours". */
const parseHours = (v: unknown): number | null => {
  const m = new RegExp(HOURS, 'i').exec(str(v));
  return m ? num(m[1]) : null;
};

const FIELDS: Record<string, string[]> = {
  medications: ['medications', 'medicines', 'drugs', 'meds'],
  name: ['name', 'drug', 'medicine', 'medication'],
  strength: ['strength', 'form', 'concentration'],
  dose: ['dose', 'dosage', 'amount'],
  frequency: ['frequency', 'schedule', 'how_often'],
  days: ['total_days', 'days', 'duration', 'duration_days'],
  instructions: ['instructions', 'notes', 'directions', 'note'],
  type: ['type', 'category', 'kind'],
  gap: ['min_interval_same_drug', 'min_interval', 'minimum_interval'],
};
const pick = (o: Record<string, unknown>, field: keyof typeof FIELDS): unknown => {
  for (const k of FIELDS[field]) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

/** The first balanced {...} object in a text, parsed (code fences and the words around it are ignored). */
export const extractJson = (text: string): { value: unknown; start: number; end: number } | null => {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try {
          return { value: JSON.parse(text.slice(start, i + 1)), start, end: i + 1 };
        } catch {
          break;
        }
      }
    }
  }
  return null;
};

/** The drug a word in a log or a rule means: by its name or its ingredient, or the start of either. */
export const findDrug = (drugs: readonly Drug[], word: string): Drug | undefined => {
  const w = key(word.replace(/\(.*$/, ''));
  if (w.length < 3) return undefined;
  return (
    drugs.find((d) => key(d.name) === w) ??
    drugs.find((d) => d.generic && key(d.generic) === w) ??
    (w.length >= 4 ? drugs.find((d) => key(d.name).startsWith(w) || w.startsWith(key(d.name))) : undefined)
  );
};

const unique = (base: string, taken: Set<string>) => {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
};

/**
 * The prescription in the JSON shape the summary uses (`patient` and `medications`, with the usual aliases). Returns null when it
 * has no medicines at all.
 */
const draftFromJson = (raw: unknown): PrescriptionDraft | null => {
  if (!raw || typeof raw !== 'object') return null;
  const root = raw as Record<string, unknown>;
  const list = pick(root, 'medications');
  if (!Array.isArray(list) || !list.length) return null;
  const patient = (root.patient && typeof root.patient === 'object' ? root.patient : root) as Record<string, unknown>;
  const warnings: DraftWarning[] = [];
  const taken = new Set<string>();
  const alternates: { drug: string; other: string }[] = [];

  const drugs = list
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
    .map((m): Drug => {
      const full = str(pick(m, 'name'));
      const inBrackets = /\(([^)]+)\)\s*$/.exec(full);
      const name = niceName(full.replace(/\s*\([^)]*\)\s*$/, '').trim()) || 'Medicine';
      const f = parseFrequency(str(pick(m, 'frequency')), str(pick(m, 'type')));
      const days = parseDays(pick(m, 'days'));
      const dose = str(pick(m, 'dose'));
      const instructions = str(pick(m, 'instructions'));
      if (!days) warnings.push({ code: 'noDays', drug: name });
      if (!dose) warnings.push({ code: 'noDose', drug: name });
      if (!str(pick(m, 'frequency'))) warnings.push({ code: 'noFrequency', drug: name });
      const alternate = /alternate\s+with\s+([A-Za-z][\w-]*)/i.exec(instructions);
      if (alternate) alternates.push({ drug: name, other: alternate[1] });
      const fever = /fever\s*(?:>|≥|above|over|higher than)\s*\d+(?:[.,]\d+)?\s*(?:°|º|deg(?:rees)?)?\s*c?/i.exec(instructions);
      return {
        id: unique(slug(name), taken),
        name,
        generic: inBrackets ? inBrackets[1].trim() : null,
        strength: str(pick(m, 'strength')) || null,
        dose: dose || '',
        kind: f.kind,
        times: f.kind === 'scheduled' ? defaultTimes(f.perDay ?? 1, f.window) : [],
        everyHours: f.everyHours,
        minGapHours: parseHours(pick(m, 'gap')) ?? f.minGapHours,
        maxPerDay: f.maxPerDay,
        days: days ?? 5,
        instructions: instructions || null,
        useWhen: f.kind === 'asNeeded' && fever ? fever[0].replace(/\s+/g, ' ').trim() : null,
        withFood: /\b(?:with|after)\s+(?:milk|food|meals?|breakfast|dinner|lunch)\b/i.test(instructions) ? true : null,
      };
    });
  if (!drugs.length) return null;

  // "Alternate with X" says the two are taken in turn but not how far apart: ask, do not guess.
  for (const a of alternates) {
    const other = findDrug(drugs, a.other);
    if (other) warnings.push({ code: 'pairGap', drug: a.drug, other: other.name });
  }
  return {
    patient: { name: str(patient.name), age: str(patient.age), gender: str(patient.gender) },
    diagnosis: str(patient.diagnosis),
    prescribedOn: [str(patient.prescription_date), str(patient.prescribed_on), str(patient.date)].find((d) => isRealDate(d)) ?? '',
    drugs,
    gaps: [],
    doses: [],
    warnings,
  };
};

// ---------- the rest of a pasted summary ----------

/** "Between any two Pediaprofen doses: Minimum 6 hours" and "Between alternating A and B: Minimum 3 hours apart". */
const applySpacingRules = (draft: PrescriptionDraft, text: string): void => {
  for (const m of text.matchAll(new RegExp(String.raw`between\s+any\s+two\s+([A-Za-z][\w-]*)\s+doses?[^.\n]*?(?:min(?:imum)?|at least)\s+${HOURS}`, 'gi'))) {
    const drug = findDrug(draft.drugs, m[1]);
    if (drug) drug.minGapHours = num(m[2]);
  }
  for (const m of text.matchAll(
    new RegExp(String.raw`between\s+(?:the\s+)?(?:alternating\s+)?([A-Za-z][\w-]*)\s+and\s+([A-Za-z][\w-]*)[^.\n]*?(?:min(?:imum)?|at least)\s+${HOURS}`, 'gi'),
  )) {
    const a = findDrug(draft.drugs, m[1]);
    const b = findDrug(draft.drugs, m[2]);
    if (!a || !b || a.id === b.id) continue;
    const hours = num(m[3]);
    draft.gaps = [...draft.gaps.filter((g) => !((g.a === a.id && g.b === b.id) || (g.a === b.id && g.b === a.id))), { a: a.id, b: b.id, hours }];
    draft.warnings = draft.warnings.filter(
      (w) => !(w.code === 'pairGap' && [a.name, b.name].includes(w.drug ?? '') && [a.name, b.name].includes(w.other ?? '')),
    );
  }
};

const MERIDIEM_TIME = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?/i;

/** "7:30 AM" as minutes after midnight, or null. */
const minutesOf12 = (s: string): number | null => {
  const m = MERIDIEM_TIME.exec(s);
  if (!m) return null;
  const h = Number(m[1]) % 12;
  return (h + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2] ?? 0);
};
const toClock = (mins: number) => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/**
 * A table of planned times ("| 07:00 AM – 08:00 AM | FLUVIR (1.0 mL) | Scheduled |") sets the clock times of a scheduled drug: the middle of
 * each window. It is used only when it lists as many times as the drug is given a day.
 */
const applyTimesTable = (draft: PrescriptionDraft, text: string): void => {
  const found = new Map<string, number[]>();
  for (const line of text.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.trim());
    const [, when, what, kind] = cells;
    if (!what || !/scheduled/i.test(kind ?? '')) continue;
    const range = /(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s*[–—-]\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)/i.exec(when ?? '');
    const single = minutesOf12(when ?? '');
    const from = range ? minutesOf12(range[1]) : single;
    const to = range ? minutesOf12(range[2]) : single;
    const drug = findDrug(draft.drugs, what);
    if (!drug || from === null || to === null) continue;
    const mid = Math.round((from + (to >= from ? to : to + 1440)) / 2 / 5) * 5;
    found.set(drug.id, [...(found.get(drug.id) ?? []), mid % 1440]);
  }
  for (const [id, mins] of found) {
    const drug = draft.drugs.find((d) => d.id === id);
    if (drug && drug.kind === 'scheduled' && mins.length === drug.times.length) drug.times = [...new Set(mins.sort((a, b) => a - b).map(toClock))];
  }
};

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "November 2, 2026", "2 November 2026" or "2026-11-02" as a date. */
export const parseLongDate = (s: string): string | null => {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso && isRealDate(iso[0])) return iso[0];
  const a = /([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(s);
  const b = /(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/.exec(s);
  const [mon, day, year] = a ? [a[1], a[2], a[3]] : b ? [b[2], b[1], b[3]] : [];
  const month = mon ? MONTHS.findIndex((n) => n.startsWith(mon.toLowerCase().slice(0, 3))) : -1;
  if (month < 0 || !day || !year) return null;
  const out = `${year}-${String(month + 1).padStart(2, '0')}-${String(Number(day)).padStart(2, '0')}`;
  return isRealDate(out) ? out : null;
};

const LOG_LINE = /^\s*[*•·\-–]?\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\.?\s*[:\-–—]\s*(.+?)\s*$/i;
const LOG_LINE_24H = /^\s*[*•·\-–]?\s*([01]?\d|2[0-3]):([0-5]\d)\s*()[:\-–—]\s*(.+?)\s*$/;

/**
 * Doses already given, from lines like "3:00 PM: Fluvir (1.0 mL)" or "5:00 PM: Pediaprofen (2.5 mL) + Pediarius (2.0 mL)". The day is
 * the one in a heading such as "Medication Log (November 2, 2026)", or `fallbackDay`. Lines that name no drug of the prescription are
 * reported, not guessed at.
 */
export const parseDoseLog = (
  text: string,
  drugs: readonly Drug[],
  fallbackDay: string,
): { doses: PrescriptionDraft['doses']; unknown: string[]; day: string } => {
  const lines = text.split('\n');
  const heading = lines.findIndex((l) => /medication\s+log|dose\s+log|given\s+so\s+far/i.test(l));
  const day = (heading >= 0 ? parseLongDate(lines[heading]) : null) ?? fallbackDay;
  const doses: PrescriptionDraft['doses'] = [];
  const unknown: string[] = [];
  const start = heading >= 0 ? heading + 1 : 0;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      if (heading >= 0 && doses.length + unknown.length) break;
      continue;
    }
    if (line.trim().startsWith('|')) continue;
    const m = LOG_LINE.exec(line) ?? LOG_LINE_24H.exec(line);
    if (!m) {
      if (heading >= 0 && doses.length + unknown.length) break;
      continue;
    }
    const hour = m[3] ? (Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0) : Number(m[1]);
    const at = instantAt(day, `${String(hour).padStart(2, '0')}:${m[2] ?? '00'}`);
    for (const part of m[4].split(/\s*(?:\+|&|;|\band\b)\s*/i)) {
      const drug = findDrug(drugs, part);
      if (!drug) {
        if (part.trim() && heading >= 0) unknown.push(part.trim());
        continue;
      }
      const given = /\(([^)]+)\)/.exec(part)?.[1]?.trim() ?? '';
      // The usual dose is not repeated on every entry.
      const usual = given && drug.dose.toLowerCase().includes(given.toLowerCase());
      doses.push({ drugId: drug.id, givenAt: at.toISOString(), dose: given && !usual ? given : '' });
    }
  }
  return { doses, unknown, day };
};

/**
 * Reads a pasted summary: the JSON prescription, then (anywhere around it) the spacing rules, a table of planned times and a log of
 * doses already given. Returns null when there is no prescription JSON in it (then the AI reads it, if there is one).
 */
export const parsePrescriptionText = (text: string, today: string): PrescriptionDraft | null => {
  const found = extractJson(text);
  const draft = found ? draftFromJson(found.value) : null;
  if (!found || !draft) return null;
  const rest = `${text.slice(0, found.start)}\n${text.slice(found.end)}`;
  applySpacingRules(draft, rest);
  applyTimesTable(draft, rest);
  const log = parseDoseLog(rest, draft.drugs, draft.prescribedOn || today);
  draft.doses = log.doses;
  for (const u of log.unknown) draft.warnings.push({ code: 'logDrug', text: u });
  return draft;
};

/** The same draft from what the AI read (a photo or words): the JSON shape the summary uses. */
export const draftFromAi = (raw: unknown, today: string): PrescriptionDraft | null => {
  const draft = draftFromJson(raw);
  if (draft && !draft.prescribedOn) draft.prescribedOn = today;
  return draft;
};

// ---------- who it is for ----------

/** "1Y 6M", "18 months", "2 years" as months (null when it cannot be read). */
export const ageInMonths = (age: string): number | null => {
  const y = /(\d+(?:\.\d+)?)\s*(?:y|yr|yrs|year|years)/i.exec(age);
  const m = /(\d+)\s*(?:m|mo|mos|month|months)\b/i.exec(age);
  if (!y && !m) return null;
  return Math.round(Number(y?.[1] ?? 0) * 12 + Number(m?.[1] ?? 0));
};

const tokens = (name: string) =>
  name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .split(/[^a-zក-៿]+/)
    .filter(Boolean);

/** The family member a prescription is for, by name (and by age when two names fit). Null when none fits well. */
export const matchMember = (
  patient: { name: string; age?: string },
  members: readonly { id: string; name: string; dateOfBirth?: string | null }[],
  on: string,
): string | null => {
  const want = tokens(patient.name);
  if (!want.length) return null;
  const scored = members
    .map((m) => {
      const have = tokens(m.name);
      const shared = have.filter((t) => want.includes(t)).length;
      return { m, score: have.length ? (2 * shared) / (have.length + want.length) : 0 };
    })
    .filter((s) => s.score >= 0.5)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const close = scored.filter((s) => s.score >= scored[0].score - 0.1);
  if (close.length === 1) return close[0].m.id;
  const months = ageInMonths(patient.age ?? '');
  if (months === null) return close[0].m.id;
  const onDay = instantAt(on, '12:00');
  const age = (dob?: string | null) =>
    dob && isRealDate(dob) ? Math.round((onDay.getTime() - instantAt(dob, '12:00').getTime()) / (30.44 * 86_400_000)) : null;
  return [...close].sort((a, b) => Math.abs((age(a.m.dateOfBirth) ?? 9999) - months) - Math.abs((age(b.m.dateOfBirth) ?? 9999) - months))[0].m.id;
};

// ---------- from a draft to records ----------

/** The course a checked draft becomes: the drugs tidied the way the review form tidies them. Not yet validated (medCourseSchema does that). */
export const courseFromDraft = (
  draft: PrescriptionDraft,
  opts: { id: string; memberId: string; today: string; illnessId?: string | null; startOn?: string },
): MedCourse => {
  const prescribedOn = draft.prescribedOn || opts.today;
  return {
    id: opts.id,
    memberId: opts.memberId,
    patientName: draft.patient.name.trim() || null,
    diagnosis: draft.diagnosis.trim() || null,
    prescribedOn,
    startOn: opts.startOn ?? prescribedOn,
    prescriber: null,
    notes: null,
    drugs: draft.drugs.map((d) => ({
      ...d,
      name: d.name.trim(),
      dose: d.dose.trim(),
      times: d.kind === 'scheduled' ? [...new Set(d.times)].sort() : [],
      generic: d.generic?.trim() || null,
      strength: d.strength?.trim() || null,
      instructions: d.instructions?.trim() || null,
      useWhen: d.kind === 'asNeeded' ? d.useWhen?.trim() || null : null,
      everyHours: d.kind === 'scheduled' ? d.everyHours : null,
    })),
    gaps: draft.gaps.map((g) => ({ a: g.a, b: g.b, hours: g.hours })),
    stopped: null,
    illnessId: opts.illnessId ?? null,
  };
};

/**
 * The doses a pasted log says were already given, written down in order, each matched to the planned time it answers. A dose whose
 * amount the log leaves out (the usual one is not repeated) takes the prescription's amount, or, when that is "as directed by weight",
 * the amount of the dose of that medicine written just before it.
 */
export const logsFromDraft = (course: MedCourse, doses: PrescriptionDraft['doses'], by: string, makeId: () => string): DoseLog[] => {
  const written: DoseLog[] = [];
  for (const d of [...doses].sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt))) {
    const drug = course.drugs.find((x) => x.id === d.drugId);
    if (!drug) continue;
    const at = new Date(d.givenAt);
    const amount = d.dose || usualAmount(drug, written);
    written.push(doseLogFor(course, drug, at, { id: makeId(), by, slot: answeringSlot(course, drug, written, at), ...(amount ? { dose: amount } : {}) }));
  }
  return written;
};

// ---------- a time typed in a message ----------

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
const westernDigits = (s: string): string => s.replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)));

const shiftDay = (day: string, by: number): string => dayOf(new Date(instantAt(day, '12:00').getTime() + by * 86_400_000));

const MERIDIEM = String.raw`(a\.?m\.?|p\.?m\.?|ព្រឹក|រសៀល|ល្ងាច|យប់)`;
const WITH_MINUTES = new RegExp(String.raw`(\d{1,2})\s*[:.h]\s*(\d{2})\s*${MERIDIEM}?`, 'i');
const COMPACT_WORD = new RegExp(String.raw`\b(\d{1,2})(\d{2})\s*${MERIDIEM}`, 'i');
const HOUR_ONLY = new RegExp(String.raw`(\d{1,2})\s*${MERIDIEM}`, 'i');
const COMPACT = /\b(\d{1,2})(\d{2})\b/;

/** The 24-hour hour for a clock hour and the word after it ("pm", "ល្ងាច"). A word that says nothing leaves the hour as typed. */
const hourOf = (h: number, word: string | undefined): number => {
  const w = (word ?? '').toLowerCase().replace(/\./g, '');
  if (!w) return h;
  if (w === 'am' || w === 'ព្រឹក') return h % 12;
  if (w === 'យប់') return h === 12 ? 0 : h <= 5 ? h : (h % 12) + 12;
  return (h % 12) + 12;
};

/**
 * A day and time typed in a message: "7:30", "7:30 PM", "19:30", "730pm", "ម៉ោង ៧:៣០ ល្ងាច", with an optional day ("yesterday 9 PM",
 * "2 Nov 21:00", "2026-11-02 21:00", "ម្សិលមិញ"). With no day given it is `opts.day` when that is set (changing a dose keeps its day),
 * otherwise today, or yesterday when that time has not come yet today (9 PM typed at 2 AM was last night). Null when no time can be read.
 */
export const parseWhen = (input: string, opts: { now: Date; day?: string }): { day: string; time: string } | null => {
  let s = westernDigits(input).toLowerCase();
  const today = dayOf(opts.now);
  let day: string | null = null;

  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso && isRealDate(iso[0])) {
    day = iso[0];
    s = s.replace(iso[0], ' ');
  }
  const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b/.exec(s);
  const md = /\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(s);
  const named = dm ? [dm[2], dm[1], dm[0]] : md ? [md[1], md[2], md[0]] : null;
  const month = named ? MONTHS.findIndex((n) => n.startsWith(named[0].slice(0, 3))) : -1;
  if (!day && named && month >= 0) {
    const year = Number(today.slice(0, 4));
    const candidate = `${year}-${String(month + 1).padStart(2, '0')}-${String(Number(named[1])).padStart(2, '0')}`;
    if (isRealDate(candidate)) {
      day = candidate > shiftDay(today, 1) ? `${year - 1}${candidate.slice(4)}` : candidate;
      s = s.replace(named[2], ' ');
    }
  }
  if (!day && /yesterday|ម្សិល/.test(s)) day = shiftDay(today, -1);
  else if (!day && /today|ថ្ងៃនេះ/.test(s)) day = today;

  const t = WITH_MINUTES.exec(s) ?? COMPACT_WORD.exec(s);
  const h = HOUR_ONLY.exec(s);
  const c = COMPACT.exec(s);
  const parts = t
    ? { h: Number(t[1]), m: Number(t[2]), word: t[3] }
    : h
      ? { h: Number(h[1]), m: 0, word: h[2] }
      : c
        ? { h: Number(c[1]), m: Number(c[2]), word: undefined }
        : null;
  if (!parts || parts.m > 59 || parts.h > 23 || (parts.word && parts.h > 12)) return null;
  const hour = hourOf(parts.h, parts.word);
  const time = `${String(hour).padStart(2, '0')}:${String(parts.m).padStart(2, '0')}`;
  if (day) return { day, time };
  if (opts.day) return { day: opts.day, time };
  return { day: instantAt(today, time).getTime() > opts.now.getTime() + 5 * 60_000 ? shiftDay(today, -1) : today, time };
};
