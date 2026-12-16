import type { HouseholdContact, HouseholdLocation } from '@shared/household';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createShare, deleteContact, deleteLocation, fetchHousehold, type HouseholdDoc, saveContact, saveLocation, stopShare } from '../services/household';
import { useOptimisticDoc } from './useOptimisticDoc';

const KEY = ['household'] as const;
const EMPTY: HouseholdDoc = { locations: [], contacts: [], shares: [] };

/** The household's places, contacts and share links. Refreshed while open, so what the other parent changes shows up within a minute. */
export const useHousehold = (enabled = true) =>
  useQuery<HouseholdDoc>({
    queryKey: KEY,
    queryFn: fetchHousehold,
    enabled,
    staleTime: 60_000,
    refetchInterval: () => (document.visibilityState === 'visible' ? 120_000 : false),
  });

const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

/** Add, change and remove places and contacts, and make or stop share links. */
export const useHouseholdActions = () => {
  const { optimistic, accept, rollback } = useOptimisticDoc<HouseholdDoc>(KEY, EMPTY);
  return {
    saveLocation: useMutation({
      mutationFn: (l: HouseholdLocation) => saveLocation(l),
      // Choosing a new primary place shows at once; the server's answer settles which one really is.
      onMutate: (l) =>
        optimistic((doc) => ({
          ...doc,
          locations: upsert(l.primary ? doc.locations.map((x) => ({ ...x, primary: false })) : doc.locations, l).sort(
            (a, b) => Number(b.primary) - Number(a.primary),
          ),
        })),
      onSuccess: accept,
      onError: rollback,
    }),
    removeLocation: useMutation({
      mutationFn: (id: string) => deleteLocation(id),
      onMutate: (id) =>
        optimistic((doc) => ({ ...doc, locations: doc.locations.filter((x) => x.id !== id), shares: doc.shares.filter((s) => s.locationId !== id) })),
      onSuccess: accept,
      onError: rollback,
    }),
    saveContact: useMutation({
      mutationFn: (c: HouseholdContact) => saveContact(c),
      onMutate: (c) => optimistic((doc) => ({ ...doc, contacts: upsert(doc.contacts, c) })),
      onSuccess: accept,
      onError: rollback,
    }),
    removeContact: useMutation({
      mutationFn: (id: string) => deleteContact(id),
      onMutate: (id) => optimistic((doc) => ({ ...doc, contacts: doc.contacts.filter((x) => x.id !== id) })),
      onSuccess: accept,
      onError: rollback,
    }),
    /** A new link is only known once the server has made it, so there is nothing to show early. */
    createShare: useMutation({
      mutationFn: (v: { locationId: string; ttlHours: 24 | 168 | null; includePhone: boolean }) => createShare(v.locationId, v),
      onSuccess: ({ share: _share, ...doc }) => accept(doc),
      onError: rollback,
    }),
    stopShare: useMutation({
      mutationFn: (token: string) => stopShare(token),
      onMutate: (token) => optimistic((doc) => ({ ...doc, shares: doc.shares.filter((s) => s.token !== token) })),
      onSuccess: accept,
      onError: rollback,
    }),
  };
};
