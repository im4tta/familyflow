import type { TripPlan } from '@shared/tripPlan';
import { request } from './api';

/** The plan with the revision it was saved as (0 when nothing is saved yet). */
export interface TripPlanDoc {
  plan: TripPlan;
  rev: number;
}

export const fetchTripPlan = () => request<TripPlanDoc>('GET', '/trip-plan');
export const saveTripPlan = (plan: TripPlan, rev: number) => request<TripPlanDoc>('PUT', '/trip-plan', { plan, rev });
