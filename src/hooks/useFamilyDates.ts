import { todayISO } from '@shared/dates';
import { type Birthday, cleanRemindDays, DEFAULT_REMIND_DAYS, type FamilyDate, type Occurrence, upcomingOccurrences } from '@shared/familyDates';
import type { Caregiver } from '@shared/types';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type DatesDoc, deleteDate, fetchDates, saveDate, saveDateSettings } from '../services/familyDates';
import { useOptimisticDoc } from './useOptimisticDoc';

const DATES_KEY = ['family-dates'] as const;
const EMPTY: DatesDoc = { dates: [], birthdayRemindDays: DEFAULT_REMIND_DAYS.birthday };

/** The saved family dates. Refreshed while open, so a date the other parent adds shows up within a minute. */
export const useFamilyDates = (enabled = true) =>
  useQuery<DatesDoc>({
    queryKey: DATES_KEY,
    queryFn: fetchDates,
    enabled,
    staleTime: 60_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 120_000 : false),
  });

/**
 * Add, change and remove dates. Each change shows at once and is confirmed (or undone, with a message) when the server answers;
 * the answer is the whole list, which replaces the cached copy.
 */
export const useFamilyDateActions = () => {
  const { optimistic, accept, rollback } = useOptimisticDoc<DatesDoc>(DATES_KEY, EMPTY);
  return {
    save: useMutation({
      mutationFn: (d: FamilyDate) => saveDate(d),
      onMutate: (d) =>
        optimistic((doc) => ({ ...doc, dates: doc.dates.some((x) => x.id === d.id) ? doc.dates.map((x) => (x.id === d.id ? d : x)) : [...doc.dates, d] })),
      onSuccess: accept,
      onError: rollback,
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteDate(id),
      onMutate: (id) => optimistic((doc) => ({ ...doc, dates: doc.dates.filter((x) => x.id !== id) })),
      onSuccess: accept,
      onError: rollback,
    }),
    setBirthdayReminders: useMutation({
      mutationFn: (days: number[]) => saveDateSettings(days),
      onMutate: (days) => optimistic((doc) => ({ ...doc, birthdayRemindDays: cleanRemindDays(days) })),
      onSuccess: accept,
      onError: rollback,
    }),
  };
};

/** Everyone in the family profile who has a date of birth. */
export const birthdaysOf = (caregivers: readonly Caregiver[]): Birthday[] =>
  caregivers.filter((c) => c.dateOfBirth).map((c) => ({ memberId: c.id, name: c.name, dateOfBirth: c.dateOfBirth as string }));

/** What is coming up (birthdays from the profiles and the saved dates together), soonest first. */
export const useOccurrences = (caregivers: readonly Caregiver[], horizonDays = 366): Occurrence[] => {
  const { data } = useFamilyDates();
  const today = todayISO();
  return useMemo(
    () =>
      upcomingOccurrences({ today, birthdays: birthdaysOf(caregivers), dates: data?.dates ?? [], birthdayRemindDays: data?.birthdayRemindDays, horizonDays }),
    [today, caregivers, data, horizonDays],
  );
};
