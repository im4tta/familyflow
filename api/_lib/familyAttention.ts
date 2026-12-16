import { type AttentionItem, attention } from '../../shared/attention.js';
import { attentionText } from '../../shared/attentionText.js';
import type { Assignment, FamilyDocument, Goal, SchoolEvent } from '../../shared/records.js';
import { translate } from '../../shared/translate.js';
import type { Db } from './db.js';
import { loadLoans } from './loans.js';
import { loadRecords } from './records.js';

/** What needs the family's attention today (shared/attention.ts), read from the database. For parents only: the caller decides who may see it. */
export const loadAttention = async (db: Db, today: string): Promise<AttentionItem[]> => {
  const [records, loans, caregivers] = await Promise.all([
    loadRecords(db, ['assignment', 'schoolEvent', 'document', 'goal']),
    loadLoans(db),
    db.query<{ id: string; name: string }>(`SELECT id, name FROM caregivers`),
  ]);
  return attention(
    {
      loans: loans.loans,
      payments: loans.payments,
      assignments: records.assignment as Assignment[],
      events: records.schoolEvent as SchoolEvent[],
      documents: records.document as FamilyDocument[],
      goals: records.goal as Goal[],
      names: new Map(caregivers.map((c) => [c.id, c.name.replace(/\s*\(.*\)$/, '')])),
    },
    today,
  );
};

const EMOJI = { Loans: '🏦', Education: '🎒', Documents: '📄', Goals: '🎯' } as const;

/** One line per item in the reader's language, for Telegram ("🎒 Vichea: "Reading" is due Tomorrow"). */
export const attentionLines = (items: readonly AttentionItem[], lang: 'en' | 'km'): string[] =>
  items.map(
    (i) =>
      `${EMOJI[i.area]} ${attentionText(
        i,
        (key) => translate(lang, key),
        (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(lang === 'km' ? 'km' : 'en', { day: 'numeric', month: 'short' }),
      )}`,
  );
