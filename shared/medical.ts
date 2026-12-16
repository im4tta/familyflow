import { ageOn } from './age.js';
import { addressLineFor, formatPhone, type HouseholdContact, type HouseholdLocation, mapLinks } from './household.js';

/**
 * The medical card: what a doctor, a nurse or an ambulance crew needs about one person, on one screen or in one message: who, how old,
 * blood type, allergies, conditions, medicines, the family's doctor, whom to call and where the home is. The blood type, allergies and
 * doctor come from the person's family profile; the rest is kept with the card (the `medicalCard` record). Pure, so the app and the bot
 * say the same thing.
 */

type Lang = 'en' | 'km';

interface CardPerson {
  name: string;
  role?: string;
  dateOfBirth?: string;
  bloodType?: string;
  allergies?: string;
  doctorName?: string;
}

interface CardInput {
  person: CardPerson;
  /** What is kept with the card, beyond the profile: conditions, medicines and a note. */
  card?: {
    conditions?: string | null;
    medications?: string | null;
    note?: string | null;
    heightCm?: number | null;
    surgeries?: string | null;
    emergencyName?: string | null;
    emergencyPhone?: string | null;
  } | null;
  /** Everyone with a phone number the family keeps (the doctor is picked out of these). */
  contacts: Pick<HouseholdContact, 'name' | 'nameKm' | 'kind' | 'phone'>[];
  /** The parents, grandparents and carers with a phone number, to call first. */
  family: { name: string; phone: string }[];
  home?: Pick<HouseholdLocation, 'km' | 'en' | 'lat' | 'lng' | 'label'> | null;
  /** How the person is now, when known: the newest weight, an illness going on and the medicines being given for it. */
  now?: { weightKg?: number | null; weighedOn?: string | null; illness?: string | null; medicines?: string[]; bp?: string | null } | null;
  today: string;
  lang: Lang;
}

type CardKey =
  | 'name'
  | 'age'
  | 'weight'
  | 'height'
  | 'bp'
  | 'blood'
  | 'allergies'
  | 'illness'
  | 'current'
  | 'conditions'
  | 'medications'
  | 'surgeries'
  | 'doctor'
  | 'emergency'
  | 'call'
  | 'address'
  | 'note';
interface CardLine {
  key: CardKey;
  label: string;
  value: string;
  /** Blood type and allergies are always shown: "not recorded" is something to know in an emergency, and to fix. */
  missing?: boolean;
}

const LABELS: Record<Lang, Record<CardKey | 'title' | 'notRecorded' | 'years' | 'months' | 'year' | 'month', string>> = {
  en: {
    title: 'Medical card',
    notRecorded: 'not recorded',
    years: 'years',
    year: 'year',
    months: 'months',
    month: 'month',
    name: 'Name',
    age: 'Age',
    weight: 'Weight',
    height: 'Height',
    bp: 'Blood pressure',
    surgeries: 'Operations',
    emergency: 'Emergency contact',
    illness: 'Ill now',
    current: 'Medicine now',
    blood: 'Blood type',
    allergies: 'Allergies',
    conditions: 'Conditions',
    medications: 'Medicines',
    doctor: 'Doctor',
    call: 'Call',
    address: 'Home address',
    note: 'Note',
  },
  km: {
    title: 'កាតសុខភាព',
    notRecorded: 'មិនទាន់បានកត់ត្រា',
    years: 'ឆ្នាំ',
    year: 'ឆ្នាំ',
    months: 'ខែ',
    month: 'ខែ',
    name: 'ឈ្មោះ',
    age: 'អាយុ',
    weight: 'ទម្ងន់',
    height: 'កម្ពស់',
    bp: 'សម្ពាធឈាម',
    surgeries: 'ការវះកាត់',
    emergency: 'អ្នកទំនាក់ទំនងពេលអាសន្ន',
    illness: 'កំពុងឈឺ',
    current: 'ថ្នាំកំពុងប្រើ',
    blood: 'ក្រុមឈាម',
    allergies: 'ការប្រតិកម្ម/អាលែហ្សី',
    conditions: 'ជំងឺប្រចាំកាយ',
    medications: 'ថ្នាំ',
    doctor: 'គ្រូពេទ្យ',
    call: 'ហៅទូរស័ព្ទ',
    address: 'អាសយដ្ឋានផ្ទះ',
    note: 'កំណត់ចំណាំ',
  },
};

const clean = (v: string | null | undefined) => (v ?? '').trim();

/**
 * A person's doctor among the family's contacts: the contact named like the doctor on their profile, or (with no doctor written on
 * it) the family's first doctor. Null when there is none.
 */
export const doctorContact = <C extends Pick<HouseholdContact, 'name' | 'nameKm' | 'kind' | 'phone'>>(
  person: { doctorName?: string | null },
  contacts: readonly C[],
): C | null => {
  const wanted = clean(person.doctorName).toLowerCase();
  const doctors = contacts.filter((c) => c.kind === 'doctor');
  return (
    (wanted
      ? doctors.find((c) => [c.name, c.nameKm].some((n) => clean(n).toLowerCase().includes(wanted) || (clean(n) && wanted.includes(clean(n).toLowerCase()))))
      : doctors[0]) ?? null
  );
};

/** The doctor to name: the one written on the profile, with the number from the contacts when a contact has the same name. */
const doctorLine = (input: CardInput): string => {
  const match = doctorContact(input.person, input.contacts);
  const name = clean(input.person.doctorName) || (match && ((input.lang === 'km' && match.nameKm) || match.name)) || '';
  return [name, match && formatPhone(match.phone)].filter(Boolean).join(' · ');
};

/** "18 months" under 2 years, "2 years 3 months" after (a doctor doses a small child by months). */
export const ageText = (dateOfBirth: string | undefined, today: string, lang: Lang): string => {
  const age = ageOn(dateOfBirth, today);
  if (!age) return '';
  const L = LABELS[lang];
  const unit = (n: number, one: string, many: string) => `${n} ${lang === 'en' && n === 1 ? one : many}`;
  if (age.totalMonths < 24) return unit(age.totalMonths, L.month, L.months);
  return [unit(age.years, L.year, L.years), age.months ? unit(age.months, L.month, L.months) : ''].filter(Boolean).join(' ');
};

/** A name without what the person is to the family ("Vichea (Son)" is "Vichea"). */
const bareName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '').trim() || name;

/** The home address: in Khmer and in English, once when both say the same. */
export const addressLines = (home: Pick<HouseholdLocation, 'km' | 'en'>): string[] => {
  const km = addressLineFor(home, 'km');
  const en = addressLineFor(home, 'en');
  return [...new Set([km, en].filter(Boolean))];
};

/** The emergency contact written on the card, as "Name · 012 345 678" (empty when there is none). */
const emergencyOf = (input: CardInput): string =>
  [clean(input.card?.emergencyName), clean(input.card?.emergencyPhone) && formatPhone(clean(input.card?.emergencyPhone))].filter(Boolean).join(' · ');

/** Whom to call, as name and number (for buttons): the doctor and up to three family members, never the person themselves. */
export const cardCalls = (
  input: CardInput,
): { doctor: { name: string; phone: string } | null; emergency: { name: string; phone: string } | null; family: { name: string; phone: string }[] } => {
  const match = doctorContact(input.person, input.contacts);
  const name = clean(input.person.doctorName) || (match && ((input.lang === 'km' && match.nameKm) || match.name)) || '';
  const emergencyPhone = clean(input.card?.emergencyPhone);
  return {
    doctor: name ? { name, phone: match?.phone ? formatPhone(match.phone) : '' } : null,
    emergency: emergencyPhone ? { name: clean(input.card?.emergencyName) || emergencyPhone, phone: formatPhone(emergencyPhone) } : null,
    family: input.family
      .filter((f) => clean(f.phone) && bareName(f.name) !== bareName(input.person.name))
      .slice(0, 3)
      .map((f) => ({ name: f.name, phone: formatPhone(f.phone) })),
  };
};

/** What the card says, line by line; empty details are left out except blood type and allergies. */
export const cardLines = (input: CardInput): CardLine[] => {
  const L = LABELS[input.lang];
  const { person, card } = input;
  const age = ageText(person.dateOfBirth, input.today, input.lang);
  const line = (key: CardKey, value: string, missing = false): CardLine => ({ key, label: L[key], value, ...(missing ? { missing: true } : {}) });
  const call = input.family
    .filter((f) => clean(f.phone) && bareName(f.name) !== bareName(person.name))
    .slice(0, 3)
    .map((f) => `${f.name} ${formatPhone(f.phone)}`)
    .join(' · ');
  const doctor = doctorLine(input);
  const home = input.home;
  const out: (CardLine | null)[] = [
    line('name', bareName(person.name)),
    age ? line('age', age) : null,
    input.now?.weightKg ? line('weight', `${input.now.weightKg} kg${input.now.weighedOn ? ` (${input.now.weighedOn})` : ''}`) : null,
    card?.heightCm ? line('height', `${card.heightCm} cm`) : null,
    clean(input.now?.bp) ? line('bp', clean(input.now?.bp)) : null,
    clean(person.bloodType) ? line('blood', clean(person.bloodType)) : line('blood', L.notRecorded, true),
    clean(person.allergies) ? line('allergies', clean(person.allergies)) : line('allergies', L.notRecorded, true),
    clean(input.now?.illness) ? line('illness', clean(input.now?.illness)) : null,
    input.now?.medicines?.length ? line('current', input.now.medicines.join(', ')) : null,
    clean(card?.conditions) ? line('conditions', clean(card?.conditions)) : null,
    clean(card?.medications) ? line('medications', clean(card?.medications)) : null,
    clean(card?.surgeries) ? line('surgeries', clean(card?.surgeries)) : null,
    doctor ? line('doctor', doctor) : null,
    emergencyOf(input) ? line('emergency', emergencyOf(input)) : null,
    call ? line('call', call) : null,
    home ? line('address', [...addressLines(home), mapLinks(home).google].filter(Boolean).join('\n')) : null,
    clean(card?.note) ? line('note', clean(card?.note)) : null,
  ];
  return out.filter((l): l is CardLine => l !== null);
};

/** The card as a message (the bot sends it, the app copies it): a title, then one "Label: value" per line. */
export const cardText = (input: CardInput): string => [`🩺 ${LABELS[input.lang].title}`, ...cardLines(input).map((l) => `${l.label}: ${l.value}`)].join('\n');
