import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { rielOf } from '../../shared/constants.js';
import { monthsBetween, parseISODate, phnomPenhDate, toISODate } from '../../shared/dates.js';
import { vaccineLabel } from '../../shared/notifCopy.js';
import { isParent, isRole, type Role } from '../../shared/permissions.js';
import { isSpend, monthSpent } from '../../shared/spending.js';
import { readStatementBytes } from '../../shared/spreadsheet.js';
import {
  findDuplicates,
  findManualMatches,
  isFamilyTransfer,
  learnCategories,
  lineId,
  parseStatement,
  statementId,
  statementLink,
  suggestCategory,
  toExpense,
} from '../../shared/statement.js';
import { rielPerM3, unpaidBill, usedM3 } from '../../shared/water.js';
import { assistantProvider } from './aiProvider.js';
import { announceStatement } from './announce.js';
import { rememberOrigin } from './appOrigin.js';
import { AssistantError, runAssistant, upcoming } from './assistant.js';
import { showAddress, showEmergency, showWifi } from './botAddress.js';
import { handleButton } from './botButtons.js';
import { showTasks } from './botChores.js';
import {
  type Chat,
  COPY,
  categoryLabel,
  EXPENSE_COLUMNS,
  entryButtons,
  expenseFromRow,
  type Lang,
  type Linked,
  linkedUser,
  log,
  mainMenu,
  menuAction,
  money,
  replier,
  usd,
} from './botCommon.js';
import { undo } from './botEntries.js';
import { answerFlow, clearState, loadState, quickExpense, saveGrowth, startFlow } from './botFlows.js';
import { illnessAnswer, maybeIllnessLog, quickIllness, showSick } from './botIllness.js';
import { showMedicalPicker } from './botMedical.js';
import { medicineAnswer, showMedicine } from './botMedicine.js';
import { maybeIntake } from './botMedicineIntake.js';
import { attachPlace } from './botPlace.js';
import { askForMoney, showPocket } from './botPocket.js';
import { prefButtons, prefsOf } from './botPrefs.js';
import { showOwing } from './botSharedCosts.js';
import { buy, showShoppingList } from './botShopping.js';
import { briefLines, loadBriefExtras } from './briefExtras.js';
import { checkBudget, monthSpending } from './budget.js';
import type { Db } from './db.js';
import { attentionLines, loadAttention } from './familyAttention.js';
import { loadUpcoming } from './familyDates.js';
import { afterResponse, HttpError, type Req, type Res, sendJson } from './http.js';
import { loadLoans } from './loans.js';
import { importStatement, loadBootstrap } from './models.js';
import { parseQuickExpense, parseQuickGrowth, type QuickGrowth } from './quickEntry.js';
import { periodButtons } from './report.js';
import { type Buttons, downloadFile, ensureCommandMenu, ensureWebhookUpdates, secretMatches, sendMessage, sendTyping, telegramConfigured } from './telegram.js';
import { askTelegramSignIn } from './telegramSignIn.js';

/**
 * What happens when someone messages the bot. Only chats connected from Settings → Telegram can see or change anything;
 * everyone else gets a one-line explanation. Telegram is answered straight away and the work continues in the background.
 */

const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat: z.object({ id: z.number().int(), type: z.string(), first_name: z.string().optional(), username: z.string().optional() }),
      from: z.object({ language_code: z.string().optional() }).optional(),
      text: z.string().optional(),
      caption: z.string().optional(),
      location: z.object({ latitude: z.number(), longitude: z.number() }).optional(),
      photo: z.array(z.object({ file_id: z.string(), file_size: z.number().optional() })).optional(),
      voice: z.object({ file_id: z.string(), file_size: z.number().optional(), duration: z.number().optional(), mime_type: z.string().optional() }).optional(),
      document: z
        .object({ file_id: z.string(), file_name: z.string().optional(), mime_type: z.string().optional(), file_size: z.number().optional() })
        .optional(),
      forward_origin: z
        .object({
          sender_user: z.object({ first_name: z.string().optional() }).optional(),
          sender_user_name: z.string().optional(),
          chat: z.object({ title: z.string().optional() }).optional(),
        })
        .optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      message: z.object({ message_id: z.number().int(), chat: z.object({ id: z.number().int(), type: z.string() }) }).optional(),
    })
    .optional(),
});
type Message = NonNullable<z.infer<typeof updateSchema>['message']>;

const MESSAGES_PER_HOUR = 60;

/** What a child or a guest may ask the bot for (a command or a menu key). Anything else gets the "use the buttons" answer. */
const RESTRICTED_OK: Partial<Record<Role, string[]>> = {
  Guest: ['start', 'help', 'menu', 'unlink', 'cancel', 'address', 'emergency', 'wifi'],
  Child: ['start', 'help', 'menu', 'unlink', 'cancel', 'address', 'emergency', 'wifi', 'tasks', 'pocket', 'ask'],
};

const helpFor = (lang: Lang, role: Role) => (isParent(role) ? COPY[lang].help : role === 'Child' ? COPY[lang].helpChild : COPY[lang].helpGuest);
const MAX_IMAGE_BYTES = 4_000_000;
const MAX_FILE_BYTES = 10_000_000;
// A spoken message, not a recording of a meeting: two minutes is plenty for an expense or a measurement.
const MAX_VOICE_SECONDS = 120;
const MAX_VOICE_BYTES = 4_000_000;

const describe = (m: Message) =>
  [
    m.location ? '[location]' : '',
    m.photo ? '[photo]' : '',
    m.voice ? '[voice]' : '',
    m.document ? `[file ${m.document.file_name ?? ''}]` : '',
    m.text ?? m.caption ?? '',
  ]
    .filter(Boolean)
    .join(' ');

/** POST /api/telegram/webhook: Telegram calls this for every message the bot receives. */
export const telegramWebhook = async (db: Db, req: Req, res: Res) => {
  if (!telegramConfigured()) throw new HttpError(404, 'Not found');
  if (!secretMatches(req.headers['x-telegram-bot-api-secret-token'])) throw new HttpError(401, 'Unauthorized');
  rememberOrigin(req);
  const update = updateSchema.safeParse(req.body);
  // Checked on every update (at most once an hour per instance): a webhook that never receives taps leaves buttons dead.
  if (update.success) await afterResponse(repairButtons(db, update.data.message?.chat.type === 'private' ? update.data.message.chat.id : null));
  if (update.success && update.data.message?.chat.type === 'private') await afterResponse(handleMessage(db, update.data.update_id, update.data.message));
  else if (update.success && update.data.callback_query?.message?.chat.type === 'private')
    await afterResponse(handleButton(db, update.data.update_id, update.data.callback_query));
  sendJson(res, 200, { ok: true });
};

/** Makes sure Telegram sends button taps; when it had to fix that, the chat that just wrote is told the buttons work now. */
const repairButtons = async (db: Db, chatId: number | null) => {
  // The "/" menu is kept in step with the commands the bot answers (once an hour), so a deploy is enough to update it.
  await ensureCommandMenu();
  if (!(await ensureWebhookUpdates()) || chatId === null) return;
  const linked = await linkedUser(db, chatId);
  if (linked) await sendMessage(chatId, COPY[linked.lang].buttonsOn, mainMenu(linked.lang, linked.role)).catch(() => {});
};

const handleMessage = async (db: Db, updateId: number, msg: Message) => {
  const chatId = msg.chat.id;
  // Telegram retries an update it thinks failed; the update id makes sure each message is handled once.
  const [entry] = await log(db, chatId, 'user', describe(msg), updateId);
  if (!entry) return;
  const linked = await linkedUser(db, chatId);
  const lang: Lang = linked?.lang ?? (msg.from?.language_code === 'km' ? 'km' : 'en');
  const t = COPY[lang];
  const reply = replier(db, chatId);

  try {
    const text = (msg.text ?? msg.caption ?? '').trim();
    const command = /^\/(\w+)(?:@\w+)?(?:\s+(\S+))?/.exec(text);
    // A phone keyboard capitalises what follows a slash ("/Today", "/Medicine"): a command is the same in any case.
    const word = command?.[1].toLowerCase();
    // A browser asking to sign in with Telegram (only a connected chat can say yes).
    if (word === 'start' && command?.[2]?.startsWith('login_')) {
      if (!linked) return await reply(t.notLinked);
      return await askTelegramSignIn(db, command[2].slice('login_'.length), linked.lang, reply);
    }
    if (word === 'start' && command?.[2]) {
      const answer = await link(db, chatId, msg, command[2], lang);
      const now = await linkedUser(db, chatId);
      return await reply(answer, now ? mainMenu(now.lang, now.role) : undefined);
    }
    if (!linked) return await reply(t.notLinked);
    const chat: Chat = { db, chatId, user: linked, reply };

    // A command or a menu key always starts afresh, so nobody gets stuck inside a question.
    const action = menuAction(text);
    if (command || action) {
      const open = await clearState(db, chatId);
      if (word === 'cancel') return await reply(open ? t.cancelled : t.nothingToCancel);
    }
    const what = action ?? word;
    // A child or a guest gets the few things on their menu and nothing else: not the assistant (which reads the family's records),
    // not photos or files, not the commands that show money or health.
    if (!isParent(linked.role) && !(RESTRICTED_OK[linked.role] ?? []).includes(what ?? '')) return await reply(t.restricted, mainMenu(lang, linked.role));
    // 📍 Place (a shared location) goes on the expense just recorded.
    if (msg.location) return await attachPlace(chat, msg.location);
    switch (what) {
      case 'start':
      case 'help':
        return await reply(helpFor(lang, linked.role), mainMenu(lang, linked.role));
      case 'menu':
        return await reply(t.menuHint, mainMenu(lang, linked.role));
      case 'unlink':
        await db.query(`DELETE FROM telegram_chats WHERE chat_id = $1`, [chatId]);
        return await reply(t.unlinked);
      case 'today':
        return await reply(await today(db, linked));
      case 'spent':
        return await reply(await spent(db, linked));
      case 'water':
        return await reply(await water(db, linked));
      case 'dates':
        return await reply(await dates(db, linked));
      case 'address':
        return await showAddress(chat);
      case 'tasks':
        return await showTasks(chat);
      case 'emergency':
        return await showEmergency(chat);
      case 'medical':
        return await showMedicalPicker(chat);
      case 'split':
      case 'owe':
        return await showOwing(chat);
      case 'pocket':
        return await showPocket(chat);
      case 'buy':
        return await buy(chat, text);
      case 'list':
        return await showShoppingList(chat);
      case 'medicine':
        return await showMedicine(chat);
      case 'sick':
        return await showSick(chat);
      case 'ask':
        return await askForMoney(chat, text);
      case 'wifi':
        return await showWifi(chat);
      case 'report':
        return await reply(t.pickPeriod, periodButtons(lang));
      case 'notify':
        return await reply(t.notifyTitle, prefButtons(lang, await prefsOf(db, chatId), linked.role));
      case 'undo':
        return await reply(await undo(db, chatId, linked));
      case 'expense':
      case 'growth':
      case 'health':
        return await startFlow(chat, what);
    }

    // A slash word the bot does not know is answered here, not passed on as a question to the AI.
    if (command && !action) return await reply(t.unknownCommand(`/${word}`), mainMenu(lang, linked.role));

    // In the middle of a guided entry, a typed message answers its question (a file or a photo leaves it).
    const doc = msg.document;
    const plain = !doc && !msg.photo && !msg.voice && !msg.forward_origin;
    const state = command ? null : await loadState(db, chatId);
    // A medicine question (a time, an amount, a prescription as text, a photo or a file) takes whatever is sent next.
    if (state?.flow === 'medicine' && (await medicineAnswer(chat, { text, msg }))) return;
    // An illness question (a temperature that was asked for) takes the typed answer.
    if (state?.flow === 'illness' && plain && text && (await illnessAnswer(chat, text))) return;
    if (state && plain && text) return await answerFlow(chat, state, text);
    if (state) await clearState(db, chatId);

    const [{ n }] = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM telegram_log WHERE chat_id = $1 AND role = 'user' AND created_at > now() - interval '1 hour'`,
      [chatId],
    );
    if (Number(n) > MESSAGES_PER_HOUR) return await reply(t.slowDown);

    if (doc && /\.(xlsx|csv)$/i.test(doc.file_name ?? '')) return await reply(await statementFile(db, linked, doc));

    // Being ill needs no AI either: a pasted illness log is shown to check, "38.6 cough" is a temperature, "paracetamol 2 mL" a dose.
    // Before spending, so "38.6 cough" is never an expense of $38.60.
    if (plain && text && (await maybeIllnessLog(chat, text))) return;
    if (plain && text && (await quickIllness(chat, text))) return;

    // Plain spending ("coffee 2.50") needs no AI: saved straight away, free, and working even when the AI is busy.
    const growth = plain ? parseQuickGrowth(text) : null;
    if (growth && (await quickGrowth(chat, growth))) return;
    const quick = plain ? parseQuickExpense(text) : null;
    if (quick) return await quickExpense(chat, quick);

    // A pasted prescription summary is offered for checking straight away: it needs no AI.
    if (plain && text && (await maybeIntake(chat, text))) return;

    if (!assistantProvider()) return await reply(t.noAi);
    await sendTyping(chatId);

    const images: { mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }[] = [];
    const photo = msg.photo?.filter((p) => (p.file_size ?? 0) <= MAX_IMAGE_BYTES).at(-1);
    if (photo) images.push({ mediaType: 'image/jpeg', data: Buffer.from(await downloadFile(photo.file_id)).toString('base64') });
    else if (doc && /^image\/(jpeg|png|webp)$/.test(doc.mime_type ?? '') && (doc.file_size ?? 0) <= MAX_IMAGE_BYTES)
      images.push({ mediaType: doc.mime_type as 'image/jpeg', data: Buffer.from(await downloadFile(doc.file_id)).toString('base64') });

    // A voice message goes to Gemini as audio (Khmer or English); Claude cannot listen.
    const audio: { mediaType: string; data: string }[] = [];
    const voice = msg.voice;
    if (voice) {
      if (assistantProvider() !== 'gemini') return await reply(t.voiceNeedsGemini);
      if ((voice.duration ?? 0) > MAX_VOICE_SECONDS || (voice.file_size ?? 0) > MAX_VOICE_BYTES) return await reply(t.voiceTooLong);
      const type = /^audio\/(ogg|mpeg|mp3|wav|x-wav|flac|aac|mp4)$/.test(voice.mime_type ?? '') ? (voice.mime_type as string) : 'audio/ogg';
      audio.push({ mediaType: type, data: Buffer.from(await downloadFile(voice.file_id)).toString('base64') });
    }

    const origin = msg.forward_origin;
    const from = origin && (origin.sender_user?.first_name ?? origin.sender_user_name ?? origin.chat?.title ?? 'someone');
    const recent = await db.query<{ role: 'user' | 'bot'; text: string }>(
      `SELECT role, text FROM (SELECT id, role, text FROM telegram_log WHERE chat_id = $1 AND id < $2 AND role IN ('user', 'bot') AND created_at > now() - interval '3 hours'
       ORDER BY id DESC LIMIT 8) r ORDER BY id`,
      [chatId, entry.id],
    );
    const saved: string[] = [];
    const confirmations: { token: string; label: string }[] = [];
    const answer = await runAssistant(db, linked, {
      text: from ? `Forwarded message from ${from}:\n${text}` : text,
      images,
      audio,
      recent,
      saved,
      chatId,
      confirmations,
    });
    // A deletion the AI asked about: the buttons are the only way it happens (see botPending.ts).
    if (confirmations.length) return await reply(answer || '🗑️', deleteButtons(linked.lang, confirmations));
    // One expense recorded: it gets ↩️ Undo and 🏷️ Category under the reply, like a quick entry does.
    if (saved.length === 1) {
      await log(db, chatId, 'saved', saved[0]);
      return await reply(answer || '👍', entryButtons(linked.lang, saved[0]));
    }
    return await reply(answer || '👍');
  } catch (e) {
    console.error('Telegram message failed', e);
    // The reason is shown too (only connected family chats get here), so a setup problem can be fixed without digging in logs.
    const reason = e instanceof Error ? e.message : String(e);
    await reply(
      e instanceof AssistantError && e.message === 'refused'
        ? t.refused
        : e instanceof AssistantError && (e.message === 'busy' || e.message === 'unavailable')
          ? `${e.message === 'busy' ? t.busy : t.aiUnavailable}${e.detail ? `\n\n(${e.detail})` : ''}`
          : `${t.error}\n\n(${reason.slice(0, 300)})`,
    ).catch(() => {});
  }
};

/** Delete / Keep for each record the AI asked about. The token in the button is the only thing that can run the deletion. */
const deleteButtons = (lang: Lang, asked: { token: string; label: string }[]): Buttons =>
  asked.flatMap((a) => [[{ text: COPY[lang].deleteButton(a.label), data: `dx:${a.token}` }], [{ text: COPY[lang].keepButton, data: `dn:${a.token}` }]]);

/** /spent: this month's spending by category, with the budget. */
const spent = async (db: Db, user: Linked) => {
  const t = COPY[user.lang];
  const { month, byCategory, total, budget } = await monthSpending(db);
  if (!byCategory.length) return t.nothingSpent;
  const lines = [
    t.spentTitle(month),
    ...byCategory.map((c) => `• ${categoryLabel(c.category, user.lang)}: ${usd(c.total)}`),
    '',
    budget > 0
      ? `= ${usd(total)} / ${usd(budget)} (${Math.round((total / budget) * 100)}%) · ${total > budget ? t.over(usd(total - budget)) : t.left(usd(budget - total))}`
      : `= ${usd(total)}`,
  ];
  return lines.join('\n');
};

/** /dates: the birthdays and anniversaries of the next two months. */
const dates = async (db: Db, user: Linked) => {
  const t = COPY[user.lang];
  const next = await loadUpcoming(db, toISODate(phnomPenhDate()), 60);
  if (!next.length) return t.datesNone;
  return [t.datesTitle, ...next.slice(0, 10).map((o) => t.dateLine(o.kind === 'birthday' ? '🎂' : '💞', o.title, o.years, o.days, o.date))].join('\n');
};

/** /water: the latest water bill, what a cubic metre cost against the bill before, whether it is paid, and the recent average. */
const water = async (db: Db, user: Linked) => {
  const t = COPY[user.lang];
  const { data } = await loadBootstrap(db, user.username);
  const bills = data.expenses.filter((e) => e.category === 'Water' && !e.isSubscription).sort((a, b) => b.date.localeCompare(a.date));
  if (!bills.length) return t.waterNone;
  const riel = (n: number) => `${Math.round(n).toLocaleString('en-US')}៛`;
  const perM3 = (e: (typeof bills)[number]) => rielPerM3(rielOf(e), usedM3(e.previousReading, e.currentReading));
  const [last, before] = bills;
  const per = perM3(last);
  const perBefore = before ? perM3(before) : null;
  const vs = per && perBefore ? t.waterVs(Math.round(((per - perBefore) / perBefore) * 100)) : '';
  const unpaid = unpaidBill(last, toISODate(phnomPenhDate()));
  const recent = bills.slice(0, 6);
  return [
    t.waterLast(last.date, riel(rielOf(last)), usedM3(last.previousReading, last.currentReading), per ? ` · ${per}៛/m³${vs}` : ''),
    unpaid ? t.waterUnpaid(unpaid.days, unpaid.due) : last.bill?.paid === true ? t.waterPaid : '',
    recent.length > 1 ? t.waterAverage(recent.length, riel(recent.reduce((sum, e) => sum + rielOf(e), 0) / recent.length)) : '',
  ]
    .filter(Boolean)
    .join('\n');
};

/** A growth measurement ("Vichea 88cm 12.4kg") for the child it names, or the only child. False when that's not clear. */
const quickGrowth = async (chat: Chat, g: QuickGrowth) => {
  const children = await chat.db.query<{ id: string; name: string; dateofbirth: string | null }>(
    `SELECT id, name, dateofbirth FROM caregivers WHERE role = 'Child'`,
  );
  const who = g.who.toLowerCase();
  const child = who
    ? children.find((c) => who.includes(c.name.toLowerCase().split(/[\s(]/)[0]) || c.name.toLowerCase().includes(who))
    : children.length === 1
      ? children[0]
      : undefined;
  if (!child?.dateofbirth) return false;
  const date = toISODate(phnomPenhDate());
  await saveGrowth(
    chat,
    {
      id: `tg-${randomUUID().slice(0, 18)}`,
      date,
      ageMonths: monthsBetween(parseISODate(child.dateofbirth), parseISODate(date)),
      heightCm: g.heightCm,
      weightKg: g.weightKg,
      headCircumferenceCm: g.headCm ?? 0,
      childId: child.id,
    },
    child.name.replace(/\s*\(.*\)$/, ''),
  );
  return true;
};

/** /start <code>: the one-time code from Settings → Telegram connects this chat to that account. */
const link = async (db: Db, chatId: number, msg: Message, code: string, lang: Lang) => {
  const [used] = await db.query(`DELETE FROM telegram_link_codes WHERE code = $1 AND expires_at > now() RETURNING username`, [code]);
  if (!used) return COPY[lang].badCode;
  const title = [msg.chat.first_name, msg.chat.username ? `@${msg.chat.username}` : ''].filter(Boolean).join(' ');
  await db.query(
    `INSERT INTO telegram_chats (chat_id, username, title) VALUES ($1, $2, $3)
     ON CONFLICT (chat_id) DO UPDATE SET username = EXCLUDED.username, title = EXCLUDED.title, linked_at = now()`,
    [chatId, used.username, title],
  );
  const [user] = await db.query(`SELECT u.name, u.role, a.language FROM users u LEFT JOIN app_settings a ON a.user_id = u.username WHERE u.username = $1`, [
    used.username,
  ]);
  const theirs: Lang = user?.language === 'en' ? 'en' : 'km';
  const role: Role = isRole(user?.role) ? user.role : 'User';
  const name = String(user?.name ?? used.username);
  // A child or a guest is told what they can do, not that they will get the family's alerts (they will not).
  return isParent(role) ? `${COPY[theirs].linked(name)}\n\n${COPY[theirs].help}` : `${COPY[theirs].linkedLimited(name)}\n\n${helpFor(theirs, role)}`;
};

/** /today: spending so far and what is coming up, without needing the AI. */
const today = async (db: Db, user: Linked) => {
  const t = COPY[user.lang];
  const boot = await loadBootstrap(db, user.username);
  const day = toISODate(phnomPenhDate());
  const spentToday = boot.data.expenses.filter((e) => e.date === day && isSpend(e, day)).reduce((s, e) => s + e.amount, 0);
  const spentMonth = monthSpent(boot.data.expenses, day);
  const budget = boot.settings?.monthlyBudget;
  const parent = isParent(user.role);
  const next = upcoming(boot, day, 3, parent ? await loadLoans(db) : undefined);
  // School, documents and goals (loans are listed with their amounts below)
  const school = parent ? (await loadAttention(db, day)).filter((a) => a.area !== 'Loans' && a.days <= 3) : [];
  const lines = [
    `📅 ${t.today} ${day}`,
    `💵 ${t.spentToday}: ${usd(spentToday)} · ${t.spentMonth}: ${usd(spentMonth)}${budget ? ` / ${usd(budget)} ${t.budget}` : ''}`,
    ...next.appointments.map((a) => `🩺 ${a.date === day ? '' : `${a.date} `}${a.time ? `${a.time} ` : ''}${a.title}`),
    ...next.vaccinesDue.map((v) => `💉 ${v.child}: ${vaccineLabel(user.lang, v.code)} ${v.overdue ? `(${t.overdue})` : v.dueDate}`),
    ...next.trips.map((tr) => `🧳 ${tr.date} ${tr.title}`),
    ...next.renewals.map((r) => `🔁 ${r.date} ${r.title} ${r.amount}`),
    ...next.bills.map((b) => t.billDue(b.title, b.amount, b.days)),
    ...next.loanPayments.map((l) => `🏦 ${l.date} ${l.loan} ${l.amount}`),
    ...attentionLines(school, user.lang),
    // The family's own events today and tomorrow, pocket money requests waiting, and the shopping list (parents only).
    ...(parent ? briefLines(await loadBriefExtras(db, day), user.lang) : []),
  ];
  if (lines.length === 2) lines.push(t.nothingToday);
  return lines.join('\n');
};

/** An ABA (or other) statement sent as a file: add every new payment as an expense, like the import in the app. */
const statementFile = async (db: Db, user: Linked, doc: NonNullable<Message['document']>) => {
  const t = COPY[user.lang];
  if ((doc.file_size ?? 0) > MAX_FILE_BYTES) return t.tooBig;
  let parsed: ReturnType<typeof parseStatement>;
  try {
    parsed = parseStatement(readStatementBytes(await downloadFile(doc.file_id), doc.file_name));
  } catch (e) {
    return t.notStatement(e instanceof Error ? e.message : String(e));
  }
  const boot = await loadBootstrap(db, user.username);
  const familyNames = [...boot.accounts.flatMap((a) => [a.username, a.name]), ...boot.data.caregivers.filter((c) => c.role !== 'Child').map((c) => c.name)];
  const ids = new Set(boot.data.expenses.map((e) => e.id));
  const refs = new Set(boot.data.expenses.flatMap((e) => (e.ref ? [e.ref] : [])));
  const learned = learnCategories(boot.data.expenses);
  const out = parsed.lines.filter((l) => l.moneyOut > 0);
  const fresh = out.filter((l) => !ids.has(lineId(l)) && !(l.ref && refs.has(l.ref)) && !isFamilyTransfer(l, familyNames));
  // Payments someone already entered by hand are not added again; that entry takes the bank's reference instead.
  const entered = findManualMatches(fresh, parsed.currency, boot.data.expenses, learned);
  const chosen = fresh.filter((l) => !entered.has(lineId(l)));
  const links = fresh.flatMap((l) => {
    const match = entered.get(lineId(l));
    return match && l.ref ? [statementLink({ ...l, ref: l.ref }, match, parsed.currency)] : [];
  });
  const expenses = chosen.map((l) => toExpense(l, suggestCategory(l, learned), parsed.currency));
  const statement = {
    id: statementId(parsed.bank, parsed.periodStart, parsed.periodEnd),
    bank: parsed.bank,
    periodStart: parsed.periodStart,
    periodEnd: parsed.periodEnd,
    openingBalance: parsed.openingBalance,
    closingBalance: parsed.closingBalance,
    moneyIn: parsed.moneyIn,
    moneyOut: parsed.moneyOut,
    currency: parsed.currency,
    transactions: parsed.lines.length,
    imported: expenses.length,
    fileName: doc.file_name?.slice(0, 200),
  };
  const added = await importStatement(db, statement, expenses, user.username, links);
  // Which lines found an entry typed by hand (shown so a wrong match can be spotted), and older bank/hand pairs still to merge.
  const matched = [...entered.values()];
  const duplicates = findDuplicates((await db.query(`SELECT ${EXPENSE_COLUMNS} FROM expenses`)).map(expenseFromRow)).length;
  const notes = [
    ...(matched.length
      ? [[t.linkedLines(matched.length), ...matched.slice(0, 5).map((e) => `• ${e.title} · ${e.date} · ${money(e.amount, e.currency, e.riel)}`)].join('\n')]
      : []),
    ...(duplicates ? [t.duplicatesWaiting(duplicates)] : []),
  ];
  if (!added) return [t.nothingNew, ...notes].join('\n\n');
  await announceStatement(db, user, statement, added);
  await checkBudget(db);
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  return [t.imported(added, usd(total), parsed.bank, parsed.periodStart, parsed.periodEnd, out.length - added), ...notes].join('\n\n');
};

/**
 * The chat log only feeds the last few hours of context, the hourly limit and the morning messages' once-a-day check,
 * so a month is plenty; an unanswered question is forgotten after a day. Run by the daily cron.
 */
export const pruneTelegramLog = (db: Db) =>
  db.batch([
    { text: `DELETE FROM telegram_log WHERE created_at < now() - interval '30 days'` },
    { text: `DELETE FROM telegram_state WHERE updated_at < now() - interval '1 day'` },
    { text: `DELETE FROM telegram_pending WHERE expires_at < now()` },
  ]);
