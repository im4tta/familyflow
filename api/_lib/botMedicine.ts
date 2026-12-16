import { clockOf, clockText, type Drug, type MedCourse, okFrom, type Slot } from '../../shared/medicine.js';
import { renderNotification } from '../../shared/notifCopy.js';
import { type Chat, type Lang, log } from './botCommon.js';
import { COPY, firstName, reasonText, whenText } from './botMedicineCopy.js';
import {
  answerDoseEdit,
  answerEarlier,
  askRemoveDose,
  earlierChoice,
  removeDoseTap,
  showDay,
  showDose,
  showHistory,
  startDoseEdit,
  startEarlier,
} from './botMedicineHistory.js';
import { attachmentsOf, intakeAnswer, intakeChoice, savePlan, startIntake } from './botMedicineIntake.js';
import {
  answerDrugEdit,
  answerGapHours,
  askDeletePlan,
  askRemoveDrug,
  deletePlan,
  manageChoice,
  removeDrug,
  showDrug,
  showGaps,
  showIllnessPicker,
  showPlan,
  showPlans,
  startDrugEdit,
  startGapAdd,
  startGapEdit,
  stopPlan,
} from './botMedicineManage.js';
import { currentMed, forgetMed } from './botMedicineState.js';
import { dataFor, show, view } from './botMedicineView.js';
import type { Db } from './db.js';
import { giveDose, loadCourses, loadDoses } from './medicine.js';
import { type Buttons, editButtons, editMessage, sendMessage, telegramConfigured } from './telegram.js';

/**
 * 💊 Medicine in the bot (parents only), in English and Khmer. /medicine (and the 💊 key of the menu) shows each plan with where every
 * medicine stands and a button to give it; a reminder for a planned dose arrives with ✅ Given and ⏭ Skip under it. A dose the spacing
 * rules say is too soon is not written down until the person taps "Give anyway". Under the plan are 📅 History (every dose, day by day,
 * each one can be changed or removed), ⚙️ Manage (stop, resume or delete a plan, link it to an illness, change a medicine, the hours
 * between medicines) and ➕ Add prescription (pasted text, a photo or a file, checked before it is saved). The rules and the plan are
 * the app's (shared/medicine.ts); the plans and doses are the same records.
 *
 * Buttons carry "m:<what>:…". "m:g|f|s:<plan>:<medicine number>:<planned time HHMM, or ->" give, give anyway, skip; the rest are
 * listed in `medicineTap`. A question that waits for a typed answer keeps its state in api/_lib/botMedicineState.ts, and its buttons
 * carry that question's token ("m:k:<token>:<choice>").
 */

/** The morning lines: what is planned today, per person ("💊 Vichea today: Fluvir 7:30 AM, 7:30 PM · Pediarius 6:00 PM"). */
export const medicineLine = (lang: Lang, name: string, drugs: { name: string; times: string[] }[]) =>
  COPY[lang].today(name, drugs.map((d) => `${d.name} ${d.times.map((x) => clockText(x, lang)).join(', ')}`).join(' · '));

export const showMedicine = async (chat: Chat) => {
  const shown = await view(chat.db, chat.user.lang);
  await chat.reply(shown.text, shown.buttons);
  await log(chat.db, chat.chatId, 'bot', '[medicine]');
};

/** A tap on a medicine: give (g), give anyway (f) or skip (s). */
const giveTap = async (chat: Chat, messageId: number, what: string, courseId: string, idx: string, rawSlot: string) => {
  const t = COPY[chat.user.lang];
  const course = (await loadCourses(chat.db)).find((c) => c.id === courseId);
  const drug = course?.drugs[Number(idx)];
  if (!course || !drug) return void (await chat.reply(t.gone));
  const slot = rawSlot === '-' ? null : `${rawSlot.slice(0, 2)}:${rawSlot.slice(2)}`;
  const now = new Date();

  const result = await giveDose(chat.db, {
    courseId,
    drugId: drug.id,
    by: firstName(chat.user.name),
    actor: chat.user.username,
    force: what === 'f',
    skipped: what === 's',
    slot,
    at: now,
  });
  if (result.status === 'unknown') return void (await chat.reply(t.gone));
  if (result.status === 'blocked') {
    const why = result.blocks.map((b) => reasonText(chat.user.lang, b, drug, course.drugs, now)).join(' ');
    const anyway = dataFor('f', course, drug, slot);
    return void (await chat.reply(`${t.tooSoon(drug.name)}\n${why}`, anyway ? [[{ text: t.giveAnyway, data: anyway }]] : undefined));
  }
  if (what === 's') return void (await editMessage(chat.chatId, messageId, t.skipped(drug.name), []));
  const next = drug.kind === 'asNeeded' ? okFrom(course, drug, [...(await loadDoses(chat.db, [course.id]))], now) : null;
  const confirmation = [
    t.given(drug.name, clockText(clockOf(now), chat.user.lang), firstName(chat.user.name)),
    next ? t.nextDose(drug.name, whenText(chat.user.lang, next, now)) : '',
  ]
    .filter(Boolean)
    .join('\n');
  // From a reminder the message becomes the confirmation; from the list the list is shown again, up to date.
  const refreshed = slot ? null : await view(chat.db, chat.user.lang, now);
  await editMessage(chat.chatId, messageId, refreshed ? `${confirmation}\n\n${refreshed.text}` : confirmation, refreshed?.buttons ?? []);
};

/** A tap on a button of a question that waits for an answer ("m:k:<token>:<choice>"). */
const choiceTap = async (chat: Chat, messageId: number, rest: string) => {
  const t = COPY[chat.user.lang];
  const m = /^([^:]+):(.+)$/.exec(rest);
  const med = m ? await currentMed(chat) : null;
  if (!m || !med || med.ask !== m[1]) return void (await chat.reply(t.old));
  const choice = m[2];
  if (choice === 'x') {
    await forgetMed(chat);
    return void (await show(chat, messageId, t.cancelled, []));
  }
  if (med.step.startsWith('earlier-')) {
    await editButtons(chat.chatId, messageId, []);
    return void (await earlierChoice(chat, med, choice));
  }
  if (med.step === 'who') return void (await intakeChoice(chat, messageId, med, choice));
  return void (await manageChoice(chat, messageId, med, choice));
};

/** Every tap of the medicine screens. */
export const medicineTap = async (chat: Chat, messageId: number, data: string) => {
  const give = /^m:([gfs]):([^:]+):(\d+):(-|\d{4})$/.exec(data);
  if (give) return giveTap(chat, messageId, give[1], give[2], give[3], give[4]);
  const m = /^m:([a-zA-Z]+)(?::(.*))?$/.exec(data);
  if (!m) return;
  const verb = m[1];
  const rest = m[2] ?? '';
  const [first, second] = rest.split(':');
  const n = Number(second);
  switch (verb) {
    case 'o': {
      const hub = await view(chat.db, chat.user.lang);
      return void (await show(chat, messageId, hub.text, hub.buttons));
    }
    case 'h':
      return void (await showHistory(chat, messageId));
    case 'd':
      return void (await showDay(chat, messageId, rest));
    case 'v':
      return void (await showDose(chat, messageId, rest));
    case 'xt':
    case 'xa':
    case 'xn':
      return void (await startDoseEdit(chat, verb, rest));
    case 'xr':
      return void (await askRemoveDose(chat, messageId, rest));
    case 'xR':
      return void (await removeDoseTap(chat, messageId, rest));
    case 'l':
      return void (await startEarlier(chat, first, n));
    case 'k':
      return void (await choiceTap(chat, messageId, rest));
    case 'c':
      return void (await (rest ? showPlan(chat, messageId, rest) : showPlans(chat, messageId)));
    case 'cs':
    case 'cr':
      return void (await stopPlan(chat, messageId, rest, verb === 'cs'));
    case 'cd':
      return void (await askDeletePlan(chat, messageId, rest));
    case 'cD':
      return void (await deletePlan(chat, messageId, rest));
    case 'ci':
      return void (await showIllnessPicker(chat, messageId, rest));
    case 'e':
      return void (await showDrug(chat, messageId, first, n));
    case 'ed':
    case 'et':
    case 'ey':
    case 'eg':
      return void (await startDrugEdit(chat, verb, first, n));
    case 'er':
      return void (await askRemoveDrug(chat, messageId, first, n));
    case 'eR':
      return void (await removeDrug(chat, messageId, first, n));
    case 'q':
      return void (await showGaps(chat, messageId, rest));
    case 'qe':
      return void (await startGapEdit(chat, first, n));
    case 'qa':
      return void (await startGapAdd(chat, messageId, rest));
    case 'a':
      return void (await startIntake(chat, messageId));
    case 'as':
      return void (await savePlan(chat, messageId, rest));
  }
};

/** The typed answer (text, a photo or a file) to the question a medicine screen is waiting on. */
export const medicineAnswer = async (chat: Chat, input: { text: string; msg: Parameters<typeof attachmentsOf>[0] }) => {
  const med = await currentMed(chat);
  if (!med) return false;
  const attached = med.step === 'paste' ? await attachmentsOf(input.msg) : { text: '', images: [] };
  const text = [input.text, attached.text].filter(Boolean).join('\n').trim();
  switch (med.step) {
    case 'paste':
    case 'fill':
      await intakeAnswer(chat, med, { text, images: attached.images });
      break;
    case 'dose-time':
    case 'dose-amount':
    case 'dose-note':
      await (text ? answerDoseEdit(chat, med, text) : chat.reply(COPY[chat.user.lang].tapChoice));
      break;
    case 'earlier-when':
    case 'earlier-amount':
      await (text ? answerEarlier(chat, med, text) : chat.reply(COPY[chat.user.lang].tapChoice));
      break;
    case 'drug-dose':
    case 'drug-times':
    case 'drug-days':
    case 'drug-gap':
      await (text ? answerDrugEdit(chat, med, text) : chat.reply(COPY[chat.user.lang].tapChoice));
      break;
    case 'gap-hours':
      await (text ? answerGapHours(chat, med, text) : chat.reply(COPY[chat.user.lang].tapChoice));
      break;
    default:
      await chat.reply(COPY[chat.user.lang].tapChoice);
  }
  return true;
};

/** Sends a planned dose's reminder to the parents' chats that have medicine reminders on, with ✅ Given and ⏭ Skip under it. */
export const sendDoseReminder = async (db: Db, input: { course: MedCourse; drug: Drug; slot: Slot; stage: 'due' | 'late'; name: string }): Promise<void> => {
  if (!telegramConfigured()) return;
  const chats = await db.query<{ chat_id: string; language: string | null }>(
    `SELECT t.chat_id, a.language FROM telegram_chats t JOIN users u ON u.username = t.username LEFT JOIN app_settings a ON a.user_id = t.username
     WHERE u.role IN ('Admin', 'User') AND coalesce((t.prefs->>'medicine')::boolean, true)`,
  );
  const given = dataFor('g', input.course, input.drug, input.slot.slot);
  const skip = dataFor('s', input.course, input.drug, input.slot.slot);
  for (const c of chats) {
    const lang: Lang = c.language === 'en' ? 'en' : 'km';
    const body = renderNotification(lang, input.stage === 'due' ? 'medDue' : 'medLate', {
      title: input.drug.name,
      name: input.name,
      amount: input.drug.dose,
      time: input.slot.slot,
    }).body;
    const buttons: Buttons | undefined =
      given && skip
        ? [
            [
              { text: COPY[lang].btnGiven, data: given },
              { text: COPY[lang].btnSkip, data: skip },
            ],
          ]
        : undefined;
    await sendMessage(Number(c.chat_id), `💊 ${body}`, buttons).catch((e) => console.error('Telegram medicine reminder failed', e));
  }
};
