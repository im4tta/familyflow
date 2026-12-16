import { todayISO } from '@shared/dates';
import { groupHits, type SearchHit, type SearchKind, search } from '@shared/search';
import type { Caregiver, Category, Expense, MedicalRecord, Milestone, TranslateFn, Trip } from '@shared/types';
import { readableTitle } from '@shared/vaccines';
import { Search as SearchIcon } from 'lucide-react';
import type React from 'react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { setActiveChild } from '../../hooks/useActiveChild';
import { useSearchIndex } from '../../hooks/useSearchIndex';
import { EmptyState, List, ListRow, Modal, Section } from '../UI';

const KIND_KEY: Record<SearchKind, string> = {
  expense: 'searchKindExpense',
  health: 'searchKindHealth',
  trip: 'searchKindTrip',
  milestone: 'searchKindMilestone',
  member: 'searchKindMember',
  subject: 'searchKindSchool',
  grade: 'searchKindGrade',
  homework: 'searchKindHomework',
  schoolEvent: 'searchKindSchoolEvent',
  activity: 'searchKindActivity',
  document: 'searchKindDocument',
  goal: 'searchKindGoal',
  loan: 'searchKindLoan',
};

/** Search across everything: expenses, health, trips, family, school, activities, documents, goals and loans. Parents only. */
export const SearchSheet: React.FC<{
  data: { expenses: Expense[]; health: MedicalRecord[]; trips: Trip[]; milestones: Milestone[] };
  caregivers: Caregiver[];
  t: TranslateFn;
  onOpen: (category: Category, id?: string, type?: string) => void;
  onClose: () => void;
}> = ({ data, caregivers, t, onOpen, onClose }) => {
  const today = todayISO();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  // Vaccines are found and shown by their names ("Measles-Rubella 2"), not the schedule codes their titles keep.
  const health = useMemo(() => data.health.map((h) => ({ ...h, title: readableTitle(h.title, t) })), [data.health, t]);
  const entries = useSearchIndex({ ...data, health, caregivers }, today, true);
  const groups = useMemo(() => groupHits(search(entries, deferred)), [entries, deferred]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);

  const go = (hit: SearchHit) => {
    // A result about one child opens with that child chosen.
    if (hit.target.childId) setActiveChild(hit.target.childId);
    onClose();
    onOpen(hit.target.category as Category, hit.target.id, hit.target.type);
  };

  return (
    <Modal isOpen onClose={onClose} title={t('searchTitle')} size="lg">
      <div className="relative mb-4">
        <SearchIcon size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchTitle')}
          className="min-h-[48px] w-full rounded-xl border border-edge bg-white py-2 pl-10 pr-3.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
        />
      </div>
      <div aria-live="polite">
        {!deferred.trim() ? (
          <p className="text-footnote text-slate-500 dark:text-slate-400">{t('searchHint')}</p>
        ) : groups.length === 0 ? (
          <EmptyState icon={<SearchIcon />} title={t('searchNone')} />
        ) : (
          <div className="space-y-4">
            {groups.map((g) => (
              <Section key={g.kind} title={t(KIND_KEY[g.kind])}>
                <List>
                  {g.hits.map((h) => (
                    <ListRow key={`${h.kind}-${h.id}`} title={h.title} subtitle={h.subtitle} onClick={() => go(h)} />
                  ))}
                  {g.more > 0 && <ListRow title={t('attMore').replace('{n}', String(g.more))} chevron={false} className="text-slate-500" />}
                </List>
              </Section>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
