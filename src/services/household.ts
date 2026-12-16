import type { HouseholdContact, HouseholdLocation, HouseholdShare, SharedLocation } from '@shared/household';
import { request } from './api';

/** The household's places, contacts and live share links, as the API returns them (every change answers with the whole document). */
export interface HouseholdDoc {
  locations: HouseholdLocation[];
  contacts: HouseholdContact[];
  shares: HouseholdShare[];
}

const place = (id: string) => `/household/locations/${encodeURIComponent(id)}`;
const contact = (id: string) => `/household/contacts/${encodeURIComponent(id)}`;

export const fetchHousehold = () => request<HouseholdDoc>('GET', '/household');
export const saveLocation = (l: HouseholdLocation) => request<HouseholdDoc>('PUT', place(l.id), l);
export const deleteLocation = (id: string) => request<HouseholdDoc>('DELETE', place(id));
export const saveContact = (c: HouseholdContact) => request<HouseholdDoc>('PUT', contact(c.id), c);
export const deleteContact = (id: string) => request<HouseholdDoc>('DELETE', contact(id));
export const createShare = (locationId: string, input: { ttlHours: 24 | 168 | null; includePhone: boolean }) =>
  request<HouseholdDoc & { share: HouseholdShare }>('POST', `${place(locationId)}/shares`, input);
export const stopShare = (token: string) => request<HouseholdDoc>('DELETE', `/household/shares/${encodeURIComponent(token)}`);

/** What a share link shows (no sign-in needed). */
export const fetchSharedPlace = (token: string) =>
  request<{ location: SharedLocation; expiresAt: string | null }>('GET', `/share/${encodeURIComponent(token)}`);
