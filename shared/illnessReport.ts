import { type IllnessRecord, illnessDay, type Symptom, type SymptomLog } from './illness.js';
import { clockOf, clockText, type DoseLog, dayOf, type MedCourse } from './medicine.js';

/**
 * The summary of an illness for the doctor: who (age, weight), when it began (and ended), the highest and latest temperature, every
 * medicine with how much and how often, the symptoms, the notes, and everything written down hour by hour, day by day. Worked out
 * once (`illnessSummary`) and written as plain text to share, copy or send by the bot (`illnessReport`), or drawn as a PDF
 * (api/_lib/illnessPdf.ts); in English or Khmer. Only what was written down: nothing is worked out or guessed.
 */

export type ReportLang = 'en' | 'km';
type Lang = ReportLang;

const SYMPTOM: Record<Lang, Record<Symptom, string>> = {
  en: {
    fever: 'Fever',
    cough: 'Cough',
    runnyNose: 'Runny nose',
    soreThroat: 'Sore throat',
    vomiting: 'Vomiting',
    diarrhea: 'Diarrhea',
    rash: 'Rash',
    earPain: 'Ear pain',
    headache: 'Headache',
    tired: 'Tired',
    notEating: 'Not eating',
  },
  km: {
    fever: 'គ្រុនក្តៅ',
    cough: 'ក្អក',
    runnyNose: 'ហៀរសំបោរ',
    soreThroat: 'ឈឺបំពង់ក',
    vomiting: 'ក្អួត',
    diarrhea: 'រាគ',
    rash: 'កន្ទួល',
    earPain: 'ឈឺត្រចៀក',
    headache: 'ឈឺក្បាល',
    tired: 'អស់កម្លាំង',
    notEating: 'មិនព្រមញ៉ាំ',
  },
};

/** The words of the summary, shared by the text and the PDF. */
export const REPORT_WORDS = {
  en: {
    title: 'Illness summary for the doctor',
    patient: 'Patient',
    age: (m: number) => (m < 24 ? `${m} months` : `${Math.floor(m / 12)} years${m % 12 ? ` ${m % 12} months` : ''}`),
    weight: 'Weight',
    illness: 'Illness',
    since: (day: string, n: number) => `since ${day} (day ${n})`,
    lasted: (from: string, to: string, n: number) => `${from} – ${to} (${n} day${n === 1 ? '' : 's'})`,
    temperature: 'Temperature',
    highest: 'Highest',
    latest: 'Latest',
    readings: (n: number) => `${n} reading${n === 1 ? '' : 's'}`,
    noTemp: 'No temperature written down',
    medicine: 'Medicine given',
    noMedicine: 'No medicine given',
    doses: (n: number) => `${n} dose${n === 1 ? '' : 's'}`,
    home: 'at home',
    prescribed: 'prescribed',
    symptoms: 'Symptoms',
    notes: 'Notes',
    dayByDay: 'Day by day',
    made: (day: string) => `Written down in FamilyFlow · ${day}`,
    page: 'Page',
  },
  km: {
    title: 'សង្ខេបជំងឺសម្រាប់គ្រូពេទ្យ',
    patient: 'អ្នកជំងឺ',
    age: (m: number) => (m < 24 ? `${m} ខែ` : `${Math.floor(m / 12)} ឆ្នាំ${m % 12 ? ` ${m % 12} ខែ` : ''}`),
    weight: 'ទម្ងន់',
    illness: 'ជំងឺ',
    since: (day: string, n: number) => `តាំងពី ${day} (ថ្ងៃទី ${n})`,
    lasted: (from: string, to: string, n: number) => `${from} – ${to} (${n} ថ្ងៃ)`,
    temperature: 'សីតុណ្ហភាព',
    highest: 'ខ្ពស់បំផុត',
    latest: 'ចុងក្រោយ',
    readings: (n: number) => `វាស់ ${n} ដង`,
    noTemp: 'មិនបានកត់សីតុណ្ហភាព',
    medicine: 'ថ្នាំដែលបានឲ្យ',
    noMedicine: 'មិនបានឲ្យថ្នាំ',
    doses: (n: number) => `${n} ដង`,
    home: 'ឲ្យនៅផ្ទះ',
    prescribed: 'តាមវេជ្ជបញ្ជា',
    symptoms: 'រោគសញ្ញា',
    notes: 'កំណត់សម្គាល់',
    dayByDay: 'ប្រចាំថ្ងៃ',
    made: (day: string) => `កត់ត្រាក្នុង FamilyFlow · ${day}`,
    page: 'ទំព័រ',
  },
};

const dayText = (lang: Lang, day: string, year = false) =>
  new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'km-KH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'Asia/Phnom_Penh',
  }).format(new Date(`${day}T12:00:00+07:00`));
const timeText = (lang: Lang, at: string) => clockText(clockOf(new Date(at)), lang);

export interface ReportInput {
  lang: Lang;
  illness: Pick<IllnessRecord, 'id' | 'title' | 'date' | 'endDate' | 'status'> & { notes?: string | null };
  /** Who is ill, their age in months and newest weight, when known. */
  who: string;
  ageMonths?: number | null;
  weightKg?: number | null;
  courses: readonly MedCourse[];
  logs: readonly DoseLog[];
  checks: readonly SymptomLog[];
  now: Date;
}

/** One thing written down, in the day-by-day list. */
export interface ReportEntry {
  time: string;
  kind: 'temp' | 'dose';
  /** For a reading: the temperature, else null. */
  celsius: number | null;
  /** "38.4 °C · Fever, Cough" or "Paracetamol 6 mL". */
  text: string;
}

export interface IllnessSummary {
  lang: Lang;
  title: string;
  heading: string;
  /** "Vichea, 18 months, 13 kg". */
  person: string;
  /** "since Sat, Nov 28 (day 3)", or "Nov 2 – Nov 7 (6 days)" once over. */
  when: string;
  temperature: { highest: { celsius: number; at: string }; latest: { celsius: number; at: string }; count: number } | null;
  medicines: { name: string; amount: string; doses: number; home: boolean; span: string }[];
  symptoms: string[];
  notes: string[];
  days: { day: string; entries: ReportEntry[] }[];
  /** Every temperature in time order (ms since 1970), for a chart. */
  readings: { at: number; celsius: number; label: string }[];
  footer: string;
}

export const illnessSummary = (r: ReportInput): IllnessSummary => {
  const w = REPORT_WORDS[r.lang];
  const today = dayOf(r.now);
  const over = !!r.illness.endDate && r.illness.status !== 'Active' && r.illness.status !== 'Recovering';
  const at = (iso: string) => `${dayText(r.lang, dayOf(new Date(iso)))} ${timeText(r.lang, iso)}`;
  // The first and last dose: "Mon, Nov 30 1:30 AM – 8:00 AM" on one day, "Sat, Nov 28 9:00 PM – Mon, Nov 30 8:00 AM" across days.
  const spanOf = (first: string, last: string) =>
    first === last ? at(first) : `${at(first)} – ${dayOf(new Date(first)) === dayOf(new Date(last)) ? timeText(r.lang, last) : at(last)}`;

  const checks = r.checks.filter((c) => c.illnessId === r.illness.id).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const temps = checks.filter((c) => c.celsius != null);
  const top = temps.reduce<SymptomLog | null>((a, b) => (!a || (b.celsius as number) > (a.celsius as number) ? b : a), null);
  const last = temps.at(-1);

  const linked = r.courses.filter((c) => c.illnessId === r.illness.id);
  const given = linked.flatMap((c) =>
    c.drugs.map((d) => ({
      course: c,
      drug: d,
      doses: r.logs.filter((l) => l.courseId === c.id && l.drugId === d.id && !l.skipped).sort((a, b) => Date.parse(a.givenAt) - Date.parse(b.givenAt)),
    })),
  );
  const nameOf = (d: MedCourse['drugs'][number]) =>
    [d.name, d.generic && d.generic.toLowerCase() !== d.name.toLowerCase() ? `(${d.generic})` : '', d.strength ?? ''].filter(Boolean).join(' ');

  const entries: (ReportEntry & { iso: string })[] = [
    ...checks
      .filter((c) => c.celsius != null || c.symptoms.length)
      .map((c) => ({
        iso: c.at,
        time: timeText(r.lang, c.at),
        kind: 'temp' as const,
        celsius: c.celsius ?? null,
        text: [c.celsius != null ? `${c.celsius.toFixed(1)} °C` : '', c.symptoms.map((s) => SYMPTOM[r.lang][s]).join(', ')].filter(Boolean).join(' · '),
      })),
    ...given.flatMap((g) =>
      g.doses.map((d) => ({
        iso: d.givenAt,
        time: timeText(r.lang, d.givenAt),
        kind: 'dose' as const,
        celsius: null,
        text: [g.drug.name, d.dose || g.drug.dose].filter(Boolean).join(' '),
      })),
    ),
  ].sort((a, b) => Date.parse(a.iso) - Date.parse(b.iso) || (a.kind === b.kind ? 0 : a.kind === 'temp' ? -1 : 1));
  const days = new Map<string, ReportEntry[]>();
  for (const { iso, ...e } of entries) {
    const day = dayOf(new Date(iso));
    days.set(day, [...(days.get(day) ?? []), e]);
  }

  return {
    lang: r.lang,
    title: r.illness.title,
    heading: w.title,
    person: [r.who, r.ageMonths != null ? w.age(r.ageMonths) : '', r.weightKg ? `${r.weightKg} kg` : ''].filter(Boolean).join(', '),
    when: over
      ? w.lasted(
          dayText(r.lang, r.illness.date),
          dayText(r.lang, r.illness.endDate as string),
          Math.max(1, Math.round((Date.parse(r.illness.endDate as string) - Date.parse(r.illness.date)) / 86_400_000) + 1),
        )
      : w.since(dayText(r.lang, r.illness.date), illnessDay(r.illness, today)),
    temperature:
      top && last
        ? {
            highest: { celsius: top.celsius as number, at: at(top.at) },
            latest: { celsius: last.celsius as number, at: at(last.at) },
            count: temps.length,
          }
        : null,
    medicines: given
      .filter((g) => g.doses.length)
      .map((g) => ({
        name: nameOf(g.drug),
        amount: [...new Set(g.doses.map((d) => d.dose || g.drug.dose).filter(Boolean))].join(' / '),
        doses: g.doses.length,
        home: !!g.course.home,
        span: spanOf(g.doses[0].givenAt, (g.doses.at(-1) as DoseLog).givenAt),
      })),
    symptoms: [...new Set(checks.flatMap((c) => c.symptoms))].map((s) => SYMPTOM[r.lang][s]),
    notes: [...new Set([r.illness.notes, ...checks.map((c) => c.note)].filter((n): n is string => !!n?.trim()).map((n) => n.trim()))],
    days: [...days].map(([day, list]) => ({ day: dayText(r.lang, day), entries: list })),
    readings: temps.map((c) => ({ at: Date.parse(c.at), celsius: c.celsius as number, label: at(c.at) })),
    footer: w.made(dayText(r.lang, today, true)),
  };
};

/**
 * The summary as text, laid out to read well in a chat (Telegram, WhatsApp) or a note: a header with the patient, the temperature
 * and the medicines, then everything written down day by day with its time.
 */
export const illnessReport = (r: ReportInput): string => {
  const s = illnessSummary(r);
  const w = REPORT_WORDS[r.lang];
  const lines: string[] = [`🩺 ${s.heading}`, '', `${w.patient}: ${s.person}`, `${w.illness}: ${s.title}, ${s.when}`, ''];
  if (s.temperature) {
    const { highest, latest, count } = s.temperature;
    lines.push(
      `🌡 ${w.temperature} (${w.readings(count)})`,
      `• ${w.highest}: ${highest.celsius.toFixed(1)} °C (${highest.at})`,
      `• ${w.latest}: ${latest.celsius.toFixed(1)} °C (${latest.at})`,
    );
  } else lines.push(`🌡 ${w.noTemp}`);
  lines.push('');
  if (s.medicines.length) {
    lines.push(`💊 ${w.medicine}`);
    for (const m of s.medicines)
      lines.push(`• ${m.name}`, `   ${[m.amount, w.doses(m.doses), m.home ? w.home : w.prescribed].filter(Boolean).join(' · ')}`, `   ${m.span}`);
  } else lines.push(`💊 ${w.noMedicine}`);
  if (s.symptoms.length) lines.push('', `🤒 ${w.symptoms}: ${s.symptoms.join(', ')}`);
  if (s.notes.length) lines.push('', `📝 ${w.notes}`, ...s.notes.map((n) => `• ${n}`));
  if (s.days.length) {
    lines.push('', `📅 ${w.dayByDay}`);
    for (const d of s.days) {
      lines.push(`${d.day}`);
      for (const e of d.entries) lines.push(`   ${e.time}  ${e.kind === 'temp' ? '🌡' : '💊'} ${e.text}`);
    }
  }
  lines.push('', `— ${s.footer}`);
  return lines.join('\n');
};
