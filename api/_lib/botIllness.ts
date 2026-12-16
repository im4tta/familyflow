import { randomUUID } from 'node:crypto';
import { illnessDay, illnessTitleFrom, knownMedicines, parseQuickEntry, type Symptom, sameMedicineLogs } from '../../shared/illness.js';
import { episodes, recurrence } from '../../shared/illnessHistory.js';
import { type IllnessImport, parseIllnessImport } from '../../shared/illnessImport.js';
import { illnessReport, illnessSummary } from '../../shared/illnessReport.js';
import { type DoseLog, type Drug, dayOf, drugStatus, instantAt, type MedCourse } from '../../shared/medicine.js';
import { doseRange, feverLevel, type GuideIssue, guideFor, parseStrength, seeDoctor, unitsText } from '../../shared/medicineGuide.js';
import { missedDoseQuestions } from '../../shared/missedDoses.js';
import type { Chat, Lang } from './botCommon.js';
import { log } from './botCommon.js';
import { clearState, loadState, saveState } from './botFlows.js';
import { firstName, reasonText, whenText } from './botMedicineCopy.js';
import {
  currentIllnesses,
  giveByName,
  guideFacts,
  type HomeGive,
  illnessesOfMember,
  loadPeople,
  loadSymptoms,
  planLogImport,
  recordSymptoms,
  recoverIllness,
  reportInputOf,
  saveLogImport,
  saveSymptom,
} from './illness.js';
import { illnessFileName, renderIllnessPdf } from './illnessPdf.js';
import { loadAllDoses, loadCourses } from './medicine.js';
import type { Buttons } from './telegram.js';
import { editButtons, sendDocument } from './telegram.js';

/**
 * 🤒 Illness in the bot (parents only), so the family can work from Telegram or the app alike: the same records and the same rules.
 *
 *  - /sick shows who is ill: the latest temperature, each medicine with when the next dose is safe (and the children's dose guide
 *    for home medicine), and what was written down last, with 💊 Give, 🌡 Temperature and ✅ Better now buttons.
 *  - A plain message "38.6 cough" writes a temperature and symptoms down; "paracetamol 2 mL" (or "Pediacetamol 2 mL 8pm, 38.4")
 *    gives a medicine, held back as the app holds it back (too soon, too many in 24 hours, more than the guide for their weight)
 *    until "Give anyway". No AI is needed for either.
 *  - A pasted illness log (JSON) is shown entry by entry, and saved on "Save".
 *
 * Buttons carry "i:<what>:…". A question waiting for an answer (whom it is for, a temperature, a dose to give anyway, a log to save)
 * is kept in the chat's state row (flow "illness") with a token its buttons carry, so a tap on an older question does nothing.
 */

type Pending =
  | { kind: 'line'; text: string; at: string }
  | { kind: 'give'; memberId: string; name: string; generic?: string | null; amount: string; at: string }
  | { kind: 'import'; draft: IllnessImport; memberId?: string }
  | { kind: 'temp'; memberId: string };

interface IllnessState {
  token: string;
  pending: Pending;
}

const COPY = {
  en: {
    noneSick: '🎉 No one is sick right now.\n\nSend a temperature (“38.6 cough”) or a medicine given (“paracetamol 5 mL”) and I will start one.',
    head: (who: string, title: string, day: number, since: string) => `🤒 ${who} · ${title} · day ${day} (since ${since})`,
    temp: (c: number, when: string) => `🌡 ${c.toFixed(1)} °C at ${when}`,
    nextFrom: (when: string, inText: string) => `next from ${when} (in ${inText})`,
    okNow: 'OK to give now',
    inDay: (n: number, max: number) => `${n} of ${max} in 24 h`,
    guide: (kg: number, amount: string) => `guide for ${kg} kg: ${amount}`,
    latest: 'Latest:',
    give: (name: string) => `💊 Give ${name}`,
    tempButton: '🌡 Temperature',
    better: '✅ Better now',
    doctorButton: '📄 For the doctor',
    answered: 'That one is already answered.',
    whatWhen: 'Send what was given and when, like “paracetamol 2 mL at 8:15” or “paracetamol 2 mL yesterday 10pm”.',
    noMedicine: (c: string, when: string) => `OK: no medicine for the ${c} °C at ${when}.`,
    thanks: '👍 Thank you. The log is up to date.',
    giveAnyway: '⚠️ Give anyway',
    cancel: '✖️ Cancel',
    whoFor: 'Who is it for?',
    askTemp: (who: string) => `🌡 What is ${who}'s temperature? (like 38.4, and symptoms if you like: “38.4 cough”)`,
    notTemp: 'Send a temperature like 38.4 (°C).',
    saidTemp: (who: string, c: number | null, symptoms: string, when: string, illness: string) =>
      `🌡 ${who}${c != null ? ` ${c.toFixed(1)} °C` : ''}${symptoms ? ` · ${symptoms}` : ''} at ${when}, written down on “${illness}”.`,
    started: (title: string) => `Started an illness in Health: “${title}”.`,
    fever: { normal: 'normal', raised: 'raised', fever: 'fever', high: 'high fever', veryHigh: 'very high fever' },
    doctor: '🚑 This temperature needs a doctor now (any 38 °C or more under 3 months).',
    given: (drug: string, amount: string, who: string, when: string) => `✅ ${drug}${amount ? ` ${amount}` : ''} given to ${who} at ${when}.`,
    nextSafe: (when: string) => `Next dose from ${when}.`,
    held: (drug: string) => `⏸️ Not written down yet: ${drug}`,
    gone: 'That is no longer there.',
    recovered: (title: string) => `✅ “${title}” is marked as recovered. Get well soon!`,
    importTitle: (n: number, who: string) => `📋 Pasted log for ${who}: ${n} entries to add.`,
    importNone: 'Everything in this log is already saved.',
    importSave: (n: number) => `💾 Save ${n}`,
    importSaved: (n: number, title: string) => `✅ Saved ${n} entries on “${title}”.`,
    importOn: (title: string) => `On: ${title}`,
    nth: (n: number, before: string) => `🔁 Illness ${n} in the last 3 months. Before: ${before}`,
    importNew: (title: string) => `A new illness: ${title}`,
    importCaution: (text: string) => `⚠️ Added to the illness notes: ${text}`,
    importSpacing: 'When the next dose is safe is worked out from the doses, not taken from the log.',
    importStrength: (name: string) => `Add what the ${name} bottle contains in the app (like 100 mg/mL) so its amounts can be checked.`,
    already: 'already saved',
    noTime: 'time not noted',
    tooSoon: 'sooner than the spacing allows',
    cancelled: 'OK, nothing was saved.',
    unwell: 'Unwell',
    issue: {
      noWeight: 'No weight on file: add it in Growth for a dose guide.',
      oldWeight: (d: number) => `The weight is ${d} days old: weigh them again.`,
      tooYoung: (name: string, m: number) => `${name} is not for babies under ${m} months without a doctor.`,
      tooLight: (name: string, kg: number) => `${name} is not for children under ${kg} kg without a doctor.`,
      overDose: (mg: number, max: number) => `That is ${mg} mg, more than one dose should be for this weight (${max} mg).`,
      overDay: (mg: number, max: number) => `That makes ${mg} mg in 24 hours, more than the most for this weight (${max} mg).`,
      unknownAmount: 'Add the bottle strength in the app so the amount can be checked.',
    },
    dengue: 'Not when dengue is possible, or when dehydrated or vomiting: use paracetamol and see a doctor.',
    disclaimer: 'A guide from the usual children’s doses, not medical advice.',
  },
  km: {
    noneSick: '🎉 ពេលនេះគ្មាននរណាឈឺទេ។\n\nផ្ញើសីតុណ្ហភាព («38.6 ក្អក») ឬថ្នាំដែលបានឲ្យ («paracetamol 5 mL») ហើយខ្ញុំនឹងចាប់ផ្តើមកត់។',
    head: (who: string, title: string, day: number, since: string) => `🤒 ${who} · ${title} · ថ្ងៃទី ${day} (តាំងពី ${since})`,
    temp: (c: number, when: string) => `🌡 ${c.toFixed(1)} °C ម៉ោង ${when}`,
    nextFrom: (when: string, inText: string) => `ដូសបន្ទាប់ពី ${when} (ក្នុង ${inText})`,
    okNow: 'អាចឲ្យបានឥឡូវ',
    inDay: (n: number, max: number) => `${n} ក្នុង ${max} ក្នុង ២៤ ម៉ោង`,
    guide: (kg: number, amount: string) => `ការណែនាំសម្រាប់ ${kg} kg៖ ${amount}`,
    latest: 'ចុងក្រោយ៖',
    give: (name: string) => `💊 ឲ្យ ${name}`,
    tempButton: '🌡 សីតុណ្ហភាព',
    better: '✅ ធូរស្បើយហើយ',
    doctorButton: '📄 សម្រាប់គ្រូពេទ្យ',
    answered: 'សំណួរនោះបានឆ្លើយរួចហើយ។',
    whatWhen: 'ផ្ញើថ្នាំដែលបានឲ្យ និងពេលណា ដូចជា «paracetamol 2 mL ម៉ោង 8:15» ឬ «paracetamol 2 mL yesterday 10pm»។',
    noMedicine: (c: string, when: string) => `យល់ព្រម៖ មិនបានឲ្យថ្នាំសម្រាប់ ${c} °C ម៉ោង ${when}។`,
    thanks: '👍 អរគុណ។ កំណត់ត្រាទាន់សម័យហើយ។',
    giveAnyway: '⚠️ ឲ្យទោះយ៉ាងណា',
    cancel: '✖️ បោះបង់',
    whoFor: 'សម្រាប់អ្នកណា?',
    askTemp: (who: string) => `🌡 សីតុណ្ហភាពរបស់ ${who} ប៉ុន្មាន? (ដូចជា 38.4 និងរោគសញ្ញា បើចង់៖ «38.4 ក្អក»)`,
    notTemp: 'សូមផ្ញើសីតុណ្ហភាពដូចជា 38.4 (°C)។',
    saidTemp: (who: string, c: number | null, symptoms: string, when: string, illness: string) =>
      `🌡 ${who}${c != null ? ` ${c.toFixed(1)} °C` : ''}${symptoms ? ` · ${symptoms}` : ''} ម៉ោង ${when} បានកត់លើ «${illness}»។`,
    started: (title: string) => `បានចាប់ផ្តើមជំងឺក្នុងសុខភាព៖ «${title}»។`,
    fever: { normal: 'ធម្មតា', raised: 'ឡើងបន្តិច', fever: 'គ្រុនក្តៅ', high: 'គ្រុនក្តៅខ្លាំង', veryHigh: 'គ្រុនក្តៅខ្លាំងណាស់' },
    doctor: '🚑 សីតុណ្ហភាពនេះត្រូវជួបគ្រូពេទ្យឥឡូវ (38 °C ឡើង សម្រាប់ទារកក្រោម ៣ ខែ)។',
    given: (drug: string, amount: string, who: string, when: string) => `✅ បានឲ្យ ${drug}${amount ? ` ${amount}` : ''} ដល់ ${who} ម៉ោង ${when}។`,
    nextSafe: (when: string) => `ដូសបន្ទាប់ពី ${when}។`,
    held: (drug: string) => `⏸️ មិនទាន់កត់ទេ៖ ${drug}`,
    gone: 'វាលែងមានហើយ។',
    recovered: (title: string) => `✅ «${title}» ត្រូវបានកត់ថាជាសះស្បើយ។ សូមឲ្យឆាប់ជា!`,
    importTitle: (n: number, who: string) => `📋 កំណត់ត្រាដែលបានបិទភ្ជាប់សម្រាប់ ${who}៖ ${n} ត្រូវបន្ថែម។`,
    importNone: 'អ្វីៗក្នុងកំណត់ត្រានេះបានរក្សាទុករួចហើយ។',
    importSave: (n: number) => `💾 រក្សាទុក ${n}`,
    importSaved: (n: number, title: string) => `✅ បានរក្សាទុក ${n} លើ «${title}»។`,
    importOn: (title: string) => `លើ៖ ${title}`,
    nth: (n: number, before: string) => `🔁 ជំងឺលើកទី ${n} ក្នុង ៣ ខែចុងក្រោយ។ មុននេះ៖ ${before}`,
    importNew: (title: string) => `ជំងឺថ្មី៖ ${title}`,
    importCaution: (text: string) => `⚠️ បានបន្ថែមក្នុងកំណត់សម្គាល់ជំងឺ៖ ${text}`,
    importSpacing: 'ពេលដូសបន្ទាប់ត្រូវគណនាពីដូសដែលបានឲ្យ មិនមែនយកពីកំណត់ត្រាទេ។',
    importStrength: (name: string) => `បន្ថែមកម្លាំងថ្នាំក្នុងដប ${name} ក្នុងកម្មវិធី (ដូចជា 100 mg/mL) ដើម្បីពិនិត្យបរិមាណ។`,
    already: 'បានរក្សាទុករួច',
    noTime: 'មិនបានកត់ម៉ោង',
    tooSoon: 'លឿនជាងចន្លោះពេលដែលអនុញ្ញាត',
    cancelled: 'យល់ព្រម គ្មានអ្វីត្រូវបានរក្សាទុកទេ។',
    unwell: 'មិនស្រួលខ្លួន',
    issue: {
      noWeight: 'មិនទាន់មានទម្ងន់៖ បន្ថែមក្នុងការលូតលាស់ ដើម្បីមានការណែនាំដូស។',
      oldWeight: (d: number) => `ទម្ងន់នេះចាស់ ${d} ថ្ងៃ៖ សូមថ្លឹងម្តងទៀត។`,
      tooYoung: (name: string, m: number) => `${name} មិនសម្រាប់ទារកក្រោម ${m} ខែ ដោយគ្មានគ្រូពេទ្យទេ។`,
      tooLight: (name: string, kg: number) => `${name} មិនសម្រាប់កុមារក្រោម ${kg} kg ដោយគ្មានគ្រូពេទ្យទេ។`,
      overDose: (mg: number, max: number) => `នោះគឺ ${mg} mg ច្រើនជាងដូសម្តងសម្រាប់ទម្ងន់នេះ (${max} mg)។`,
      overDay: (mg: number, max: number) => `នោះធ្វើឲ្យ ${mg} mg ក្នុង ២៤ ម៉ោង ច្រើនជាងកម្រិតសម្រាប់ទម្ងន់នេះ (${max} mg)។`,
      unknownAmount: 'បន្ថែមកម្លាំងថ្នាំក្នុងដបក្នុងកម្មវិធី ដើម្បីពិនិត្យបរិមាណ។',
    },
    dengue: 'កុំប្រើពេលអាចជាគ្រុនឈាម ឬពេលខ្សោះជាតិទឹក ឬក្អួត៖ ប្រើ paracetamol ហើយជួបគ្រូពេទ្យ។',
    disclaimer: 'ការណែនាំពីដូសធម្មតាសម្រាប់កុមារ មិនមែនជាដំបូន្មានវេជ្ជសាស្ត្រទេ។',
  },
} as const;

const SYMPTOM_NAMES: Record<Lang, Record<Symptom, string>> = {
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

const symptomsText = (lang: Lang, s: readonly Symptom[]) => s.map((x) => SYMPTOM_NAMES[lang][x]).join(', ');
const titleFor = (lang: Lang, celsius: number | null, symptoms: readonly Symptom[]) => {
  const s = illnessTitleFrom(celsius, symptoms);
  return s ? SYMPTOM_NAMES[lang][s] : COPY[lang].unwell;
};
const inText = (lang: Lang, until: Date, now: Date) => {
  const mins = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return lang === 'km' ? `${h ? `${h} ម៉ោង ` : ''}${m ? `${m} នាទី` : ''}`.trim() : `${h ? `${h} h ` : ''}${m ? `${m} min` : ''}`.trim();
};
const shortDay = (lang: Lang, day: string) =>
  new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'km-KH', { month: 'short', day: 'numeric', timeZone: 'Asia/Phnom_Penh' }).format(
    new Date(`${day}T12:00:00+07:00`),
  );

const issueLine = (lang: Lang, i: GuideIssue, name: string): string => {
  const t = COPY[lang].issue;
  switch (i.kind) {
    case 'noWeight':
      return t.noWeight;
    case 'oldWeight':
      return t.oldWeight(i.days);
    case 'tooYoung':
      return t.tooYoung(name, i.minMonths);
    case 'tooLight':
      return t.tooLight(name, i.minKg);
    case 'overDose':
      return t.overDose(i.mg, i.maxMg);
    case 'overDay':
      return t.overDay(i.mg, i.maxMg);
    case 'unknownAmount':
      return t.unknownAmount;
  }
};

// ---------- state ----------

const ask = async (chat: Chat, pending: Pending): Promise<string> => {
  const token = randomUUID().slice(0, 6);
  await saveState(chat.db, chat.chatId, { flow: 'illness', step: pending.kind, data: { illness: { token, pending } } });
  return token;
};
const current = async (chat: Chat): Promise<IllnessState | null> => {
  const s = await loadState(chat.db, chat.chatId);
  return s?.flow === 'illness' && s.data.illness ? (s.data.illness as IllnessState) : null;
};

/** The person a message is about: a name in it, or the only child; null when it cannot tell (then it asks). */
const whoIn = async (chat: Chat, text: string) => {
  const people = await loadPeople(chat.db);
  const children = people.filter((p) => p.role === 'Child');
  const lower = text.toLowerCase();
  const named = people.filter((p) => {
    const first = firstName(p.name).split(/\s+/)[0]?.toLowerCase();
    return !!first && first.length > 1 && new RegExp(`(^|[^\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(lower);
  });
  if (named.length === 1) return { person: named[0], people };
  return { person: children.length === 1 ? children[0] : null, people };
};

const whoButtons = (people: { id: string; name: string; role: string }[], token: string): Buttons =>
  people.filter((p) => p.role === 'Child').length
    ? people.filter((p) => p.role === 'Child').map((p, i) => [{ text: firstName(p.name), data: `i:w:${token}:${i}` }])
    : people.map((p, i) => [{ text: firstName(p.name), data: `i:w:${token}:${i}` }]);
const pickable = (people: { id: string; name: string; role: string }[]) =>
  people.some((p) => p.role === 'Child') ? people.filter((p) => p.role === 'Child') : people;

// ---------- /sick ----------

const drugLines = (lang: Lang, course: MedCourse, drug: Drug, courses: MedCourse[], logs: DoseLog[], now: Date, kg: number | null): string => {
  const t = COPY[lang];
  const seen = course.home ? sameMedicineLogs(course, drug, courses, logs) : logs;
  const status = drugStatus(course, drug, seen, now);
  const parts = [`💊 ${drug.name}${drug.dose ? ` ${drug.dose}` : ''}`];
  if (status.okFrom && status.okFrom.getTime() > now.getTime()) parts.push(t.nextFrom(whenText(lang, status.okFrom, now), inText(lang, status.okFrom, now)));
  else if (!status.ended) parts.push(t.okNow);
  if (drug.maxPerDay) parts.push(t.inDay(status.last24h, drug.maxPerDay));
  const guide = course.home ? guideFor(drug.name, drug.generic) : null;
  const range = guide && kg ? doseRange(guide, kg, parseStrength(drug.strength)) : null;
  const guideLine = range
    ? `   ${t.guide(kg as number, range.unit && range.low != null && range.high != null ? (range.low === range.high ? unitsText(range.high, range.unit) : `${range.low}–${unitsText(range.high, range.unit)}`) : `${Math.round(range.mgLow)}–${Math.round(range.mgHigh)} mg`)}`
    : '';
  return [parts.join(' · '), guideLine].filter(Boolean).join('\n');
};

/** The text and buttons of /sick. */
const sickView = async (chat: Chat, now = new Date()) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const illnesses = await currentIllnesses(chat.db);
  if (!illnesses.length) return { text: t.noneSick, buttons: [[{ text: t.tempButton, data: 'i:t:-' }]] as Buttons };
  const [courses, logs, checks, people] = await Promise.all([loadCourses(chat.db), loadAllDoses(chat.db), loadSymptoms(chat.db), loadPeople(chat.db)]);
  const blocks: string[] = [];
  const buttons: Buttons = [];
  for (const illness of illnesses) {
    const who = firstName(people.find((p) => p.id === illness.memberId)?.name ?? '');
    const { weight } = await guideFacts(chat.db, illness.memberId, dayOf(now));
    const mine = checks.filter((c) => c.illnessId === illness.id);
    const lastTemp = [...mine].reverse().find((c) => c.celsius != null);
    const linked = courses.filter((c) => c.illnessId === illness.id && !c.stopped);
    const lines = [t.head(who, illness.title, illnessDay(illness, dayOf(now)), shortDay(lang, illness.date))];
    if (lastTemp?.celsius != null)
      lines.push(`${t.temp(lastTemp.celsius, whenText(lang, new Date(lastTemp.at), now))} (${t.fever[feverLevel(lastTemp.celsius)]})`);
    for (const course of linked) for (const drug of course.drugs) lines.push(drugLines(lang, course, drug, courses, logs, now, weight?.kg ?? null));
    const entries = [
      ...linked.flatMap((c) =>
        logs
          .filter((l) => l.courseId === c.id && !l.skipped)
          .map((l) => ({ at: Date.parse(l.givenAt), text: `${c.drugs.find((d) => d.id === l.drugId)?.name ?? ''} ${l.dose ?? ''}`.trim() })),
      ),
      ...mine.map((c) => ({
        at: Date.parse(c.at),
        text: [c.celsius != null ? `${c.celsius.toFixed(1)} °C` : '', symptomsText(lang, c.symptoms)].filter(Boolean).join(' '),
      })),
    ]
      .sort((a, b) => b.at - a.at)
      .slice(0, 4);
    if (entries.length) lines.push(`${t.latest} ${entries.map((e) => `${whenText(lang, new Date(e.at), now)} ${e.text}`).join(' · ')}`);
    // Which illness this is lately: worth telling the doctor.
    const history = episodes({ illnesses: await illnessesOfMember(chat.db, illness.memberId), courses, logs, checks, now });
    const here = history.find((e) => e.illness.id === illness.id);
    const repeat = here ? recurrence(history, here) : null;
    if (repeat && repeat.nth > 1) lines.push(t.nth(repeat.nth, repeat.previous.map((p) => `${p.illness.title} (${shortDay(lang, p.start)})`).join(', ')));
    blocks.push(lines.join('\n'));
    for (const course of linked) for (const [i, d] of course.drugs.entries()) buttons.push([{ text: t.give(d.name), data: `i:g:${course.id}:${i}` }]);
    buttons.push([
      { text: t.tempButton, data: `i:t:${illness.memberId}` },
      { text: t.better, data: `i:b:${illness.id}` },
    ]);
    buttons.push([{ text: t.doctorButton, data: `i:d:${illness.id}` }]);
  }
  return { text: blocks.join('\n\n'), buttons };
};

export const showSick = async (chat: Chat) => {
  const v = await sickView(chat);
  await chat.reply(v.text, v.buttons);
  await log(chat.db, chat.chatId, 'bot', '[sick]');
};

// ---------- giving and writing down ----------

const ALLERGY: Record<Lang, (allergy: string, drug: string) => string> = {
  en: (allergy, drug) => `🚫 Allergic to ${allergy} (on the profile). Check with a doctor before giving ${drug}.`,
  km: (allergy, drug) => `🚫 មានអាលែហ្ស៊ីនឹង ${allergy} (ក្នុងប្រវត្តិរូប)។ សូមពិគ្រោះគ្រូពេទ្យមុនឲ្យ ${drug}។`,
};

const heldText = (lang: Lang, r: Extract<HomeGive, { status: 'blocked' }>, now: Date) => {
  const t = COPY[lang];
  const reasons = [
    ...(r.allergy ? [ALLERGY[lang](r.allergy, r.drug.name)] : []),
    ...r.blocks.map((b) => reasonText(lang, b, r.drug, r.course.drugs, now)),
    ...r.issues.filter((i) => ['tooYoung', 'tooLight', 'overDose', 'overDay'].includes(i.kind)).map((i) => issueLine(lang, i, r.drug.name)),
  ];
  return [t.held(r.drug.name), ...reasons.map((x) => `• ${x}`)].join('\n');
};

const loggedText = async (chat: Chat, r: Extract<HomeGive, { status: 'logged' }>, who: string, now: Date) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const lines = [t.given(r.drug.name, r.log.dose ?? '', who, whenText(lang, new Date(r.log.givenAt), now))];
  if (r.started && r.illness) lines.push(t.started(r.illness.title));
  const [courses, logs] = await Promise.all([loadCourses(chat.db), loadAllDoses(chat.db)]);
  const course = courses.find((c) => c.id === r.course.id) ?? r.course;
  const seen = course.home ? sameMedicineLogs(course, r.drug, courses, logs) : logs;
  const status = drugStatus(course, r.drug, seen, now);
  if (status.okFrom && status.okFrom.getTime() > now.getTime()) lines.push(t.nextSafe(whenText(lang, status.okFrom, now)));
  const notes = r.issues.filter((i) => !['tooYoung', 'tooLight', 'overDose', 'overDay'].includes(i.kind)).map((i) => `• ${issueLine(lang, i, r.drug.name)}`);
  if (guideFor(r.drug.name, r.drug.generic)?.caution && course.home) notes.push(`• ${t.dengue}`);
  return [...lines, ...notes].join('\n');
};

const giveNow = async (chat: Chat, p: Extract<Pending, { kind: 'give' }>, force: boolean) => {
  const lang = chat.user.lang;
  const now = new Date();
  const people = await loadPeople(chat.db);
  const who = firstName(people.find((x) => x.id === p.memberId)?.name ?? '');
  const r = await giveByName(chat.db, {
    memberId: p.memberId,
    name: p.name,
    generic: p.generic,
    amount: p.amount,
    at: new Date(p.at),
    by: firstName(chat.user.name),
    actor: chat.user.username,
    force,
    illnessTitle: COPY[lang].unwell,
  });
  if (r.status === 'blocked') {
    const token = await ask(chat, p);
    return chat.reply(heldText(lang, r, now), [[{ text: COPY[lang].giveAnyway, data: `i:f:${token}` }], [{ text: COPY[lang].cancel, data: `i:x:${token}` }]]);
  }
  await clearState(chat.db, chat.chatId);
  return chat.reply(await loggedText(chat, r, who, now));
};

const writeDown = async (chat: Chat, memberId: string, at: Date, celsius: number | null, symptoms: Symptom[]) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const people = await loadPeople(chat.db);
  const person = people.find((x) => x.id === memberId);
  const r = await recordSymptoms(chat.db, {
    memberId,
    at,
    celsius,
    symptoms,
    by: firstName(chat.user.name),
    actor: chat.user.username,
    illnessTitle: titleFor(lang, celsius, symptoms),
  });
  const lines = [t.saidTemp(firstName(person?.name ?? ''), celsius, symptomsText(lang, symptoms), whenText(lang, at, new Date()), r.illness.title)];
  if (r.started) lines.push(t.started(r.illness.title));
  if (celsius != null) {
    const { ageMonths } = await guideFacts(chat.db, memberId, dayOf(at));
    if (seeDoctor(celsius, ageMonths)) lines.push(t.doctor);
  }
  return lines.join('\n');
};

/** The medicines a line could name: the family's own, then the ones the dose guide knows. */
const knownNames = async (chat: Chat, memberId: string | null) => {
  const [courses, logs] = await Promise.all([loadCourses(chat.db), loadAllDoses(chat.db)]);
  return knownMedicines(courses, logs, memberId).map((k) => k.name);
};

/** Handles a typed line once the person is known. */
const handleLine = async (chat: Chat, memberId: string, text: string, at: Date) => {
  const entry = parseQuickEntry(text, { now: at, known: await knownNames(chat, memberId) });
  const when = entry.day && entry.time ? instantAt(entry.day, entry.time) : at;
  const replies: string[] = [];
  if (entry.celsius != null || (entry.symptoms.length && !entry.medicine)) replies.push(await writeDown(chat, memberId, when, entry.celsius, entry.symptoms));
  if (replies.length) await chat.reply(replies.join('\n\n'));
  if (entry.medicine && entry.amount) {
    const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(entry.medicine);
    await giveNow(
      chat,
      { kind: 'give', memberId, name: m?.[1] || entry.medicine, generic: m?.[2] ?? null, amount: entry.amount, at: when.toISOString() },
      false,
    );
  }
};

/**
 * A plain message about being ill: a temperature ("38.6", "temp 38.6 cough") or a medicine with an amount ("paracetamol 2 mL"). Only
 * when it clearly is one (a temperature said to be one or next to a symptom, a medicine the family uses or the guide knows), so
 * "lunch 38.5" stays an expense. True when it was handled.
 */
export const quickIllness = async (chat: Chat, text: string): Promise<boolean> => {
  if (text.length > 200) return false;
  const known = await knownNames(chat, null);
  const entry = parseQuickEntry(text, { now: new Date(), known });
  const bare = /^\s*(?:t(?:emp(?:erature)?)?\s*[:=]?\s*)?\d{2}(?:[.,]\d)?\s*(?:°\s*c?|c)?\s*$/i.test(text);
  const saidTemp = entry.celsius != null && (bare || entry.symptoms.length > 0 || /temp|°|\bc\b|degree/i.test(text));
  const medicine = !!entry.medicine && !!entry.amount && (known.some((k) => k.toLowerCase() === entry.medicine?.toLowerCase()) || !!guideFor(entry.medicine));
  if (!saidTemp && !medicine) return false;
  const { person, people } = await whoIn(chat, text);
  const at = new Date();
  if (!person) {
    const token = await ask(chat, { kind: 'line', text, at: at.toISOString() });
    await chat.reply(COPY[chat.user.lang].whoFor, whoButtons(people, token));
    return true;
  }
  await handleLine(chat, person.id, text, at);
  return true;
};

// ---------- a pasted log ----------

const importPreview = async (chat: Chat, draft: IllnessImport, memberId: string, token: string) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const people = await loadPeople(chat.db);
  const who = firstName(people.find((p) => p.id === memberId)?.name ?? '');
  const title = draft.entries.some((e) => e.symptoms.includes('fever')) ? SYMPTOM_NAMES[lang].fever : t.unwell;
  const { plan, illness } = await planLogImport(chat.db, draft, memberId, firstName(chat.user.name), title);
  const adding = plan.doses.length + plan.checks.length;
  const now = new Date();
  const lines = [adding ? t.importTitle(adding, who) : t.importNone, illness ? t.importOn(illness.title) : t.importNew(title)];
  for (const row of plan.rows) {
    const e = row.entry;
    const saved = (row.check ?? 'saved') === 'saved' && (row.dose ?? 'saved') === 'saved';
    const when = e.timeKnown ? whenText(lang, row.at, now) : `${shortDay(lang, e.day)}, ${t.noTime}`;
    const what = [
      e.celsius != null ? `${e.celsius.toFixed(1)} °C` : '',
      symptomsText(lang, e.symptoms),
      e.medicine ? `💊 ${e.medicine}${e.amount ? ` ${e.amount}` : ''}${row.warning ? ` (${t.tooSoon})` : ''}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    lines.push(`${saved ? '✓' : '•'} ${e.timeKnown ? `${shortDay(lang, e.day)} ${when}` : when}: ${what}${saved ? ` (${t.already})` : ''}`);
  }
  for (const p of draft.precautions) lines.push(t.importCaution(p));
  for (const m of new Set(
    plan.courses
      .flatMap((c) => c.drugs)
      .filter((d) => guideFor(d.name, d.generic) && !parseStrength(d.strength))
      .map((d) => d.name),
  ))
    lines.push(t.importStrength(m));
  lines.push(t.importSpacing);
  return {
    text: lines.join('\n'),
    buttons: adding ? ([[{ text: t.importSave(adding), data: `i:s:${token}` }], [{ text: t.cancel, data: `i:x:${token}` }]] as Buttons) : undefined,
  };
};

/** A pasted illness log (JSON with dated entries): shown to check, saved on Save. True when it was one. */
export const maybeIllnessLog = async (chat: Chat, text: string): Promise<boolean> => {
  if (text.length < 40 || !/[{[]/.test(text) || !/"(date|day)"/.test(text)) return false;
  const draft = parseIllnessImport(text);
  if (!draft?.entries.length) return false;
  const { person, people } = await whoIn(chat, '');
  if (!person) {
    const token = await ask(chat, { kind: 'import', draft });
    await chat.reply(COPY[chat.user.lang].whoFor, whoButtons(people, token));
    return true;
  }
  const token = await ask(chat, { kind: 'import', draft, memberId: person.id });
  const v = await importPreview(chat, draft, person.id, token);
  await chat.reply(v.text, v.buttons);
  return true;
};

// ---------- answers and taps ----------

/** A typed answer while an illness question is open (a temperature that was asked for). True when it was taken. */
export const illnessAnswer = async (chat: Chat, text: string): Promise<boolean> => {
  const state = await current(chat);
  if (state?.pending.kind !== 'temp') return false;
  const entry = parseQuickEntry(text, { now: new Date(), known: [] });
  const bare = /^\s*\d{2}(?:[.,]\d)?\s*(?:°\s*c?|c)?\b/i.exec(text);
  const celsius = entry.celsius ?? (bare ? Number(bare[0].replace(',', '.').replace(/[^\d.]/g, '')) : null);
  if (celsius == null || celsius < 33 || celsius > 44) {
    await chat.reply(COPY[chat.user.lang].notTemp);
    return true;
  }
  await clearState(chat.db, chat.chatId);
  await chat.reply(await writeDown(chat, state.pending.memberId, new Date(), celsius, entry.symptoms));
  return true;
};

/** A tap on an illness button ("i:…"). */
export const illnessButton = async ({
  chat,
  messageId,
  m,
  ack,
}: {
  chat: Chat;
  messageId: number;
  m: RegExpExecArray;
  ack: (notice?: string) => Promise<unknown>;
}) => {
  const lang = chat.user.lang;
  const t = COPY[lang];
  const [what, a, b] = m[0].split(':').slice(1);
  await ack();
  const state = await current(chat);
  const same = state?.token === a;

  if (what === 'g') {
    const course = (await loadCourses(chat.db)).find((c) => c.id === a);
    const drug = course?.drugs[Number(b)];
    if (!course || !drug) return chat.reply(t.gone);
    return giveNow(
      chat,
      { kind: 'give', memberId: course.memberId, name: drug.name, generic: drug.generic, amount: drug.dose, at: new Date().toISOString() },
      false,
    );
  }
  if (what === 't') {
    const people = await loadPeople(chat.db);
    if (a && a !== '-') {
      const person = people.find((p) => p.id === a);
      if (!person) return chat.reply(t.gone);
      await ask(chat, { kind: 'temp', memberId: person.id });
      return chat.reply(t.askTemp(firstName(person.name)));
    }
    const kids = pickable(people);
    if (kids.length === 1) {
      await ask(chat, { kind: 'temp', memberId: kids[0].id });
      return chat.reply(t.askTemp(firstName(kids[0].name)));
    }
    const token = await ask(chat, { kind: 'line', text: '', at: new Date().toISOString() });
    return chat.reply(t.whoFor, whoButtons(people, token));
  }
  if (what === 'o' || what === 'a') {
    await editButtons(chat.chatId, messageId, []);
    return chat.reply(t.whatWhen);
  }
  if (what === 'r') {
    await editButtons(chat.chatId, messageId, []);
    return chat.reply(t.thanks);
  }
  if (what === 'y' || what === 'n') {
    const checks = await loadSymptoms(chat.db);
    const check = checks.find((c) => c.id === a);
    const now = new Date();
    const [illnesses, courses, logs] = await Promise.all([currentIllnesses(chat.db), loadCourses(chat.db), loadAllDoses(chat.db)]);
    const question = check
      ? missedDoseQuestions({ illnesses, courses, logs, checks, now: new Date(Math.max(now.getTime(), Date.parse(check.at) + 90 * 60_000)) }).find(
          (q) => q.check.id === check.id,
        )
      : null;
    await editButtons(chat.chatId, messageId, []);
    if (!check || !question) return chat.reply(t.answered);
    if (what === 'n') {
      await saveSymptom(chat.db, { ...check, noMedicine: true }, firstName(chat.user.name), { quiet: true });
      return chat.reply(t.noMedicine((check.celsius as number).toFixed(1), whenText(lang, new Date(check.at), now)));
    }
    const s = question.suggestion;
    if (!s) return chat.reply(t.whatWhen);
    const people = await loadPeople(chat.db);
    const who = firstName(people.find((p) => p.id === check.memberId)?.name ?? '');
    // The parent says it was given: it is written down at the time of the reading, whatever the spacing rules would have said.
    const r = await giveByName(chat.db, {
      memberId: check.memberId,
      name: s.drug.name,
      generic: s.drug.generic,
      amount: s.amount,
      strength: s.drug.strength,
      at: new Date(check.at),
      by: firstName(chat.user.name),
      actor: chat.user.username,
      force: true,
      illnessTitle: question.illness.title,
    });
    return r.status === 'logged' ? chat.reply(await loggedText(chat, r, who, now)) : chat.reply(t.gone);
  }
  if (what === 'd') {
    // The summary as a message to read or forward, then the same as a PDF to show or print at the clinic.
    const input = await reportInputOf(chat.db, a, lang, new Date());
    if (!input) return chat.reply(t.gone);
    await chat.reply(illnessReport(input));
    try {
      const pdf = await renderIllnessPdf(illnessSummary(input));
      await sendDocument(chat.chatId, illnessFileName(input.illness.title, input.who, input.illness.date), pdf, `📄 ${input.illness.title}`, 'application/pdf');
    } catch (e) {
      console.error('illness pdf', e);
    }
    return;
  }
  if (what === 'b') {
    const illness = (await currentIllnesses(chat.db)).find((i) => i.id === a);
    if (!illness) return chat.reply(t.gone);
    await recoverIllness(chat.db, illness, firstName(chat.user.name));
    await editButtons(chat.chatId, messageId, []);
    return chat.reply(t.recovered(illness.title));
  }
  if (!same || !state) return chat.reply(t.gone);
  const p = state.pending;
  if (what === 'x') {
    await clearState(chat.db, chat.chatId);
    await editButtons(chat.chatId, messageId, []);
    return chat.reply(t.cancelled);
  }
  if (what === 'f' && p.kind === 'give') {
    await editButtons(chat.chatId, messageId, []);
    return giveNow(chat, p, true);
  }
  if (what === 'w') {
    const person = pickable(await loadPeople(chat.db))[Number(b)];
    if (!person) return chat.reply(t.gone);
    await editButtons(chat.chatId, messageId, []);
    if (p.kind === 'line') {
      if (!p.text) {
        await ask(chat, { kind: 'temp', memberId: person.id });
        return chat.reply(t.askTemp(firstName(person.name)));
      }
      await clearState(chat.db, chat.chatId);
      return handleLine(chat, person.id, p.text, new Date(p.at));
    }
    if (p.kind === 'import') {
      const token = await ask(chat, { ...p, memberId: person.id });
      const v = await importPreview(chat, p.draft, person.id, token);
      return chat.reply(v.text, v.buttons);
    }
  }
  if (what === 's' && p.kind === 'import' && p.memberId) {
    await editButtons(chat.chatId, messageId, []);
    await clearState(chat.db, chat.chatId);
    const title = p.draft.entries.some((e) => e.symptoms.includes('fever')) ? SYMPTOM_NAMES[lang].fever : t.unwell;
    const r = await saveLogImport(chat.db, p.draft, p.memberId, firstName(chat.user.name), title);
    return chat.reply(r.saved ? t.importSaved(r.saved, r.illness?.title ?? title) : t.importNone);
  }
  return chat.reply(t.gone);
};
