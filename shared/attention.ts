import { documentStatus } from './documents.js';
import { assignmentState } from './education.js';
import { daysUntil } from './leadTimes.js';
import { type Loan, type LoanPayment, loanState } from './loans.js';
import type { Assignment, FamilyDocument, Goal, SchoolEvent } from './records.js';

/**
 * What needs the family's attention today, across school, loans, documents and goals: one list, most urgent first, for the Home screen,
 * the assistant and the Telegram digest. Nothing here is stored; it is worked out from the records each time.
 */

export type AttentionKind =
  | 'loanLate'
  | 'loanDue'
  | 'homeworkLate'
  | 'homeworkDue'
  | 'schoolEvent'
  | 'documentExpired'
  | 'documentExpiring'
  | 'goalLate'
  | 'goalDue';
export type Severity = 'late' | 'today' | 'soon';
export type AttentionArea = 'Loans' | 'Education' | 'Documents' | 'Goals';

export interface AttentionItem {
  kind: AttentionKind;
  area: AttentionArea;
  severity: Severity;
  /** The id of the thing (a loan, an assignment, a document), to open it. */
  id: string;
  title: string;
  /** The child, loan or person it concerns. */
  who?: string;
  /** The date it falls on; days is the distance from today (negative once late). */
  date: string;
  days: number;
  /** For late loans: how many instalments are behind. */
  count?: number;
}

interface AttentionInput {
  loans?: readonly Loan[];
  payments?: readonly LoanPayment[];
  assignments?: readonly Assignment[];
  events?: readonly SchoolEvent[];
  documents?: readonly FamilyDocument[];
  goals?: readonly Goal[];
  /** Names by id, for "Vichea: Reading". */
  names?: ReadonlyMap<string, string>;
}

/** How far ahead things are worth a mention. */
const WINDOWS = { loan: 7, homework: 1, event: 7, document: 30, goal: 14 } as const;
/** How far back late things are still mentioned. */
const LATE_FOR = { homework: 14, document: 30, goal: 30 } as const;

const severityOf = (days: number): Severity => (days < 0 ? 'late' : days === 0 ? 'today' : 'soon');
const RANK: Record<Severity, number> = { late: 0, today: 1, soon: 2 };

export const attention = (input: AttentionInput, today: string): AttentionItem[] => {
  const items: AttentionItem[] = [];
  const names = input.names ?? new Map<string, string>();

  for (const loan of input.loans ?? []) {
    const s = loanState(loan, input.payments ?? [], today);
    if (s.closed) continue;
    const late = s.overdue[0];
    if (late)
      items.push({
        kind: 'loanLate',
        area: 'Loans',
        severity: 'late',
        id: loan.id,
        title: loan.name,
        date: late.date,
        days: -late.daysLate,
        count: s.overdue.length,
      });
    else if (s.next && s.next.days <= WINDOWS.loan)
      items.push({ kind: 'loanDue', area: 'Loans', severity: severityOf(s.next.days), id: loan.id, title: loan.name, date: s.next.date, days: s.next.days });
  }
  for (const a of input.assignments ?? []) {
    const state = assignmentState(a, today);
    if (state === 'completed' || state === 'submitted') continue;
    const days = daysUntil(a.dueDate, today);
    if (days < -LATE_FOR.homework || days > WINDOWS.homework) continue;
    items.push({
      kind: days < 0 ? 'homeworkLate' : 'homeworkDue',
      area: 'Education',
      severity: severityOf(days),
      id: a.id,
      title: a.title,
      who: names.get(a.childId),
      date: a.dueDate,
      days,
    });
  }
  for (const e of input.events ?? []) {
    const days = daysUntil(e.date, today);
    if (days < 0 || days > WINDOWS.event) continue;
    items.push({ kind: 'schoolEvent', area: 'Education', severity: severityOf(days), id: e.id, title: e.title, who: names.get(e.childId), date: e.date, days });
  }
  for (const d of input.documents ?? []) {
    const status = documentStatus(d, today);
    if (!d.expiry || (status !== 'expired' && status !== 'soon')) continue;
    const days = daysUntil(d.expiry, today);
    if (days < -LATE_FOR.document || days > WINDOWS.document) continue;
    items.push({
      kind: days < 0 ? 'documentExpired' : 'documentExpiring',
      area: 'Documents',
      severity: severityOf(days),
      id: d.id,
      title: d.title,
      who: d.memberId ? names.get(d.memberId) : undefined,
      date: d.expiry,
      days,
    });
  }
  for (const g of input.goals ?? []) {
    if (g.status !== 'active' || !g.targetDate) continue;
    const days = daysUntil(g.targetDate, today);
    if (days < -LATE_FOR.goal || days > WINDOWS.goal) continue;
    items.push({
      kind: days < 0 ? 'goalLate' : 'goalDue',
      area: 'Goals',
      severity: severityOf(days),
      id: g.id,
      title: g.title,
      who: g.childId ? names.get(g.childId) : undefined,
      date: g.targetDate,
      days,
    });
  }

  return items.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
};
