import { clockText } from './medicine.js';
import { translations } from './translations.js';

export type NotifKind =
  | 'visitToday'
  | 'visitTomorrow'
  | 'healthReminder'
  | 'tripToday'
  | 'tripTomorrow'
  | 'vaccinesDue'
  | 'renewalTomorrow'
  | 'trialEnds'
  | 'priceUp'
  | 'loanDue'
  | 'loanOverdue'
  | 'policyDue'
  | 'policyOverdue'
  | 'policyPayout'
  | 'billDue'
  | 'billOverdue'
  | 'savingsDue'
  | 'savingsLate'
  | 'familyMeeting'
  | 'familyAdded'
  | 'budgetWarning'
  | 'weeklySummary'
  | 'birthday'
  | 'familyDate'
  | 'tripTask'
  | 'choreDue'
  | 'choreSoon'
  | 'choreOverdue'
  | 'usualSoon'
  | 'usualLate'
  | 'pocketRequest'
  | 'pocketDecision'
  | 'pocketAllowance'
  | 'supplyLow'
  | 'eventDue'
  | 'homeworkDue'
  | 'homeworkOverdue'
  | 'schoolEvent'
  | 'documentExpiring'
  | 'documentExpired'
  | 'goalDue'
  | 'medDue'
  | 'medLate'
  | 'medEnds'
  | 'illDoseOk'
  | 'illTempCheck'
  | 'illBetter'
  | 'illMissingDose'
  | 'illDayReview'
  | 'illDoctorNow'
  | 'illDoctorDays'
  | 'weighAgain'
  | 'doseGiven'
  | 'doseUndone'
  | 'tempLogged'
  | 'morningBrief'
  | 'test';
export type NotifModule =
  | 'Health'
  | 'Development'
  | 'Planning'
  | 'Finance'
  | 'Caregivers'
  | 'Board'
  | 'Dashboard'
  | 'Dates'
  | 'Chores'
  | 'Education'
  | 'Loans'
  | 'Documents'
  | 'Goals'
  | 'Pocket'
  | 'Shopping'
  | 'Medicine'
  | 'Calendar';
export type Lang = 'en' | 'km';

export type NotifWhat = 'health' | 'trip' | 'milestone' | 'growth' | 'member' | 'statement' | 'payment' | 'savings';

export interface NotifParams {
  title?: string;
  name?: string;
  /** Vaccine codes; rendered as a localized, truncated list. */
  codes?: string[];
  amount?: string;
  /** Days until a payment is due; for an overdue one, how many days late it is. */
  days?: number;
  actor?: string;
  what?: NotifWhat;
  module?: NotifModule;
  /** Share of the monthly budget used (budget alerts). */
  percent?: number;
  /** A second money amount: the budget, or the month so far. */
  total?: string;
  /** An expense category key such as "Food" (rendered translated). */
  category?: string;
  /** Age turned (birthdays) or which anniversary it is. */
  years?: number;
  /** The translation key of a built-in trip task, so the reminder is in the reader's language. */
  titleKey?: string;
  /** The day of the month a regular bill is usually paid. */
  day?: number;
  /** A parent's answer to a pocket money request, and what they wrote with it. */
  /** A family event's time of day, when it has one. */
  time?: string;
  approved?: boolean;
  reply?: string;
  /** wedding, anniversary or other: what a saved family date is. */
  dateKind?: 'birthday' | 'wedding' | 'anniversary' | 'other';
}

type Resolved = NotifParams & { list: string; whatText: string; when: string; categoryText: string };

const COPY: Record<Lang, Record<NotifKind, (p: Resolved) => string>> = {
  en: {
    visitToday: (p) => `Today: ${p.title}`,
    visitTomorrow: (p) => `Tomorrow: ${p.title}`,
    healthReminder: (p) => `Reminder: ${p.title}`,
    tripToday: (p) => `Starts today: ${p.title}`,
    tripTomorrow: (p) => `Starts tomorrow: ${p.title}`,
    vaccinesDue: (p) => `${p.name} has ${p.codes?.length} vaccine${p.codes?.length === 1 ? '' : 's'} due: ${p.list}`,
    renewalTomorrow: (p) => `${p.title} renews tomorrow (${p.amount})`,
    trialEnds: (p) => `Free trial of ${p.title} ends ${p.when}, then ${p.amount}. Cancel before then if you do not want it.`,
    priceUp: (p) => `${p.title} now costs ${p.amount} (it was ${p.total}). Update it in Finance if the price has changed.`,
    loanDue: (p) => (p.title ? `${p.title}: ${p.amount} is due ${p.when}` : `Loan payment ${p.amount} is due ${p.when}`),
    loanOverdue: (p) => `${p.title}: ${p.amount} is ${p.days} day${p.days === 1 ? '' : 's'} overdue. Please pay soon`,
    policyDue: (p) => `${p.title}: ${p.amount} is due ${p.when}`,
    policyOverdue: (p) => `${p.title}: ${p.amount} is ${p.days} day${p.days === 1 ? '' : 's'} overdue. Please pay soon`,
    billDue: (p) => `${p.title}: ${p.amount} is due ${p.when}`,
    billOverdue: (p) => `${p.title}: ${p.amount} is ${p.days} day${p.days === 1 ? '' : 's'} late. Please pay soon`,
    policyPayout: (p) => `${p.title}: the payout${p.amount ? ` (${p.amount})` : ''} for ${p.name} is ${p.when}`,
    savingsDue: (p) => `${p.title}: it is payday, set aside ${p.amount} first`,
    savingsLate: (p) => `${p.title}: ${p.amount} is not saved yet this month (${p.days} days since payday)`,
    familyMeeting: () => `Family meeting time: look back on the week together and celebrate the good things`,
    familyAdded: (p) => `${p.actor} added ${p.whatText}: ${p.title}`,
    budgetWarning: (p) => `${p.percent}% of this month's budget is used: ${p.amount} of ${p.total}`,
    weeklySummary: (p) => `Last week: ${p.amount} spent${p.categoryText ? `, most on ${p.categoryText}` : ''}. This month so far: ${p.total}`,
    birthday: (p) =>
      p.days
        ? `${p.name}'s birthday is ${p.when}${p.years ? ` (turning ${p.years})` : ''}`
        : `Today is ${p.name}'s birthday 🎂${p.years ? ` Turning ${p.years}!` : ''}`,
    familyDate: (p) => {
      const count = p.years ? ` (${p.years} year${p.years === 1 ? '' : 's'})` : '';
      return p.days ? `${p.title}${count} is ${p.when}` : `Today: ${p.title}${count} 💞`;
    },
    tripTask: (p) => (p.days && p.days > 0 ? `Trip plan: ${p.title} is due ${p.when}` : `Trip plan: ${p.title} is due today`),
    choreDue: (p) => `Time for: ${p.title}`,
    choreSoon: (p) => `${p.title} is due ${p.when}`,
    choreOverdue: (p) => `Still not done: ${p.title} (${p.days} day${p.days === 1 ? '' : 's'} ago)`,
    usualSoon: (p) => `${p.title}: usually paid around day ${p.day} of the month (about ${p.amount}). Nothing recorded this month yet.`,
    usualLate: (p) => `${p.title}: usually paid by day ${p.day}, and nothing is recorded this month. Was it paid?`,
    pocketRequest: (p) => `${p.name} asks to spend ${p.amount} on ${p.title}`,
    pocketDecision: (p) =>
      `${p.approved ? `Yes! ${p.title} (${p.amount}) was approved.` : `${p.title} (${p.amount}) was not approved this time.`}${p.reply ? ` "${p.reply}"` : ''}`,
    pocketAllowance: (p) => `Your pocket money ${p.amount} has arrived.`,
    supplyLow: (p) => `${p.title} is probably running low (usually every ${p.days} days). It is on the shopping list.`,
    eventDue: (p) => `${p.title}${p.time ? ` at ${p.time}` : ''} is ${p.when}`,
    homeworkDue: (p) => `${p.name}: homework “${p.title}” is due ${p.when}`,
    homeworkOverdue: (p) => `${p.name}: homework “${p.title}” is ${p.days} day${p.days === 1 ? '' : 's'} overdue`,
    schoolEvent: (p) => `${p.name}: ${p.title} is ${p.when}`,
    documentExpiring: (p) => `${p.title}${p.name ? ` (${p.name})` : ''} expires ${p.when}`,
    documentExpired: (p) => `${p.title}${p.name ? ` (${p.name})` : ''} expired ${p.days} day${p.days === 1 ? '' : 's'} ago`,
    goalDue: (p) => `Goal: ${p.title} is due ${p.when}`,
    medDue: (p) => `${p.name ? `${p.name}: ` : ''}time for ${p.title}${p.amount ? ` (${p.amount})` : ''}`,
    medLate: (p) =>
      `${p.name ? `${p.name}: ` : ''}${p.title} was due at ${clockText(p.time || '00:00', 'en')} and is not marked as given. Give it, or skip it.`,
    medEnds: (p) => `${p.name ? `${p.name}: ` : ''}today is the last day of ${p.title}. Make sure every dose is given.`,
    illDoseOk: (p) => `${p.name ? `${p.name}: ` : ''}${p.title} may be given again now, if the fever is still there.`,
    illTempCheck: (p) => `${p.name ? `${p.name}: ` : ''}time to check the temperature again (it was ${p.title} °C at ${clockText(p.time || '00:00', 'en')}).`,
    illBetter: (p) => `${p.name ? `${p.name}: ` : ''}no fever for 2 days. Better now? Close “${p.title}” when they are.`,
    illMissingDose: (p) =>
      `${p.name ? `${p.name}: ` : ''}${p.title} °C at ${clockText(p.time || '00:00', 'en')}. Was medicine given? Nothing is written down near it.`,
    illDayReview: (p) => `${p.name ? `${p.name}: ` : ''}today’s log for “${p.title}”. Anything missing?`,
    illDoctorNow: (p) =>
      `🚨 ${p.name ? `${p.name}: ` : ''}${p.title} °C at ${clockText(p.time || '00:00', 'en')}. A temperature this high should be seen by a doctor now. Call the doctor.`,
    illDoctorDays: (p) => `🚨 ${p.name ? `${p.name} ` : ''}has had a fever on ${p.days} days. A fever this long should be seen by a doctor. Call the doctor.`,
    doseGiven: (p) =>
      `💊 ${p.actor || 'Someone'} gave ${p.name ? `${p.name} ` : ''}${p.title}${p.amount ? ` ${p.amount}` : ''} at ${clockText(p.time || '00:00', 'en')}. No need to give it again.`,
    doseUndone: (p) =>
      `↩️ ${p.actor || 'Someone'} undid ${p.title}${p.amount ? ` ${p.amount}` : ''} at ${clockText(p.time || '00:00', 'en')}: it was NOT given${p.name ? ` to ${p.name}` : ''}.`,
    tempLogged: (p) => `🌡 ${p.actor || 'Someone'}: ${p.name ? `${p.name} ` : ''}${p.title} °C at ${clockText(p.time || '00:00', 'en')}.`,
    weighAgain: (p) =>
      `${p.name ? `${p.name} ` : ''}is better. ${p.amount ? `The medicine dose guide uses ${p.amount} (weighed ${p.days} days ago): weigh ${p.name || 'them'} again so it stays right.` : `No weight is written down yet: weigh ${p.name || 'them'} so the medicine dose guide can work.`}${p.codes?.length ? ` Vaccines put off: ${p.list}.` : ''}`,
    morningBrief: (p) =>
      p.name
        ? `Good morning. ${p.name} is still ill (${p.title}, day ${p.days}): write down the temperature and every dose today.`
        : 'Good morning. Tap to see today for the family.',
    test: () => 'Push notifications are working on this device.',
  },
  km: {
    visitToday: (p) => `ថ្ងៃនេះ៖ ${p.title}`,
    visitTomorrow: (p) => `ថ្ងៃស្អែក៖ ${p.title}`,
    healthReminder: (p) => `រំលឹក៖ ${p.title}`,
    tripToday: (p) => `ចាប់ផ្តើមថ្ងៃនេះ៖ ${p.title}`,
    tripTomorrow: (p) => `ចាប់ផ្តើមថ្ងៃស្អែក៖ ${p.title}`,
    vaccinesDue: (p) => `${p.name} មានវ៉ាក់សាំង ${p.codes?.length} ត្រូវចាក់៖ ${p.list}`,
    renewalTomorrow: (p) => `${p.title} បន្តសេវាថ្ងៃស្អែក (${p.amount})`,
    trialEnds: (p) => `ការសាកល្បងឥតគិតថ្លៃរបស់ ${p.title} ផុតកំណត់ ${p.when} បន្ទាប់មក ${p.amount}។ បោះបង់មុនពេលនោះ ប្រសិនបើអ្នកមិនចង់បាន។`,
    priceUp: (p) => `${p.title} ឥឡូវថ្លៃ ${p.amount} (ពីមុន ${p.total})។ សូមកែតម្លៃក្នុងហិរញ្ញវត្ថុ ប្រសិនបើតម្លៃបានប្តូរ។`,
    loanDue: (p) => (p.title ? `${p.title}៖ ត្រូវបង់ ${p.amount} ${p.when}` : `ត្រូវបង់ប្រាក់កម្ចី ${p.amount} ${p.when}`),
    loanOverdue: (p) => `${p.title}៖ ហួសកំណត់បង់ ${p.amount} រួច ${p.days} ថ្ងៃហើយ សូមបង់ឱ្យបានឆាប់`,
    policyDue: (p) => `${p.title}៖ ត្រូវបង់ ${p.amount} ${p.when}`,
    policyOverdue: (p) => `${p.title}៖ ហួសកំណត់បង់ ${p.amount} រួច ${p.days} ថ្ងៃហើយ សូមបង់ឱ្យបានឆាប់`,
    billDue: (p) => `${p.title}៖ ត្រូវបង់ ${p.amount} ${p.when}`,
    billOverdue: (p) => `${p.title}៖ ហួសកំណត់បង់ ${p.amount} រួច ${p.days} ថ្ងៃហើយ សូមបង់ឱ្យបានឆាប់`,
    policyPayout: (p) => `${p.title}៖ ការទទួលប្រាក់${p.amount ? ` (${p.amount})` : ''} សម្រាប់ ${p.name} ${p.when}`,
    savingsDue: (p) => `${p.title}៖ ដល់ថ្ងៃបើកប្រាក់ហើយ សូមដាក់ ${p.amount} ទុកជាមុនសិន`,
    savingsLate: (p) => `${p.title}៖ ខែនេះមិនទាន់បានសន្សំ ${p.amount} ទេ (${p.days} ថ្ងៃបន្ទាប់ពីថ្ងៃបើកប្រាក់)`,
    familyMeeting: () => `ដល់ពេលប្រជុំគ្រួសារហើយ៖ មើលសប្តាហ៍កន្លងមកជាមួយគ្នា ហើយអបអរសាទរអ្វីដែលល្អ`,
    familyAdded: (p) => `${p.actor} បានបន្ថែម ${p.whatText}៖ ${p.title}`,
    budgetWarning: (p) => `បានប្រើ ${p.percent}% នៃថវិកាខែនេះ៖ ${p.amount} ក្នុងចំណោម ${p.total}`,
    weeklySummary: (p) => `សប្តាហ៍មុន៖ ចំណាយ ${p.amount}${p.categoryText ? ` ច្រើនជាងគេលើ ${p.categoryText}` : ''}។ ខែនេះរហូតមកដល់ពេលនេះ៖ ${p.total}`,
    birthday: (p) =>
      p.days
        ? `ថ្ងៃកំណើតរបស់ ${p.name} ${p.when}${p.years ? ` (គម្រប់អាយុ ${p.years} ឆ្នាំ)` : ''}`
        : `ថ្ងៃនេះជាថ្ងៃកំណើតរបស់ ${p.name} 🎂${p.years ? ` គម្រប់អាយុ ${p.years} ឆ្នាំ!` : ''}`,
    familyDate: (p) => {
      const count = p.years ? ` (${p.years} ឆ្នាំ)` : '';
      return p.days ? `${p.title}${count} ${p.when}` : `ថ្ងៃនេះ៖ ${p.title}${count} 💞`;
    },
    tripTask: (p) => (p.days && p.days > 0 ? `ផែនការធ្វើដំណើរ៖ ${p.title} ត្រូវធ្វើ ${p.when}` : `ផែនការធ្វើដំណើរ៖ ${p.title} ត្រូវធ្វើថ្ងៃនេះ`),
    choreDue: (p) => `ដល់ពេលធ្វើ៖ ${p.title}`,
    choreSoon: (p) => `${p.title} ត្រូវធ្វើ ${p.when}`,
    choreOverdue: (p) => `នៅមិនទាន់ធ្វើ៖ ${p.title} (${p.days} ថ្ងៃមុន)`,
    usualSoon: (p) => `${p.title}៖ ជាធម្មតាបង់ប្រហែលថ្ងៃទី ${p.day} នៃខែ (ប្រមាណ ${p.amount})។ ខែនេះមិនទាន់មានកត់ត្រាទេ។`,
    usualLate: (p) => `${p.title}៖ ជាធម្មតាបង់ត្រឹមថ្ងៃទី ${p.day} ហើយខែនេះមិនទាន់មានកត់ត្រាទេ។ តើបានបង់ហើយឬនៅ?`,
    pocketRequest: (p) => `${p.name} សុំចំណាយ ${p.amount} សម្រាប់ ${p.title}`,
    pocketDecision: (p) =>
      `${p.approved ? `បានអនុញ្ញាត! ${p.title} (${p.amount})។` : `${p.title} (${p.amount}) មិនត្រូវបានអនុញ្ញាតលើកនេះទេ។`}${p.reply ? ` "${p.reply}"` : ''}`,
    pocketAllowance: (p) => `ប្រាក់ហោប៉ៅរបស់អ្នក ${p.amount} បានមកដល់ហើយ។`,
    supplyLow: (p) => `${p.title} ប្រហែលជាជិតអស់ហើយ (ជាធម្មតារៀងរាល់ ${p.days} ថ្ងៃ)។ វាស្ថិតនៅក្នុងបញ្ជីទិញ។`,
    eventDue: (p) => `${p.title}${p.time ? ` ម៉ោង ${p.time}` : ''} ${p.when}`,
    homeworkDue: (p) => `${p.name}៖ កិច្ចការផ្ទះ "${p.title}" ត្រូវប្រគល់ ${p.when}`,
    homeworkOverdue: (p) => `${p.name}៖ កិច្ចការផ្ទះ "${p.title}" ហួសកាលកំណត់ ${p.days} ថ្ងៃ`,
    schoolEvent: (p) => `${p.name}៖ ${p.title} ${p.when}`,
    documentExpiring: (p) => `${p.title}${p.name ? ` (${p.name})` : ''} ផុតកំណត់ ${p.when}`,
    documentExpired: (p) => `${p.title}${p.name ? ` (${p.name})` : ''} ផុតកំណត់ ${p.days} ថ្ងៃមុន`,
    goalDue: (p) => `គោលដៅ៖ ${p.title} ដល់កំណត់ ${p.when}`,
    medDue: (p) => `${p.name ? `${p.name}៖ ` : ''}ដល់ពេលឲ្យ ${p.title}${p.amount ? ` (${p.amount})` : ''}`,
    medLate: (p) => `${p.name ? `${p.name}៖ ` : ''}${p.title} ដល់ពេលនៅម៉ោង ${clockText(p.time || '00:00', 'km')} ហើយ ប៉ុន្តែមិនទាន់កត់ថាបានឲ្យទេ។ សូមឲ្យ ឬរំលង។`,
    medEnds: (p) => `${p.name ? `${p.name}៖ ` : ''}ថ្ងៃនេះជាថ្ងៃចុងក្រោយនៃ ${p.title}។ សូមប្រាកដថាបានឲ្យគ្រប់លើក។`,
    illDoseOk: (p) => `${p.name ? `${p.name}៖ ` : ''}អាចឲ្យ ${p.title} ម្តងទៀតបានហើយ ប្រសិនបើនៅគ្រុនក្តៅ។`,
    illTempCheck: (p) => `${p.name ? `${p.name}៖ ` : ''}ដល់ពេលវាស់សីតុណ្ហភាពម្តងទៀត (${p.title} °C ម៉ោង ${clockText(p.time || '00:00', 'km')})។`,
    illBetter: (p) => `${p.name ? `${p.name}៖ ` : ''}គ្មានគ្រុនក្តៅ ២ ថ្ងៃហើយ។ ធូរស្បើយហើយមែនទេ? បិទ «${p.title}» នៅពេលជា។`,
    illMissingDose: (p) => `${p.name ? `${p.name}៖ ` : ''}${p.title} °C ម៉ោង ${clockText(p.time || '00:00', 'km')}។ តើបានឲ្យថ្នាំទេ? មិនទាន់មានកត់ទេ។`,
    illDayReview: (p) => `${p.name ? `${p.name}៖ ` : ''}កំណត់ត្រាថ្ងៃនេះសម្រាប់ «${p.title}»។ មានអ្វីខ្វះទេ?`,
    illDoctorNow: (p) =>
      `🚨 ${p.name ? `${p.name}៖ ` : ''}${p.title} °C ម៉ោង ${clockText(p.time || '00:00', 'km')}។ សីតុណ្ហភាពខ្ពស់បែបនេះគួរឲ្យគ្រូពេទ្យពិនិត្យឥឡូវ។ សូមទូរស័ព្ទទៅគ្រូពេទ្យ។`,
    illDoctorDays: (p) => `🚨 ${p.name ? `${p.name} ` : ''}គ្រុនក្តៅ ${p.days} ថ្ងៃហើយ។ គ្រុនក្តៅយូរបែបនេះគួរឲ្យគ្រូពេទ្យពិនិត្យ។ សូមទូរស័ព្ទទៅគ្រូពេទ្យ។`,
    doseGiven: (p) =>
      `💊 ${p.actor || 'មាននរណាម្នាក់'} បានឲ្យ ${p.name ? `${p.name} ` : ''}${p.title}${p.amount ? ` ${p.amount}` : ''} ម៉ោង ${clockText(p.time || '00:00', 'km')}។ មិនចាំបាច់ឲ្យម្តងទៀតទេ។`,
    doseUndone: (p) =>
      `↩️ ${p.actor || 'មាននរណាម្នាក់'} បានលុប ${p.title}${p.amount ? ` ${p.amount}` : ''} ម៉ោង ${clockText(p.time || '00:00', 'km')}៖ មិនទាន់បានឲ្យ${p.name ? ` ${p.name}` : ''}ទេ។`,
    tempLogged: (p) => `🌡 ${p.actor || 'មាននរណាម្នាក់'}៖ ${p.name ? `${p.name} ` : ''}${p.title} °C ម៉ោង ${clockText(p.time || '00:00', 'km')}។`,
    weighAgain: (p) =>
      `${p.name ? `${p.name} ` : ''}ធូរស្បើយហើយ។ ${p.amount ? `ការណែនាំកម្រិតថ្នាំប្រើ ${p.amount} (ថ្លឹង ${p.days} ថ្ងៃមុន)៖ សូមថ្លឹង${p.name ? ` ${p.name}` : ''}ម្តងទៀត ដើម្បីឲ្យត្រឹមត្រូវ។` : `មិនទាន់មានទម្ងន់ទេ៖ សូមថ្លឹង${p.name ? ` ${p.name}` : ''} ដើម្បីឲ្យការណែនាំកម្រិតថ្នាំដំណើរការ។`}${p.codes?.length ? ` ថ្នាំបង្ការដែលបានពន្យារ៖ ${p.list}។` : ''}`,
    morningBrief: (p) => (p.name ? `អរុណសួស្តី។ ${p.name} នៅឈឺ (${p.title} ថ្ងៃទី ${p.days})៖ សូមកត់សីតុណ្ហភាព និងគ្រប់ដូសថ្ងៃនេះ។` : 'អរុណសួស្តី។ ចុចដើម្បីមើលថ្ងៃនេះសម្រាប់គ្រួសារ។'),
    test: () => 'ការជូនដំណឹងដំណើរការលើឧបករណ៍នេះ។',
  },
};

const WHAT: Record<Lang, Record<NotifWhat, string>> = {
  en: {
    health: 'a health record',
    trip: 'a trip',
    milestone: 'a milestone',
    growth: 'a growth record',
    member: 'a family member',
    statement: 'a bank statement',
    payment: 'an insurance payment',
    savings: 'money for savings',
  },
  km: {
    health: 'កំណត់ត្រាសុខភាព',
    trip: 'ដំណើរកម្សាន្ត',
    milestone: 'ខ្សែស្រឡាយសមិទ្ធផល',
    growth: 'កំណត់ត្រាកំណើន',
    member: 'សមាជិកគ្រួសារ',
    statement: 'របាយការណ៍ធនាគារ',
    payment: 'ការបង់ប្រាក់ធានារ៉ាប់រង',
    savings: 'ប្រាក់សន្សំ',
  },
};

const WHEN = (lang: Lang, days: number): string =>
  lang === 'en' ? (days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`) : days <= 0 ? 'ថ្ងៃនេះ' : days === 1 ? 'ថ្ងៃស្អែក' : `ក្នុង ${days} ថ្ងៃ`;

const MODULE_KEY: Record<NotifModule, string> = {
  Health: 'health',
  Development: 'development',
  Planning: 'planning',
  Finance: 'finance',
  Caregivers: 'caregivers',
  Board: 'board',
  Dashboard: 'appName',
  Dates: 'familyDates',
  Chores: 'chores',
  Education: 'education',
  Loans: 'loans',
  Documents: 'documents',
  Goals: 'goals',
  Pocket: 'pocket',
  Shopping: 'shopping',
  Medicine: 'medicine',
  Calendar: 'calendar',
};

/** The single place a notification turns into words, so the push banner and the in-app inbox always match. */
export const renderNotification = (lang: Lang, kind: NotifKind, params: NotifParams): { title: string; body: string } => {
  const dict = translations[lang] as Record<string, string>;
  const title = dict[MODULE_KEY[params.module ?? 'Dashboard']] ?? 'FamilyFlow';
  const codes = params.codes ?? [];
  const list =
    codes
      .slice(0, 3)
      .map((c) => vaccineLabel(lang, c))
      .join(', ') + (codes.length > 3 ? ` +${codes.length - 3}` : '');
  const resolved: Resolved = {
    ...params,
    title: (params.titleKey && dict[params.titleKey]) || params.title,
    list,
    whatText: params.what ? WHAT[lang][params.what] : '',
    when: WHEN(lang, params.days ?? 0),
    categoryText: params.category ? (dict[params.category.toLowerCase()] ?? params.category) : '',
  };
  return { title, body: COPY[lang][kind](resolved) };
};

/** A vaccine schedule code's name in the reader's language (the code itself when there is none). */
export const vaccineLabel = (lang: Lang, code: string): string => (translations[lang] as Record<string, string>)[code] ?? code;
