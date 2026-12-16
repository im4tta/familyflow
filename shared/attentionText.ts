import type { AttentionItem, AttentionKind } from './attention.js';

/** The translation key of each kind of item; the texts have {who}, {title}, {when} and {date} in them. */
const KEY: Record<AttentionKind, string> = {
  loanLate: 'attLoanLate',
  loanDue: 'attLoanDue',
  homeworkLate: 'attHomeworkLate',
  homeworkDue: 'attHomeworkDue',
  schoolEvent: 'attSchoolEvent',
  documentExpired: 'attDocumentExpired',
  documentExpiring: 'attDocumentExpiring',
  goalLate: 'attGoalLate',
  goalDue: 'attGoalDue',
};

/** "today", "tomorrow", "in 3 days" in the reader's language (the app's own words for them). */
const when = (days: number, t: (key: string) => string): string =>
  days <= 0 ? t('datesToday') : days === 1 ? t('datesTomorrow') : t('datesInDays').replace('{n}', String(days));

/** One line about an item, in the reader's language. `fmtDate` writes a date the way that reader expects ("12 Oct"). */
export const attentionText = (item: AttentionItem, t: (key: string) => string, fmtDate: (iso: string) => string): string =>
  t(KEY[item.kind])
    .replace('{who}', item.who ? `${item.who}: ` : '')
    .replace('{title}', item.title)
    .replace('{when}', when(item.days, t))
    .replace('{date}', fmtDate(item.date));
