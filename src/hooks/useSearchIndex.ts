import { childName } from '@shared/children';
import { documentStatus } from '@shared/documents';
import type { CollectionName } from '@shared/records';
import type { SearchEntry } from '@shared/search';
import { type Caregiver, Category, type Expense, type MedicalRecord, type Milestone, type Trip } from '@shared/types';
import { useMemo } from 'react';
import { useLoans } from './useLoans';
import { useRecords } from './useRecords';

const ALL: CollectionName[] = ['schoolProfile', 'subject', 'assessment', 'assignment', 'attendance', 'schoolEvent', 'activity', 'document', 'goal'];

interface Sources {
  expenses: Expense[];
  health: MedicalRecord[];
  trips: Trip[];
  milestones: Milestone[];
  caregivers: Caregiver[];
}

/** Everything the app holds, as one list of things that can be found. Only built while the search is open. */
export const useSearchIndex = (src: Sources, today: string, enabled: boolean): SearchEntry[] => {
  const records = useRecords(ALL, undefined, enabled);
  const loans = useLoans(enabled);
  const { expenses, health, trips, milestones, caregivers } = src;
  return useMemo(() => {
    if (!enabled) return [];
    const who = (id?: string | null) => (id ? childName(caregivers.find((c) => c.id === id) ?? { name: '' }) : '');
    const r = records.data;
    const out: SearchEntry[] = [];
    for (const e of expenses)
      out.push({
        kind: 'expense',
        id: e.id,
        title: e.title,
        subtitle: `${e.category} · ${e.date}`,
        extra: [e.location, e.details].filter(Boolean).join(' '),
        date: e.date,
        target: { category: Category.Finance, id: e.id, type: 'Expense' },
      });
    for (const h of health)
      out.push({
        kind: 'health',
        id: h.id,
        title: h.title,
        subtitle: `${h.type} · ${h.date}`,
        extra: [h.doctorName, h.medicineName, h.notes].filter(Boolean).join(' '),
        date: h.date,
        target: { category: Category.Health, id: h.id },
      });
    for (const t of trips)
      out.push({
        kind: 'trip',
        id: t.id,
        title: t.title,
        subtitle: `${t.location} · ${t.startDate}`,
        date: t.startDate,
        target: { category: Category.Planning, id: t.id },
      });
    for (const m of milestones)
      out.push({
        kind: 'milestone',
        id: m.id,
        title: m.title,
        subtitle: m.category,
        extra: m.notes,
        target: { category: Category.Development, id: m.id, childId: m.childId ?? undefined },
      });
    for (const c of caregivers)
      out.push({
        kind: 'member',
        id: c.id,
        title: c.name,
        subtitle: c.role,
        extra: [c.phone, c.email].filter(Boolean).join(' '),
        target: { category: Category.Caregivers, id: c.id },
      });
    for (const p of r?.schoolProfile ?? [])
      out.push({
        kind: 'subject',
        id: p.id,
        title: p.schoolName,
        subtitle: who(p.childId),
        extra: [p.className, p.teacher].filter(Boolean).join(' '),
        target: { category: Category.Education, type: 'school', childId: p.childId },
      });
    for (const s of r?.subject ?? [])
      out.push({
        kind: 'subject',
        id: s.id,
        title: s.name,
        subtitle: who(s.childId),
        extra: [s.nameKm, s.nameEn, s.teacher].filter(Boolean).join(' '),
        target: { category: Category.Education, type: 'school', childId: s.childId },
      });
    for (const a of r?.assessment ?? [])
      out.push({
        kind: 'grade',
        id: a.id,
        title: a.title,
        subtitle: `${who(a.childId)} · ${a.score}/${a.maxScore} · ${a.date}`,
        extra: a.teacherComment,
        date: a.date,
        target: { category: Category.Education, type: 'grades', childId: a.childId },
      });
    for (const a of r?.assignment ?? [])
      out.push({
        kind: 'homework',
        id: a.id,
        title: a.title,
        subtitle: `${who(a.childId)} · ${a.dueDate}`,
        extra: a.notes,
        date: a.dueDate,
        target: { category: Category.Education, type: 'homework', childId: a.childId },
      });
    for (const e of r?.schoolEvent ?? [])
      out.push({
        kind: 'schoolEvent',
        id: e.id,
        title: e.title,
        subtitle: `${who(e.childId)} · ${e.date}`,
        extra: e.notes,
        date: e.date,
        target: { category: Category.Education, type: 'school', childId: e.childId },
      });
    for (const a of r?.activity ?? [])
      out.push({
        kind: 'activity',
        id: a.id,
        title: a.title,
        subtitle: `${who(a.childId)} · ${a.kind}`,
        extra: [a.location, a.achievement, a.notes].filter(Boolean).join(' '),
        date: a.date,
        target: { category: Category.Children, type: 'activities', childId: a.childId },
      });
    for (const d of r?.document ?? [])
      out.push({
        kind: 'document',
        id: d.id,
        title: d.title,
        subtitle: [d.category, who(d.memberId), documentStatus(d, today) === 'expired' ? d.expiry : null].filter(Boolean).join(' · '),
        extra: d.notes,
        date: d.expiry ?? d.date ?? undefined,
        target: { category: Category.Documents, id: d.id },
      });
    for (const g of r?.goal ?? [])
      out.push({
        kind: 'goal',
        id: g.id,
        title: g.title,
        subtitle: [g.category, who(g.childId)].filter(Boolean).join(' · '),
        extra: g.notes,
        date: g.targetDate ?? undefined,
        target: { category: Category.Goals },
      });
    for (const l of loans.data?.loans ?? [])
      out.push({
        kind: 'loan',
        id: l.id,
        title: l.name,
        subtitle: l.kind,
        extra: [l.lender, l.notes].filter(Boolean).join(' '),
        target: { category: Category.Loans, id: l.id },
      });
    return out;
  }, [enabled, expenses, health, trips, milestones, caregivers, records.data, loans.data, today]);
};
