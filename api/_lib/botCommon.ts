import { usdToRiel } from '../../shared/constants.js';
import { isRole, type Role } from '../../shared/permissions.js';
import { translations } from '../../shared/translations.js';
import type { Expense } from '../../shared/types.js';
import { webAppUrl } from './appOrigin.js';
import type { Db, Row } from './db.js';
import { type Buttons, type Menu, sendMessage } from './telegram.js';

/** What every part of the bot shares: its words (English and Khmer), the chat log, and a few formatting helpers. */

export type Lang = 'en' | 'km';

/** A Telegram chat connected to a FamilyFlow account. */
export interface Linked {
  username: string;
  name: string;
  lang: Lang;
  role: Role;
}

/** The FamilyFlow account a Telegram chat is connected to, or null. */
export const linkedUser = async (db: Db, chatId: number): Promise<Linked | null> => {
  const [row] = await db.query(
    `SELECT t.username, u.name, u.role, a.language FROM telegram_chats t JOIN users u ON u.username = t.username
     LEFT JOIN app_settings a ON a.user_id = t.username WHERE t.chat_id = $1`,
    [chatId],
  );
  return row
    ? { username: String(row.username), name: String(row.name), lang: row.language === 'en' ? 'en' : 'km', role: isRole(row.role) ? row.role : 'User' }
    : null;
};

/** One conversation turn: who is talking and how to answer them. */
export interface Chat {
  db: Db;
  chatId: number;
  user: Linked;
  reply: (text: string, buttons?: Buttons | Menu) => Promise<void>;
}

export type Period = 'week' | 'month' | 'lastMonth' | 'year';
export type Pref = 'digest' | 'alerts' | 'budget' | 'weekly' | 'monthly' | 'backup' | 'medicine';

export const COPY = {
  en: {
    notLinked: '👋 This is the private FamilyFlow bot. To connect it, open FamilyFlow → Settings → Telegram and tap Connect.',
    badCode: 'This link has expired or was already used. Open FamilyFlow → Settings → Telegram and tap Connect again.',
    linked: (name: string) => `✅ Connected to FamilyFlow as ${name}. You'll get the family's alerts here too.`,
    linkedLimited: (name: string) => `✅ Connected to FamilyFlow as ${name}.`,
    help: [
      'Tell me things in plain words, for example:',
      '• Lunch 4.50',
      '• Gas 80000 riel at Tela',
      '• Vichea has a fever 38.5',
      '• Doctor visit Friday 9am',
      '• Vichea is 88 cm and 12.4 kg',
      '• How much did we spend on food this month?',
      '',
      'Or use the buttons below to add an expense, growth or health record step by step.',
      'You can also forward ABA payment messages, send a receipt or a water bill photo, send a voice message, or send your ABA statement file (.xlsx).',
      '/today – what is on today',
      '/spent – this month by category',
      '/water – the last water bill and when to pay',
      '/tasks – what needs doing at home today',
      '/address – send our address (Khmer note, maps, location)',
      '/emergency – emergency numbers and our address',
      '/dates – birthdays and anniversaries coming up',
      '/split – shared costs: who owes whom',
      '/pocket – the children’s pocket money and their requests',
      '/buy – put things on the shopping list (/buy milk, eggs)',
      '/list – the shopping list, tap an item when bought',
      '/medicine – the medicine plan: give a dose, see every day’s doses, add or manage a prescription (or paste one here)',
      '/sick – who is sick: temperature, when the next dose is safe, Give and Better now. Or just send "38.6 cough" or "paracetamol 2 mL", or paste an illness log',
      '/report – spending report (week, month, year)',
      '/menu – show the buttons',
      '/notify – choose which messages you get here',
      '/undo – remove the last quick entry',
      '/cancel – stop the current question',
      '/unlink – disconnect this chat',
    ].join('\n'),
    unlinked: 'Disconnected. This chat will not get alerts or make changes any more.',
    quickSaved: (what: string) => `✅ Saved: ${what}`,
    growthSaved: (name: string, h: number, w: number, months: number, head?: number) =>
      `📏 Saved for ${name}: ${h} cm · ${w} kg${head ? ` · head ${head} cm` : ''} (${months} months)`,
    undoButton: '↩️ Undo',
    categoryButton: '🏷️ Category',
    backButton: '← Back',
    tooOld: 'This entry can no longer be changed here. Edit it in the app.',
    deleteButton: (what: string) => `🗑️ Delete ${what}`,
    keepButton: '✖ Keep it',
    deleted: (what: string) => `🗑️ Deleted: ${what}`,
    keptIt: 'Kept. Nothing was deleted.',
    deleteExpired: 'This question has expired, so nothing was deleted. Ask again if you still want to delete it.',
    undone: (what: string) => `↩️ Removed: ${what}`,
    nothingToUndo: 'Nothing to undo (quick entries can be undone for one hour).',
    noAi: 'To understand messages like this, the bot needs GEMINI_API_KEY (free) or ANTHROPIC_API_KEY in Vercel. /today and statement files already work.',
    busy: 'The AI is busy right now (Google’s free models get overloaded at times). Please try again in a minute. /today still works.',
    aiUnavailable:
      'The AI model is not available: Google no longer has the model this bot asks for. In Vercel, remove the GEMINI_MODEL setting (or set it to gemini-flash-latest) and redeploy. /today and quick entries (like “Lunch 4.50”) still work.',
    slowDown: 'That is a lot of messages. Please wait a few minutes and try again.',
    error: 'Sorry, something went wrong. Please try again.',
    refused: 'Sorry, I can not help with that one.',
    tooBig: 'That file is too big (10 MB at most).',
    notStatement: (why: string) => `I could not read that as a bank statement: ${why}`,
    imported: (added: number, total: string, bank: string, from: string, to: string, skipped: number) =>
      `📄 ${bank} ${from} – ${to}: added ${added} expense${added === 1 ? '' : 's'} (${total}).` +
      (skipped ? ` Skipped ${skipped} already added (by hand or before) or between family accounts.` : '') +
      ' Open Finance → Statements to check the categories.',
    nothingNew: 'Everything in this statement is already in FamilyFlow.',
    linkedLines: (n: number) =>
      `🔗 ${n} line${n === 1 ? '' : 's'} matched entries typed by hand, so ${n === 1 ? 'it was' : 'they were'} linked instead of added:`,
    duplicatesWaiting: (n: number) => `⚠️ ${n} possible duplicate${n === 1 ? ' is' : 's are'} waiting in Finance to merge.`,
    today: 'Today',
    yesterday: 'Yesterday',
    tomorrow: 'Tomorrow',
    spentToday: 'Spent today',
    spentMonth: 'This month',
    budget: 'budget',
    nothingToday: 'Nothing scheduled for the next 3 days.',
    datesTitle: '📅 Coming up',
    datesNone: 'No birthdays or anniversaries in the next two months. Add dates in FamilyFlow → Family dates.',
    dateLine: (emoji: string, title: string, years: number | undefined, days: number, date: string) =>
      `${emoji} ${title}${years ? ` (${years})` : ''} · ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`} · ${date}`,
    spentTitle: (month: string) => `💵 Spent in ${month}`,
    nothingSpent: 'Nothing spent yet this month.',
    left: (amount: string) => `${amount} left`,
    over: (amount: string) => `${amount} over budget`,
    overdue: 'overdue',

    // main menu (reply keyboard)
    menuExpense: '➕ Expense',
    menuGrowth: '📏 Growth',
    menuHealth: '🩺 Health',
    menuReport: '📊 Report',
    menuToday: '📅 Today',
    menuNotify: '🔔 Notifications',
    menuAddress: '📍 Address',
    menuTasks: '📋 Tasks',
    menuPocket: '💰 Pocket money',
    menuMedicine: '💊 Medicine',
    menuSick: '🤒 Sick',
    menuPlace: '📍 Place',
    placeNothing: '📍 Got your location. Record an expense first (like "coffee 2.50"), then tap 📍 Place to put where it was paid on it.',
    placeSaved: (what: string) => `📍 Place added: ${what}`,
    menuWifi: '📶 Wi-Fi',
    menuApp: '📱 Open app',
    menuEmergency: '🆘 Emergency',
    menuHint: 'What would you like to do? Tap a button below, or just type.',

    // tasks and chores
    choreTitle: (title: string, time: string, who: string) => `📋 ${title}${time ? ` · ${time}` : ''}${who ? `\n👤 ${who}` : ''}`,
    choreDone: '✅ Done',
    choreSnooze: '⏰ Remind in 30m',
    choreReassign: '🔁 Reassign to…',
    choreBack: '← Back',
    choreDoneMsg: (title: string, by: string) => `✅ ${title}: done by ${by}`,
    choreAlready: 'That one was already dealt with.',
    choreSnoozed: (title: string, at: string) => `⏰ ${title}: I will remind you again around ${at}.`,
    choreSnoozedDaily: (title: string) =>
      `⏰ ${title}: reminders are only checked once a day on this setup, so it comes back tomorrow morning. (README → Frequent reminders.)`,
    choreWho: (title: string) => `🔁 Who should do “${title}”?`,
    choreReassigned: (title: string, to: string) => `🔁 ${title} → ${to}`,
    choreGivenToYou: (title: string, by: string) => `🔁 ${by} gave you a task: ${title}`,
    choreLate: (title: string, days: number) => `⚠️ Still not done (${days} day${days === 1 ? '' : 's'} ago): ${title}`,
    choreNone: 'No tasks right now. Add recurring tasks in FamilyFlow → Tasks & chores.',
    choreSummary: (mine: number, others: number, done: number) =>
      `📋 Today: ${mine} for you${others ? ` · ${others} for others` : ''}${done ? ` · ${done} done this week` : ''}`,
    choreNothing: 'Nothing to do right now 🎉',
    choreNext: (list: string) => `Coming up: ${list}`,
    choreGone: 'That task was removed.',

    restricted: 'This account can use the buttons below, nothing else. Ask a parent if you need more.',
    unknownCommand: (command: string) => `I do not know ${command}. Send /help to see what I can do, or tap a button below.`,
    helpChild: [
      'Hi! You can:',
      '• 📋 Tasks: see what needs doing and tick it off',
      '• 💰 Pocket money: what is in your pocket (ask for something with /ask 2 ice cream)',
      '• 📍 Address: send our address to someone',
      '• 🆘 Emergency: important numbers',
      '• 📶 Wi-Fi: the home Wi-Fi',
    ].join('\n'),
    helpGuest: ['Welcome! You can:', '• 📍 Address: where we live, with a map', '• 🆘 Emergency: important numbers', '• 📶 Wi-Fi: the home Wi-Fi'].join('\n'),
    wifiNone: 'No Wi-Fi is saved yet. A parent can add it in FamilyFlow → Home & Address.',
    wifiMsg: (name: string, password: string) => `📶 ${name}${password ? `\nPassword: ${password}` : ''}\nScan the picture to join, or type the password.`,
    addrWifi: '📶 Wi-Fi',
    // address and emergency
    addrNone: 'No address saved yet. Open FamilyFlow → Home & Address and add it once; after that it is one tap here.',
    addrPick: '📍 Which place?',
    addrHeader: (label: string, line: string) =>
      `📍 ${label}${line ? `\n${line}` : ''}\n\nTap what to send. Tap the text that comes back to copy it, then paste it into Grab, Foodpanda, Nham24 or PassApp.`,
    addrNoPin: 'No map pin is saved, so maps will search for the written address. For an exact spot, add a pin in FamilyFlow → Home & Address.',
    addrKhmer: '🛵 Khmer delivery note',
    addrEnglish: '🌐 English address',
    addrGoogle: '🗺 Google Maps',
    addrApple: '🍎 Apple Maps',
    addrTelegram: '📲 Telegram location',
    addrShare: '🔗 Share link + QR',
    addrOthers: '← Other places',
    addrMap: (label: string, name: string, url: string) => `🗺 ${label} · ${name}\n${url}`,
    addrLinkMade: (url: string, hours: number | null) =>
      `🔗 ${url}\n${hours ? `Works for ${hours >= 48 ? `${hours / 24} days` : `${hours} hours`}.` : 'Works until you stop it.'} Anyone with it can see this address and phone number. Stop it any time in FamilyFlow → Home & Address.`,
    addrNoOrigin: 'I do not know the app address yet. Open FamilyFlow → Home & Address and share from there.',
    addrGone: 'That place was removed. Tap 📍 Address to start again.',
    emergencyTitle: '🆘 Emergency & quick contacts',
    medMenu: '🩺 Medical cards',
    medPick: 'Whose medical card? Tap a name; tap the text that comes back to copy it.',
    medNone: 'There is no one in the family profiles yet.',
    emergencyCambodia: 'Cambodia',
    emergencyFamily: 'Family and friends',
    emergencyAddress: '📍 Our address (to say to the dispatcher):',
    emergencyNoAddress: 'Add your address in FamilyFlow → Home & Address so it is here when you need it.',

    // guided entry
    cancelButton: '✖ Cancel',
    skipButton: 'Skip',
    saveAnyway: '✅ Save anyway',
    cancelled: 'Cancelled. Nothing was saved.',
    nothingToCancel: 'There is nothing to cancel.',
    stale: 'That question was already answered.',
    typeAnswer: 'Type your answer, or /cancel.',
    voiceNeedsGemini:
      'Voice messages need the free Google Gemini AI (GEMINI_API_KEY in Vercel). With Claude only text and photos work. Please type it instead.',
    voiceTooLong: 'That voice message is too long. Please keep it under 2 minutes.',
    buttonsOn:
      '🔧 Fixed: Telegram was not sending me your taps on buttons, so the buttons under questions did nothing. They work now. Tap a key in the menu to start again.',
    buttonFailed: 'That did not work. Try again, or start from the menu.',
    expired: 'This has expired. Start again from the menu.',
    tapAnswer: 'Please tap one of the buttons above, or ✖ Cancel.',
    similar: 'This looks like something already saved:',
    saveItAnyway: 'Save it anyway?',
    pickCategory: '➕ New expense. Which category?',
    askAmount: (category: string) => `${category}: send the amount, e.g. 12.50, $12.50, 50000៛ or 50k.`,
    badAmount: 'I could not read that amount. Try 12.50, $12.50, 50000៛ or 50k.',
    askTitle: 'What was it for? Tap a recent one, type a name, or Skip.',
    askDate: 'When? Tap below or type a date (YYYY-MM-DD or DD/MM).',
    badDate: 'I could not read that date. Type it as YYYY-MM-DD or DD/MM.',
    askLiters: 'How many litres? (Skip if you don’t know.)',
    badNumber: (min: number, max: number, unit: string) => `Please send a number from ${min} to ${max} ${unit}.`,
    noChild: 'First add your child, with their birthday, in FamilyFlow → Caregivers.',
    pickChild: '📏 Whose measurement?',
    askHeight: (name: string) => `📏 ${name}: height in cm?`,
    askWeight: 'Weight in kg?',
    askHead: 'Head circumference in cm? (Skip if not measured.)',
    growthOdd: (previous: string) => `That is quite different from the last measurement (${previous}). Is it right?`,
    pickHealthType: '🩺 What kind of record?',
    healthTypes: { Visit: '🩺 Visit', Vaccine: '💉 Vaccine', Medication: '💊 Medication', Illness: '🤒 Illness', Grooming: '✂️ Grooming' },
    pickMember: 'For whom?',
    askHealthTitle: 'Type a short title (e.g. Check-up with Dr. Sok).',
    askVaccine: 'Which vaccine? Tap one that is due, or type its name.',
    badTitle: 'Please type a title (200 characters at most).',
    healthSaved: (what: string) => `🩺 Saved: ${what}`,
    statuses: { Scheduled: 'scheduled', Completed: 'done', Active: 'ongoing' },

    // reports
    pickPeriod: '📊 Which period?',
    periods: { week: 'This week', month: 'This month', lastMonth: 'Last month', year: 'This year' },
    csvButton: '📄 CSV',
    reportTotal: (total: string, n: number) => `Total: ${total} · ${n} entr${n === 1 ? 'y' : 'ies'}`,
    dailyAverage: (amount: string) => `Daily average: ${amount}`,
    vsPrevious: (change: string, previous: string) => `vs the period before: ${change} (${previous})`,
    budgetUsed: (percent: number, budget: string) => `Budget used: ${percent}% of ${budget}`,
    byCategory: 'By category',
    topTitles: 'Top 5',
    biggest: (what: string) => `Biggest: ${what}`,
    nothingInPeriod: 'Nothing spent in this period.',

    // notification settings and the morning messages
    notifyTitle: '🔔 What should I send to this chat? Tap to turn each one on or off.',
    prefs: {
      digest: 'Morning digest (08:00)',
      alerts: 'Reminders and family activity',
      budget: 'Budget warnings',
      weekly: 'Monday spending summary',
      monthly: 'Monthly report (on the 1st)',
      backup: 'Monthly data backup file (admins)',
      medicine: 'Medicine reminders',
    },
    digestTitle: (date: string) => `☀️ Good morning! ${date}`,
    renewsToday: (title: string, amount: string) => `🔁 Renews today: ${title} ${amount}`,
    policyDue: (title: string, amount: string, days: number) =>
      days < 0
        ? `🛡️ ${title}: ${amount} is ${-days} day${days === -1 ? '' : 's'} overdue`
        : days === 0
          ? `🛡️ ${title}: ${amount} is due today`
          : `🛡️ ${title}: ${amount} is due in ${days} day${days === 1 ? '' : 's'}`,
    billDue: (title: string, amount: string, days: number) =>
      days < 0
        ? `💧 ${title}: ${amount} is ${-days} day${days === -1 ? '' : 's'} late`
        : days === 0
          ? `💧 ${title}: ${amount} is due today`
          : `💧 ${title}: ${amount} is due in ${days} day${days === 1 ? '' : 's'}`,
    waterNone: 'No water bills yet. Send me a photo of one, or add it in the app (Finance → Utilities).',
    waterLast: (date: string, amount: string, m3: number, perM3: string) => `💧 Water · ${date}\n${amount}${m3 ? ` · ${m3} m³` : ''}${perM3}`,
    waterVs: (percent: number) => ` (${percent > 0 ? '▲' : percent < 0 ? '▼' : '='} ${Math.abs(percent)}% vs the bill before)`,
    waterUnpaid: (days: number, date: string) =>
      days < 0
        ? `⚠️ Unpaid: ${-days} day${days === -1 ? '' : 's'} late (was due ${date})`
        : `⏳ Unpaid: pay by ${date}${days === 0 ? ' (today)' : ` (in ${days} day${days === 1 ? '' : 's'})`}`,
    waterPaid: '✅ Paid',
    waterAverage: (n: number, amount: string) => `Average of the last ${n} bill${n === 1 ? '' : 's'}: ${amount}`,
    gasDue: (date: string) => `⛽ Time to refill the gas (usually around ${date})`,
    spentYesterday: (amount: string) => `💵 Spent yesterday: ${amount}`,
    monthSoFar: (spent: string, budget?: string, percent?: number) => `📆 This month: ${spent}${budget ? ` of ${budget} (${percent}%)` : ''}`,
  },
  km: {
    notLinked: '👋 នេះជាបូតឯកជនរបស់ FamilyFlow។ ដើម្បីភ្ជាប់ សូមបើក FamilyFlow → ការកំណត់ → Telegram ហើយចុច ភ្ជាប់។',
    badCode: 'តំណនេះផុតកំណត់ ឬបានប្រើរួចហើយ។ សូមបើក FamilyFlow → ការកំណត់ → Telegram ហើយចុច ភ្ជាប់ ម្តងទៀត។',
    linked: (name: string) => `✅ បានភ្ជាប់ជាមួយ FamilyFlow ក្នុងនាម ${name}។ អ្នកនឹងទទួលការជូនដំណឹងរបស់គ្រួសារនៅទីនេះផងដែរ។`,
    linkedLimited: (name: string) => `✅ បានភ្ជាប់ជាមួយ FamilyFlow ក្នុងនាម ${name}។`,
    help: [
      'ប្រាប់ខ្ញុំជាពាក្យធម្មតា ឧទាហរណ៍៖',
      '• អាហារថ្ងៃត្រង់ 4.50',
      '• សាំង 80000 រៀល នៅ Tela',
      '• Vichea ក្តៅខ្លួន 38.5',
      '• ជួបពេទ្យថ្ងៃសុក្រ ម៉ោង 9 ព្រឹក',
      '• Vichea កម្ពស់ 88 cm ទម្ងន់ 12.4 kg',
      '• ខែនេះយើងចំណាយលើអាហារប៉ុន្មាន?',
      '',
      'ឬប្រើប៊ូតុងខាងក្រោម ដើម្បីបញ្ចូលចំណាយ ការលូតលាស់ ឬកំណត់ត្រាសុខភាព ម្តងមួយជំហាន។',
      'អ្នកក៏អាចបញ្ជូនសារបង់ប្រាក់ ABA ផ្ញើរូបវិក្កយបត្រ ឬវិក្កយបត្រទឹក ផ្ញើសារជាសំឡេង ឬផ្ញើឯកសាររបាយការណ៍ ABA (.xlsx) មកបានដែរ។',
      '/today – អ្វីដែលមានថ្ងៃនេះ',
      '/spent – ចំណាយខែនេះតាមប្រភេទ',
      '/water – វិក្កយបត្រទឹកចុងក្រោយ និងពេលត្រូវបង់',
      '/tasks – អ្វីដែលត្រូវធ្វើនៅផ្ទះថ្ងៃនេះ',
      '/address – ផ្ញើអាសយដ្ឋានរបស់យើង (ចំណាំជាខ្មែរ ផែនទី ទីតាំង)',
      '/emergency – លេខសង្គ្រោះបន្ទាន់ និងអាសយដ្ឋានរបស់យើង',
      '/dates – ថ្ងៃកំណើត និងខួបដែលជិតមកដល់',
      '/split – ចំណាយរួមគ្នា៖ អ្នកណាជំពាក់អ្នកណា',
      '/pocket – ប្រាក់ហោប៉ៅរបស់កូន និងសំណើរបស់ពួកគេ',
      '/buy – ដាក់របស់ចូលបញ្ជីទិញ (/buy ទឹកដោះគោ, ស៊ុត)',
      '/list – បញ្ជីទិញ ចុចលើរបស់នីមួយៗពេលបានទិញ',
      '/medicine – ផែនការថ្នាំ៖ ឲ្យថ្នាំ មើលថ្នាំដែលបានឲ្យរាល់ថ្ងៃ បន្ថែម ឬគ្រប់គ្រងវេជ្ជបញ្ជា (ឬបិទភ្ជាប់វានៅទីនេះ)',
      '/sick – អ្នកឈឺ៖ សីតុណ្ហភាព ពេលដូសបន្ទាប់ ឲ្យថ្នាំ និងធូរស្បើយហើយ។ ឬផ្ញើ «38.6 ក្អក» ឬ «paracetamol 2 mL» ឬបិទភ្ជាប់កំណត់ត្រាជំងឺ',
      '/report – របាយការណ៍ចំណាយ (សប្តាហ៍ ខែ ឆ្នាំ)',
      '/menu – បង្ហាញប៊ូតុង',
      '/notify – ជ្រើសរើសសារដែលអ្នកចង់ទទួលនៅទីនេះ',
      '/undo – លុបការកត់ត្រាចុងក្រោយ',
      '/cancel – បោះបង់សំណួរដែលកំពុងសួរ',
      '/unlink – ផ្តាច់ការភ្ជាប់',
    ].join('\n'),
    unlinked: 'បានផ្តាច់។ ការជជែកនេះនឹងមិនទទួលការជូនដំណឹង ឬកែប្រែទិន្នន័យទៀតទេ។',
    quickSaved: (what: string) => `✅ បានរក្សាទុក៖ ${what}`,
    growthSaved: (name: string, h: number, w: number, months: number, head?: number) =>
      `📏 បានរក្សាទុកសម្រាប់ ${name}៖ ${h} cm · ${w} kg${head ? ` · ក្បាល ${head} cm` : ''} (${months} ខែ)`,
    undoButton: '↩️ លុបចោល',
    categoryButton: '🏷️ ប្រភេទ',
    backButton: '← ត្រឡប់',
    tooOld: 'មិនអាចកែនៅទីនេះបានទៀតទេ។ សូមកែក្នុងកម្មវិធី។',
    deleteButton: (what: string) => `🗑️ លុប ${what}`,
    keepButton: '✖ រក្សាទុក',
    deleted: (what: string) => `🗑️ បានលុប៖ ${what}`,
    keptIt: 'បានរក្សាទុក។ មិនបានលុបអ្វីទេ។',
    deleteExpired: 'សំណួរនេះផុតកំណត់ហើយ ដូច្នេះមិនបានលុបអ្វីទេ។ សូមសួរម្តងទៀត បើនៅតែចង់លុប។',
    undone: (what: string) => `↩️ បានលុប៖ ${what}`,
    nothingToUndo: 'គ្មានអ្វីត្រូវលុបទេ (អាចលុបការកត់ត្រារហ័សបានក្នុងរយៈពេលមួយម៉ោង)។',
    noAi: 'ដើម្បីយល់សារបែបនេះ បូតត្រូវការ GEMINI_API_KEY (ឥតគិតថ្លៃ) ឬ ANTHROPIC_API_KEY នៅក្នុង Vercel។ /today និងឯកសាររបាយការណ៍ ដំណើរការរួចហើយ។',
    busy: 'AI កំពុងរវល់ពេលនេះ (ម៉ូដែលឥតគិតថ្លៃរបស់ Google ពេលខ្លះមានអ្នកប្រើច្រើនពេក)។ សូមព្យាយាមម្តងទៀតក្នុងមួយនាទី។ /today នៅតែដំណើរការ។',
    aiUnavailable:
      'ម៉ូដែល AI មិនអាចប្រើបានទេ៖ Google លែងមានម៉ូដែលដែលបូតនេះស្នើសុំ។ នៅក្នុង Vercel សូមលុប GEMINI_MODEL (ឬកំណត់ជា gemini-flash-latest) រួចដាក់ដំណើរការឡើងវិញ។ /today និងការបញ្ចូលរហ័ស (ដូចជា “បាយថ្ងៃត្រង់ 4.50”) នៅតែដំណើរការ។',
    slowDown: 'សារច្រើនពេក។ សូមរង់ចាំបន្តិច រួចព្យាយាមម្តងទៀត។',
    error: 'សូមទោស មានបញ្ហាបន្តិច។ សូមព្យាយាមម្តងទៀត។',
    refused: 'សូមទោស ខ្ញុំមិនអាចជួយរឿងនេះបានទេ។',
    tooBig: 'ឯកសារធំពេក (យ៉ាងច្រើន 10 MB)។',
    notStatement: (why: string) => `ខ្ញុំមិនអាចអានឯកសារនេះជារបាយការណ៍ធនាគារបានទេ៖ ${why}`,
    imported: (added: number, total: string, bank: string, from: string, to: string, skipped: number) =>
      `📄 ${bank} ${from} – ${to}៖ បានបន្ថែមចំណាយ ${added} (${total})។` +
      (skipped ? ` បានរំលង ${skipped} ដែលមានរួច (បញ្ចូលដោយដៃ ឬពីមុន) ឬផ្ទេររវាងគណនីគ្រួសារ។` : '') +
      ' បើក ហិរញ្ញវត្ថុ → របាយការណ៍ ដើម្បីពិនិត្យប្រភេទ។',
    nothingNew: 'អ្វីៗក្នុងរបាយការណ៍នេះ មាននៅក្នុង FamilyFlow រួចហើយ។',
    linkedLines: (n: number) => `🔗 ${n} បន្ទាត់ត្រូវគ្នានឹងការកត់ត្រាដែលបានវាយដោយដៃ ដូច្នេះបានភ្ជាប់ជាមួយវា ជំនួសឱ្យការបន្ថែមថ្មី៖`,
    duplicatesWaiting: (n: number) => `⚠️ មានការចំណាយដែលប្រហែលជាស្ទួនគ្នា ${n} កំពុងរង់ចាំឱ្យបញ្ចូលគ្នានៅក្នុង ហិរញ្ញវត្ថុ។`,
    today: 'ថ្ងៃនេះ',
    yesterday: 'ម្សិលមិញ',
    tomorrow: 'ថ្ងៃស្អែក',
    spentToday: 'ចំណាយថ្ងៃនេះ',
    spentMonth: 'ខែនេះ',
    budget: 'ថវិកា',
    nothingToday: 'មិនមានអ្វីគ្រោងទុកក្នុង 3 ថ្ងៃខាងមុខទេ។',
    datesTitle: '📅 ថ្ងៃសំខាន់ៗខាងមុខ',
    datesNone: 'គ្មានថ្ងៃកំណើត ឬខួបក្នុងរយៈពេលពីរខែខាងមុខទេ។ បន្ថែមកាលបរិច្ឆេទក្នុង FamilyFlow → ថ្ងៃសំខាន់ៗរបស់គ្រួសារ។',
    dateLine: (emoji: string, title: string, years: number | undefined, days: number, date: string) =>
      `${emoji} ${title}${years ? ` (${years})` : ''} · ${days === 0 ? 'ថ្ងៃនេះ' : days === 1 ? 'ថ្ងៃស្អែក' : `ក្នុង ${days} ថ្ងៃ`} · ${date}`,
    spentTitle: (month: string) => `💵 ចំណាយក្នុងខែ ${month}`,
    nothingSpent: 'ខែនេះមិនទាន់មានការចំណាយទេ។',
    left: (amount: string) => `នៅសល់ ${amount}`,
    over: (amount: string) => `លើសថវិកា ${amount}`,
    overdue: 'ហួសកំណត់',

    menuExpense: '➕ ចំណាយ',
    menuGrowth: '📏 ការលូតលាស់',
    menuHealth: '🩺 សុខភាព',
    menuReport: '📊 របាយការណ៍',
    menuToday: '📅 ថ្ងៃនេះ',
    menuNotify: '🔔 ការជូនដំណឹង',
    menuAddress: '📍 អាសយដ្ឋាន',
    menuTasks: '📋 ការងារ',
    menuPocket: '💰 ប្រាក់ហោប៉ៅ',
    menuMedicine: '💊 ថ្នាំ',
    menuSick: '🤒 អ្នកឈឺ',
    menuPlace: '📍 ទីកន្លែង',
    placeNothing: '📍 បានទទួលទីតាំងរបស់អ្នក។ កត់ចំណាយជាមុនសិន (ដូចជា «កាហ្វេ 2.50») រួចចុច 📍 ទីកន្លែង ដើម្បីដាក់កន្លែងដែលបានបង់។',
    placeSaved: (what: string) => `📍 បានបន្ថែមទីកន្លែង៖ ${what}`,
    menuWifi: '📶 Wi-Fi',
    menuApp: '📱 បើកកម្មវិធី',
    menuEmergency: '🆘 សង្គ្រោះបន្ទាន់',
    menuHint: 'តើអ្នកចង់ធ្វើអ្វី? ចុចប៊ូតុងខាងក្រោម ឬវាយសារធម្មតា។',

    // tasks and chores
    choreTitle: (title: string, time: string, who: string) => `📋 ${title}${time ? ` · ${time}` : ''}${who ? `\n👤 ${who}` : ''}`,
    choreDone: '✅ រួចហើយ',
    choreSnooze: '⏰ រំលឹកក្នុង 30 នាទី',
    choreReassign: '🔁 ប្រគល់ឱ្យ…',
    choreBack: '← ត្រឡប់',
    choreDoneMsg: (title: string, by: string) => `✅ ${title}៖ ${by} បានធ្វើរួច`,
    choreAlready: 'ការងារនោះត្រូវបានដោះស្រាយរួចហើយ។',
    choreSnoozed: (title: string, at: string) => `⏰ ${title}៖ ខ្ញុំនឹងរំលឹកម្តងទៀតនៅប្រហែល ${at}។`,
    choreSnoozedDaily: (title: string) => `⏰ ${title}៖ ការរំលឹកត្រូវបានពិនិត្យតែម្តងក្នុងមួយថ្ងៃប៉ុណ្ណោះ ដូច្នេះវានឹងត្រឡប់មកវិញព្រឹកស្អែក។ (README → ការរំលឹកញឹកញាប់)`,
    choreWho: (title: string) => `🔁 តើអ្នកណាគួរធ្វើ “${title}”?`,
    choreReassigned: (title: string, to: string) => `🔁 ${title} → ${to}`,
    choreGivenToYou: (title: string, by: string) => `🔁 ${by} បានប្រគល់ការងារឱ្យអ្នក៖ ${title}`,
    choreLate: (title: string, days: number) => `⚠️ នៅមិនទាន់ធ្វើ (${days} ថ្ងៃមុន)៖ ${title}`,
    choreNone: 'មិនទាន់មានការងារទេ។ បន្ថែមការងារដដែលៗក្នុង FamilyFlow → ការងារផ្ទះ។',
    choreSummary: (mine: number, others: number, done: number) =>
      `📋 ថ្ងៃនេះ៖ ${mine} សម្រាប់អ្នក${others ? ` · ${others} សម្រាប់អ្នកផ្សេង` : ''}${done ? ` · ${done} បានធ្វើរួចសប្តាហ៍នេះ` : ''}`,
    choreNothing: 'គ្មានអ្វីត្រូវធ្វើនៅពេលនេះទេ 🎉',
    choreNext: (list: string) => `ខាងមុខ៖ ${list}`,
    choreGone: 'ការងារនោះត្រូវបានលុបហើយ។',

    restricted: 'គណនីនេះអាចប្រើតែប៊ូតុងខាងក្រោមប៉ុណ្ណោះ។ សូមសួរឪពុកម្តាយ បើត្រូវការច្រើនជាងនេះ។',
    unknownCommand: (command: string) => `ខ្ញុំមិនស្គាល់ ${command} ទេ។ សូមផ្ញើ /help ដើម្បីមើលអ្វីដែលខ្ញុំអាចធ្វើបាន ឬចុចប៊ូតុងខាងក្រោម។`,
    helpChild: [
      'សួស្តី! អ្នកអាច៖',
      '• 📋 ការងារ៖ មើលអ្វីដែលត្រូវធ្វើ ហើយសម្គាល់ថារួចហើយ',
      '• 💰 ប្រាក់ហោប៉ៅ៖ អ្វីដែលមានក្នុងហោប៉ៅ (សុំអ្វីមួយដោយ /ask 2 ការ៉េម)',
      '• 📍 អាសយដ្ឋាន៖ ផ្ញើអាសយដ្ឋានរបស់យើងទៅអ្នកផ្សេង',
      '• 🆘 សង្គ្រោះបន្ទាន់៖ លេខសំខាន់ៗ',
      '• 📶 Wi-Fi៖ Wi-Fi ផ្ទះ',
    ].join('\n'),
    helpGuest: ['សូមស្វាគមន៍! អ្នកអាច៖', '• 📍 អាសយដ្ឋាន៖ កន្លែងដែលយើងរស់នៅ ជាមួយផែនទី', '• 🆘 សង្គ្រោះបន្ទាន់៖ លេខសំខាន់ៗ', '• 📶 Wi-Fi៖ Wi-Fi ផ្ទះ'].join('\n'),
    wifiNone: 'មិនទាន់មាន Wi-Fi ទេ។ ឪពុកម្តាយអាចបន្ថែមក្នុង FamilyFlow → ផ្ទះ និងអាសយដ្ឋាន។',
    wifiMsg: (name: string, password: string) => `📶 ${name}${password ? `\nពាក្យសម្ងាត់៖ ${password}` : ''}\nស្កេនរូបភាពដើម្បីភ្ជាប់ ឬវាយពាក្យសម្ងាត់។`,
    addrWifi: '📶 Wi-Fi',
    // address and emergency
    addrNone: 'មិនទាន់មានអាសយដ្ឋានទេ។ សូមបើក FamilyFlow → ផ្ទះ និងអាសយដ្ឋាន ហើយបញ្ចូលម្តង បន្ទាប់មកអាចចុចតែមួយនៅទីនេះ។',
    addrPick: '📍 កន្លែងមួយណា?',
    addrHeader: (label: string, line: string) =>
      `📍 ${label}${line ? `\n${line}` : ''}\n\nចុចអ្វីដែលចង់ផ្ញើ។ ចុចលើអក្សរដែលបានមកវិញដើម្បីចម្លង បន្ទាប់មកបិទភ្ជាប់ក្នុង Grab, Foodpanda, Nham24 ឬ PassApp។`,
    addrNoPin: 'មិនទាន់មានចំណុចផែនទីទេ ដូច្នេះផែនទីនឹងស្វែងរកតាមអាសយដ្ឋានដែលបានសរសេរ។ ដើម្បីបានទីតាំងច្បាស់ សូមបន្ថែមចំណុចផែនទីក្នុង FamilyFlow → ផ្ទះ និងអាសយដ្ឋាន។',
    addrKhmer: '🛵 ចំណាំសម្រាប់អ្នកដឹកជញ្ជូន',
    addrEnglish: '🌐 អាសយដ្ឋានជាអង់គ្លេស',
    addrGoogle: '🗺 Google Maps',
    addrApple: '🍎 Apple Maps',
    addrTelegram: '📲 ទីតាំង Telegram',
    addrShare: '🔗 តំណចែករំលែក + QR',
    addrOthers: '← កន្លែងផ្សេង',
    addrMap: (label: string, name: string, url: string) => `🗺 ${label} · ${name}\n${url}`,
    addrLinkMade: (url: string, hours: number | null) =>
      `🔗 ${url}\n${hours ? `ប្រើបានរយៈពេល ${hours >= 48 ? `${hours / 24} ថ្ងៃ` : `${hours} ម៉ោង`}។` : 'ប្រើបានរហូតដល់អ្នកបញ្ឈប់។'} អ្នកដែលមានតំណនេះអាចមើលឃើញអាសយដ្ឋាន និងលេខទូរស័ព្ទ។ អ្នកអាចបញ្ឈប់បានគ្រប់ពេលក្នុង FamilyFlow → ផ្ទះ និងអាសយដ្ឋាន។`,
    addrNoOrigin: 'ខ្ញុំមិនទាន់ដឹងអាសយដ្ឋានកម្មវិធីទេ។ សូមបើក FamilyFlow → ផ្ទះ និងអាសយដ្ឋាន ហើយចែករំលែកពីទីនោះ។',
    addrGone: 'កន្លែងនោះត្រូវបានលុបហើយ។ ចុច 📍 អាសយដ្ឋាន ដើម្បីចាប់ផ្តើមម្តងទៀត។',
    emergencyTitle: '🆘 សង្គ្រោះបន្ទាន់ និងទំនាក់ទំនងរហ័ស',
    medMenu: '🩺 កាតសុខភាព',
    medPick: 'កាតសុខភាពរបស់អ្នកណា? ចុចលើឈ្មោះ ហើយចុចអត្ថបទដែលផ្ញើមកវិញដើម្បីចម្លង។',
    medNone: 'មិនទាន់មានអ្នកណាម្នាក់ក្នុងប្រវត្តិរូបគ្រួសារនៅឡើយទេ។',
    emergencyCambodia: 'កម្ពុជា',
    emergencyFamily: 'គ្រួសារ និងមិត្តភក្តិ',
    emergencyAddress: '📍 អាសយដ្ឋានរបស់យើង (សម្រាប់ប្រាប់អ្នកទទួលទូរស័ព្ទ)៖',
    emergencyNoAddress: 'សូមបញ្ចូលអាសយដ្ឋានក្នុង FamilyFlow → ផ្ទះ និងអាសយដ្ឋាន ដើម្បីមានពេលត្រូវការ។',

    cancelButton: '✖ បោះបង់',
    skipButton: 'រំលង',
    saveAnyway: '✅ នៅតែរក្សាទុក',
    cancelled: 'បានបោះបង់។ មិនបានរក្សាទុកអ្វីទេ។',
    nothingToCancel: 'គ្មានអ្វីត្រូវបោះបង់ទេ។',
    stale: 'សំណួរនោះបានឆ្លើយរួចហើយ។',
    typeAnswer: 'សូមវាយចម្លើយរបស់អ្នក ឬ /cancel។',
    voiceNeedsGemini: 'សារជាសំឡេងត្រូវការ Google Gemini AI ឥតគិតថ្លៃ (GEMINI_API_KEY នៅ Vercel)។ ជាមួយ Claude មានតែអក្សរ និងរូបថតទេដែលដំណើរការ។ សូមវាយជំនួសវិញ។',
    voiceTooLong: 'សារជាសំឡេងនេះវែងពេក។ សូមនិយាយក្រោម 2 នាទី។',
    buttonsOn: '🔧 បានជួសជុល៖ Telegram មិនបានផ្ញើការចុចប៊ូតុងមកខ្ញុំទេ ដូច្នេះប៊ូតុងក្រោមសំណួរមិនដំណើរការ។ ឥឡូវដំណើរការហើយ។ សូមចុចគ្រាប់ចុចណាមួយក្នុងម៉ឺនុយដើម្បីចាប់ផ្តើមឡើងវិញ។',
    buttonFailed: 'មិនបានសម្រេចទេ។ សូមព្យាយាមម្តងទៀត ឬចាប់ផ្តើមពីម៉ឺនុយ។',
    expired: 'វាផុតកំណត់ហើយ។ សូមចាប់ផ្តើមម្តងទៀតពីម៉ឺនុយ។',
    tapAnswer: 'សូមចុចប៊ូតុងមួយខាងលើ ឬ ✖ បោះបង់។',
    similar: 'នេះមើលទៅដូចជាការកត់ត្រាដែលមានរួចហើយ៖',
    saveItAnyway: 'នៅតែចង់រក្សាទុកឬ?',
    pickCategory: '➕ ចំណាយថ្មី។ ប្រភេទអ្វី?',
    askAmount: (category: string) => `${category}៖ សូមផ្ញើចំនួនទឹកប្រាក់ ឧ. 12.50, $12.50, 50000៛ ឬ 50k។`,
    badAmount: 'ខ្ញុំអានចំនួននោះមិនបានទេ។ សាកល្បង 12.50, $12.50, 50000៛ ឬ 50k។',
    askTitle: 'ចំណាយលើអ្វី? ចុចឈ្មោះដែលធ្លាប់ប្រើ វាយឈ្មោះថ្មី ឬចុច រំលង។',
    askDate: 'នៅថ្ងៃណា? ចុចខាងក្រោម ឬវាយកាលបរិច្ឆេទ (YYYY-MM-DD ឬ DD/MM)។',
    badDate: 'ខ្ញុំអានកាលបរិច្ឆេទនោះមិនបានទេ។ សូមវាយជា YYYY-MM-DD ឬ DD/MM។',
    askLiters: 'ប៉ុន្មានលីត្រ? (ចុច រំលង បើមិនដឹង។)',
    badNumber: (min: number, max: number, unit: string) => `សូមផ្ញើលេខពី ${min} ដល់ ${max} ${unit}។`,
    noChild: 'សូមបន្ថែមកូន ព្រមទាំងថ្ងៃខែឆ្នាំកំណើត នៅក្នុង FamilyFlow → សមាជិកគ្រួសារ ជាមុនសិន។',
    pickChild: '📏 វាស់សម្រាប់កូនមួយណា?',
    askHeight: (name: string) => `📏 ${name}៖ កម្ពស់ប៉ុន្មាន cm?`,
    askWeight: 'ទម្ងន់ប៉ុន្មាន kg?',
    askHead: 'រង្វង់ក្បាលប៉ុន្មាន cm? (ចុច រំលង បើមិនបានវាស់។)',
    growthOdd: (previous: string) => `លេខនេះខុសគ្នាច្រើនពីការវាស់លើកមុន (${previous})។ តើត្រឹមត្រូវទេ?`,
    pickHealthType: '🩺 កំណត់ត្រាប្រភេទអ្វី?',
    healthTypes: { Visit: '🩺 ជួបពេទ្យ', Vaccine: '💉 វ៉ាក់សាំង', Medication: '💊 ថ្នាំ', Illness: '🤒 ជំងឺ', Grooming: '✂️ កាត់សក់' },
    pickMember: 'សម្រាប់អ្នកណា?',
    askHealthTitle: 'សូមវាយចំណងជើងខ្លីៗ (ឧ. ពិនិត្យសុខភាពជាមួយវេជ្ជបណ្ឌិត សុខ)។',
    askVaccine: 'វ៉ាក់សាំងមួយណា? ចុចមួយដែលដល់ពេលចាក់ ឬវាយឈ្មោះ។',
    badTitle: 'សូមវាយចំណងជើង (យ៉ាងច្រើន 200 តួអក្សរ)។',
    healthSaved: (what: string) => `🩺 បានរក្សាទុក៖ ${what}`,
    statuses: { Scheduled: 'បានណាត់ទុក', Completed: 'រួចរាល់', Active: 'កំពុងបន្ត' },

    pickPeriod: '📊 រយៈពេលណា?',
    periods: { week: 'សប្តាហ៍នេះ', month: 'ខែនេះ', lastMonth: 'ខែមុន', year: 'ឆ្នាំនេះ' },
    csvButton: '📄 CSV',
    reportTotal: (total: string, n: number) => `សរុប៖ ${total} · ${n} ការចំណាយ`,
    dailyAverage: (amount: string) => `មធ្យមក្នុងមួយថ្ងៃ៖ ${amount}`,
    vsPrevious: (change: string, previous: string) => `ធៀបនឹងរយៈពេលមុន៖ ${change} (${previous})`,
    budgetUsed: (percent: number, budget: string) => `ថវិកាបានប្រើ៖ ${percent}% នៃ ${budget}`,
    byCategory: 'តាមប្រភេទ',
    topTitles: 'ចំណាយច្រើនជាងគេ 5',
    biggest: (what: string) => `ធំជាងគេ៖ ${what}`,
    nothingInPeriod: 'មិនមានការចំណាយក្នុងរយៈពេលនេះទេ។',

    notifyTitle: '🔔 តើចង់ឱ្យខ្ញុំផ្ញើអ្វីខ្លះមកការជជែកនេះ? ចុចដើម្បីបើក ឬបិទ។',
    prefs: {
      digest: 'សង្ខេបពេលព្រឹក (ម៉ោង 08:00)',
      alerts: 'ការរំលឹក និងសកម្មភាពគ្រួសារ',
      budget: 'ការព្រមានអំពីថវិកា',
      weekly: 'សង្ខេបចំណាយរៀងរាល់ថ្ងៃច័ន្ទ',
      monthly: 'របាយការណ៍ប្រចាំខែ (ថ្ងៃទី 1)',
      backup: 'ឯកសារបម្រុងទុកទិន្នន័យប្រចាំខែ (អ្នកគ្រប់គ្រង)',
      medicine: 'ការរំលឹកអំពីថ្នាំ',
    },
    digestTitle: (date: string) => `☀️ អរុណសួស្តី! ${date}`,
    renewsToday: (title: string, amount: string) => `🔁 បន្តការជាវថ្ងៃនេះ៖ ${title} ${amount}`,
    policyDue: (title: string, amount: string, days: number) =>
      days < 0 ? `🛡️ ${title}៖ ${amount} ហួសកំណត់ ${-days} ថ្ងៃ` : days === 0 ? `🛡️ ${title}៖ ត្រូវបង់ ${amount} ថ្ងៃនេះ` : `🛡️ ${title}៖ ត្រូវបង់ ${amount} ក្នុង ${days} ថ្ងៃ`,
    billDue: (title: string, amount: string, days: number) =>
      days < 0
        ? `💧 ${title}៖ ${amount} ហួសកំណត់ ${-days} ថ្ងៃ`
        : days === 0
          ? `💧 ${title}៖ ត្រូវបង់ ${amount} ថ្ងៃនេះ`
          : `💧 ${title}៖ ត្រូវបង់ ${amount} ក្នុង ${days} ថ្ងៃ`,
    waterNone: 'មិនទាន់មានវិក្កយបត្រទឹកទេ។ សូមផ្ញើរូបថតវិក្កយបត្រមកខ្ញុំ ឬបន្ថែមក្នុងកម្មវិធី (ហិរញ្ញវត្ថុ → សេវាកម្ម)។',
    waterLast: (date: string, amount: string, m3: number, perM3: string) => `💧 ទឹក · ${date}\n${amount}${m3 ? ` · ${m3} ម៉ែត្រគូប` : ''}${perM3}`,
    waterVs: (percent: number) => ` (${percent > 0 ? '▲' : percent < 0 ? '▼' : '='} ${Math.abs(percent)}% ធៀបនឹងវិក្កយបត្រមុន)`,
    waterUnpaid: (days: number, date: string) =>
      days < 0 ? `⚠️ មិនទាន់បង់៖ ហួសកំណត់ ${-days} ថ្ងៃ (ត្រូវបង់ថ្ងៃ ${date})` : `⏳ មិនទាន់បង់៖ បង់មុនថ្ងៃ ${date}${days === 0 ? ' (ថ្ងៃនេះ)' : ` (ក្នុង ${days} ថ្ងៃទៀត)`}`,
    waterPaid: '✅ បានបង់រួច',
    waterAverage: (n: number, amount: string) => `មធ្យមនៃវិក្កយបត្រ ${n} ចុងក្រោយ៖ ${amount}`,
    gasDue: (date: string) => `⛽ ដល់ពេលចាក់សាំងហើយ (ជាធម្មតាប្រហែលថ្ងៃ ${date})`,
    spentYesterday: (amount: string) => `💵 ចំណាយម្សិលមិញ៖ ${amount}`,
    monthSoFar: (spent: string, budget?: string, percent?: number) => `📆 ខែនេះ៖ ${spent}${budget ? ` នៃ ${budget} (${percent}%)` : ''}`,
  },
} satisfies Record<Lang, unknown>;

export const usd = (n: number) => `$${n.toFixed(2)}`;

/** Riel shown as typed, with dollars: "80,000៛ ($20.00)". */
export const money = (amountUsd: number, currency?: string | null, riel?: number | null) =>
  currency === 'KHR' ? `${(riel ?? usdToRiel(amountUsd)).toLocaleString('en-US')}៛ (${usd(amountUsd)})` : usd(amountUsd);

export const log = (db: Db, chatId: number, role: 'user' | 'bot' | 'saved', text: string, updateId: number | null = null) =>
  db.query<{ id: string }>(
    `INSERT INTO telegram_log (chat_id, update_id, role, text) VALUES ($1, $2, $3, $4) ON CONFLICT (update_id) DO NOTHING RETURNING id`,
    [chatId, updateId, role, text.slice(0, 2000)],
  );

/** Sends a reply and keeps it in the chat log (the AI reads the last few turns). */
export const replier = (db: Db, chatId: number) => async (text: string, buttons?: Buttons | Menu) => {
  await sendMessage(chatId, text, buttons);
  await log(db, chatId, 'bot', text);
};

export const categoryLabel = (category: string, lang: Lang) => (translations[lang] as Record<string, string>)[category.toLowerCase()] ?? category;

/** One line for a saved expense: "Coffee $2.50 · Food · 2026-10-06" (riel shown as typed, with dollars). */
export const describeExpense = (
  e: { title: string; amount: number; currency?: string | null; riel?: number | null; category: string; location?: string | null; date: string },
  lang: Lang,
) => [`${e.title} ${money(e.amount, e.currency, e.riel)}`, categoryLabel(e.category, lang), e.location, e.date].filter(Boolean).join(' · ');

/** Under a quick entry: undo it, or fix its category. `ref` is how the entry is remembered in the chat log. */
export const entryButtons = (lang: Lang, ref: string, withCategory = true): Buttons => [
  [{ text: COPY[lang].undoButton, data: `u:${ref}` }, ...(withCategory ? [{ text: COPY[lang].categoryButton, data: `c:${ref}` }] : [])],
];

/** The main menu: a keyboard that stays under the chat. Its keys arrive as plain messages and are matched by label. */
export const mainMenu = (lang: Lang, role: Role = 'User'): Menu => {
  const t = COPY[lang];
  // The Mini App key (when there is an https address to open it at) opens the app inside Telegram instead of sending a message.
  const app = webAppUrl();
  const open = app ? [{ text: t.menuApp, webApp: app }] : [];
  if (role === 'Guest')
    return {
      menu: [
        [t.menuAddress, t.menuEmergency],
        [t.menuWifi, ...open],
      ],
    };
  if (role === 'Child')
    return {
      menu: [
        [t.menuAddress, t.menuTasks],
        [t.menuPocket, t.menuEmergency],
        [t.menuWifi, ...open],
      ],
    };
  return {
    menu: [
      [t.menuAddress, t.menuTasks],
      [t.menuExpense, { text: t.menuPlace, location: true }],
      [t.menuSick, t.menuMedicine],
      [t.menuHealth, t.menuGrowth],
      [t.menuToday, t.menuReport],
      [t.menuEmergency, t.menuNotify],
      ...(open.length ? [open] : []),
    ],
  };
};

const MENU_ACTIONS = [
  'expense',
  'growth',
  'health',
  'report',
  'today',
  'notify',
  'address',
  'emergency',
  'tasks',
  'wifi',
  'pocket',
  'medicine',
  'sick',
] as const;
type MenuAction = (typeof MENU_ACTIONS)[number];

/** Which menu key was tapped, in either language (someone may switch the app's language after the keyboard was sent). */
export const menuAction = (text: string): MenuAction | null => {
  for (const t of [COPY.en, COPY.km]) {
    const labels = [
      t.menuExpense,
      t.menuGrowth,
      t.menuHealth,
      t.menuReport,
      t.menuToday,
      t.menuNotify,
      t.menuAddress,
      t.menuEmergency,
      t.menuTasks,
      t.menuWifi,
      t.menuPocket,
      t.menuMedicine,
      t.menuSick,
    ];
    const i = labels.indexOf(text);
    if (i >= 0) return MENU_ACTIONS[i];
  }
  return null;
};

export const EXPENSE_COLUMNS = 'id, title, amount, category, date, issubscription, currency, riel, location, source, ref, details, liters';

/** The fields the duplicate checks and reports read (models.ts has the full mapping for the app). */
export const expenseFromRow = (r: Row): Expense => ({
  id: String(r.id),
  title: String(r.title ?? ''),
  amount: Number(r.amount),
  category: r.category,
  date: String(r.date ?? ''),
  isSubscription: !!r.issubscription,
  currency: r.currency === 'KHR' ? 'KHR' : 'USD',
  riel: r.riel === null || r.riel === undefined ? undefined : Number(r.riel),
  location: r.location || undefined,
  source: r.source === 'statement' || r.source === 'telegram' ? r.source : undefined,
  ref: r.ref || undefined,
  details: r.details || undefined,
  liters: r.liters === null || r.liters === undefined ? undefined : Number(r.liters),
});
