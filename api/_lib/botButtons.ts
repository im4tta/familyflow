import { phnomPenhDate, toISODate } from '../../shared/dates.js';
import { isParent, type Role } from '../../shared/permissions.js';
import { EXPENSE_CATEGORIES } from '../../shared/types.js';
import { addressTap } from './botAddress.js';
import { choreTap } from './botChores.js';
import { type Chat, COPY, describeExpense, entryButtons, type Lang, linkedUser, log, replier } from './botCommon.js';
import { categoryButtons, describeRef, splitRef } from './botEntries.js';
import { flowButton, flowTapNotice } from './botFlows.js';
import { illnessButton } from './botIllness.js';
import { medicalTap } from './botMedical.js';
import { medicineTap } from './botMedicine.js';
import { dropPending, takePending } from './botPending.js';
import { pocketTap } from './botPocket.js';
import { isPref, prefButtons, togglePref } from './botPrefs.js';
import { shoppingTap } from './botShopping.js';
import type { Db } from './db.js';
import { remove } from './models.js';
import { buildReport, isPeriod, reportButtons, reportCsv } from './report.js';
import { answerButton, editButtons, editMessage, sendDocument, sendMessage } from './telegram.js';
import { answerTelegramSignIn } from './telegramSignIn.js';

/**
 * Taps on inline buttons. Each button carries a short code ("f:…" a guided entry, "a:…" the address, "r:…" a report, "n:…" a
 * notification toggle, "dx:/dn:" delete or keep, "u:/c:/s:/b:" under a saved entry); ROUTES says which code goes where, so a new
 * kind of button is one line here and one function.
 *
 * Every tap is acknowledged at once (so the button stops spinning) and the work follows. If anything goes wrong the person is
 * told what, in the chat: a tap that does nothing and says nothing is the worst way to fail.
 */

/** The part of Telegram's callback_query the bot reads. */
interface ButtonTap {
  id: string;
  data?: string;
  message?: { message_id: number; chat: { id: number; type: string } };
}

/** What a button's handler gets. */
interface Tap {
  chat: Chat;
  /** The message the button sits under (to edit it). */
  messageId: number;
  data: string;
  /** The groups of the route's pattern. */
  m: RegExpExecArray;
  /** Answers the tap (Telegram allows one answer), with a short notice when there is one. */
  ack: (notice?: string) => Promise<unknown>;
}

type Route = [pattern: RegExp, handler: (tap: Tap) => Promise<unknown>];

// ---------- the handlers ----------

/** A guided entry: tapping an answer sends it; the question loses its buttons so it cannot be answered twice. */
const flowTap = async ({ chat, messageId, data, ack }: Tap) => {
  const notice = await flowTapNotice(chat, data);
  await ack(notice);
  if (notice) return;
  await editButtons(chat.chatId, messageId, []);
  const late = await flowButton(chat, data);
  if (late) await chat.reply(late);
};

const addressButton = async ({ chat, messageId, data, ack }: Tap) => {
  await ack();
  await addressTap(chat, messageId, data);
};

const medicalButton = async ({ chat, data, ack }: Tap) => {
  await ack();
  await medicalTap(chat, data, toISODate(phnomPenhDate()));
};

const pocketButton = async ({ chat, messageId, data, ack }: Tap) => {
  await ack();
  await pocketTap(chat, messageId, data);
};

const shoppingButton = async ({ chat, messageId, data, ack }: Tap) => {
  await ack();
  await shoppingTap(chat, messageId, data);
};

const medicineButton = async ({ chat, messageId, data, ack }: Tap) => {
  await ack();
  await medicineTap(chat, messageId, data);
};

const choreButton = async ({ chat, messageId, data, ack }: Tap) => {
  await ack();
  await choreTap(chat, messageId, data);
};

const reportTap = async ({ chat, messageId, m, ack }: Tap) => {
  await ack();
  if (!isPeriod(m[2])) return;
  const lang = chat.user.lang;
  if (m[1]) {
    const file = await reportCsv(chat.db, lang, m[2]);
    await sendDocument(chat.chatId, file.fileName, file.content, file.caption);
  } else await editMessage(chat.chatId, messageId, await buildReport(chat.db, lang, m[2]), reportButtons(lang, m[2]));
};

const prefTap = async ({ chat, messageId, m, ack }: Tap) => {
  await ack();
  if (!isPref(m[1])) return;
  await editButtons(chat.chatId, messageId, prefButtons(chat.user.lang, await togglePref(chat.db, chat.chatId, m[1]), chat.user.role));
};

/** Delete / Keep for a record the AI asked about. Only this chat's own, unexpired question can delete. */
const deleteTap = async ({ chat, messageId, m, ack }: Tap) => {
  const t = COPY[chat.user.lang];
  // Answering removes the buttons, so a question is answered once.
  await ack();
  await editButtons(chat.chatId, messageId, []);
  if (m[1] === 'n') {
    await dropPending(chat.db, chat.chatId, m[2]);
    return chat.reply(t.keptIt);
  }
  const pending = await takePending(chat.db, chat.chatId, m[2]);
  if (pending?.action !== 'delete') return chat.reply(t.deleteExpired);
  await remove(chat.db, pending.data.resource, pending.data.id);
  return chat.reply(t.deleted(pending.data.label));
};

/** Under a saved entry: undo it, pick another category, or go back. Only entries this chat made in the last week can be changed. */
const entryTap = async ({ chat, messageId, m, ack }: Tap) => {
  const { db, user } = chat;
  const t = COPY[user.lang];
  const [, action, rest] = m;
  const cut = rest.lastIndexOf(':');
  const ref = action === 's' ? rest.slice(0, cut) : rest;
  const category = action === 's' ? rest.slice(cut + 1) : '';
  const [saved] = await db.query<{ id: string }>(
    `SELECT id FROM telegram_log WHERE chat_id = $1 AND role = 'saved' AND text = $2 AND created_at > now() - interval '7 days'`,
    [chat.chatId, ref],
  );
  if (!saved) return ack(t.tooOld);
  await ack();
  const [resource, id] = splitRef(ref);

  if (action === 'u') {
    const what = await describeRef(db, resource, id);
    await remove(db, resource, id);
    await db.query(`DELETE FROM telegram_log WHERE id = $1`, [saved.id]);
    await editMessage(chat.chatId, messageId, what ? t.undone(what) : t.nothingToUndo);
  } else if (action === 'c' && resource === 'expenses') {
    await editButtons(chat.chatId, messageId, categoryButtons(user.lang, ref));
  } else if (action === 'b') {
    await editButtons(chat.chatId, messageId, entryButtons(user.lang, ref, resource === 'expenses'));
  } else if (action === 's' && resource === 'expenses' && (EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
    const [row] = await db.query(`UPDATE expenses SET category = $1 WHERE id = $2 RETURNING title, amount, currency, category, location, date`, [category, id]);
    if (row)
      await editMessage(
        chat.chatId,
        messageId,
        t.quickSaved(
          describeExpense(
            { title: row.title, amount: Number(row.amount), currency: row.currency, category: row.category, location: row.location, date: row.date },
            user.lang,
          ),
        ),
        entryButtons(user.lang, ref),
      );
  }
};

/** Tried in this order; a tap that matches nothing is only answered. */
const ROUTES: Route[] = [
  [/^(?:x|f:.*)$/, flowTap],
  [
    /^L:[yn]:/,
    ({ chat, messageId, data, ack }) => ack().then(() => answerTelegramSignIn(chat.db, chat.chatId, messageId, data, chat.user.username, chat.user.lang)),
  ],
  [/^a:/, addressButton],
  [/^k:/, choreButton],
  [/^v:/, medicalButton],
  [/^p:[ad]:/, pocketButton],
  [/^s:b:/, shoppingButton],
  [/^m:/, medicineButton],
  [/^i:[gtbxfwsdyonra]:[\w-]*(?::[\w-]+)?$/, illnessButton],
  [/^r:(csv:)?(\w+)$/, reportTap],
  [/^n:(\w+)$/, prefTap],
  [/^d([xn]):([\w-]{6,24})$/, deleteTap],
  [/^([ucsb]):(.+)$/, entryTap],
];

/**
 * What each role may tap. A parent has every button; a child the address and the Done / Snooze / back buttons of a task; a guest the
 * address. Everything else (expense, report, delete, notification and guided-entry buttons) only answers "not for this account": the
 * buttons are not shown to them, and a tap forged from an old message does nothing.
 */
// Everyone may answer a sign-in question for their own account.
const tapAllowed = (role: Role, data: string) => isParent(role) || /^a:|^L:[yn]:/.test(data) || (role === 'Child' && /^k:[dzb]:/.test(data));

export const handleButton = async (db: Db, updateId: number, tap: ButtonTap) => {
  let acked = false;
  const ack = (notice?: string) => {
    if (acked) return Promise.resolve();
    acked = true;
    return answerButton(tap.id, notice);
  };
  const chatId = tap.message?.chat.id;
  try {
    if (!tap.message) return await ack();
    const [entry] = await log(db, tap.message.chat.id, 'user', `[button] ${tap.data ?? ''}`, updateId);
    if (!entry) return;
    const user = await linkedUser(db, tap.message.chat.id);
    if (!user) return await ack();
    const chat: Chat = { db, chatId: tap.message.chat.id, user, reply: replier(db, tap.message.chat.id) };
    const data = tap.data ?? '';
    if (!tapAllowed(user.role, data)) return await ack(COPY[user.lang].restricted);
    for (const [pattern, handler] of ROUTES) {
      const m = pattern.exec(data);
      if (m) {
        await handler({ chat, messageId: tap.message.message_id, data, m, ack });
        return;
      }
    }
    await ack();
  } catch (e) {
    console.error('Telegram button failed', e);
    // The tap may already be answered; the chat always hears what went wrong (only connected family chats get here).
    const lang: Lang = chatId ? ((await linkedUser(db, chatId).catch(() => null))?.lang ?? 'km') : 'km';
    const t = COPY[lang];
    await ack(t.buttonFailed);
    if (chatId) await sendMessage(chatId, `${t.error}\n\n(${(e instanceof Error ? e.message : String(e)).slice(0, 300)})`).catch(() => {});
  }
};
