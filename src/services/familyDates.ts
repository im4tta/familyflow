import type { FamilyDate } from '@shared/familyDates';
import { request } from './api';

/** The saved dates and the family's birthday reminder days, as the API returns them. */
export interface DatesDoc {
  dates: FamilyDate[];
  birthdayRemindDays: number[];
}

const path = (id: string) => `/dates/${encodeURIComponent(id)}`;

export const fetchDates = () => request<DatesDoc>('GET', '/dates');
export const saveDate = (date: FamilyDate) => request<DatesDoc>('PUT', path(date.id), date);
export const deleteDate = (id: string) => request<DatesDoc>('DELETE', path(id));
export const saveDateSettings = (birthdayRemindDays: number[]) => request<DatesDoc>('PUT', '/dates-settings', { birthdayRemindDays });
