import type { ResourceName } from '../../shared/schemas.js';
import type { Db } from './db.js';
import { notify } from './push.js';

const FAMILY_ADDED: Partial<
  Record<
    ResourceName,
    { what: 'health' | 'trip' | 'milestone' | 'growth' | 'member'; module: 'Health' | 'Planning' | 'Development' | 'Caregivers'; url: (id: string) => string }
  >
> = {
  health: { what: 'health', module: 'Health', url: (id) => `/health?open=${id}` },
  trips: { what: 'trip', module: 'Planning', url: () => '/planning' },
  milestones: { what: 'milestone', module: 'Development', url: (id) => `/development?type=Milestone&open=${id}` },
  growth: { what: 'growth', module: 'Development', url: (id) => `/development?type=Growth&open=${id}` },
  caregivers: { what: 'member', module: 'Caregivers', url: () => '/caregivers' },
};

/** Tells the rest of the family about a new record (not edits, and not an unfinished milestone). */
export const announceAdded = async (
  db: Db,
  actor: { username: string; name: string },
  resource: ResourceName,
  value: { title?: string; name?: string; completed?: boolean },
  id: string,
) => {
  const rule = FAMILY_ADDED[resource];
  if (!rule || (resource === 'milestones' && !value.completed)) return;
  await notify(db, {
    kind: 'familyAdded',
    params: { actor: actor.name, what: rule.what, title: value.title ?? value.name ?? '', module: rule.module },
    url: rule.url(id),
    actor: actor.username,
    dedupeKey: `added:${resource}:${id}`,
  });
};

/** One alert when a bank statement adds expenses. */
export const announceStatement = (
  db: Db,
  actor: { username: string; name: string },
  statement: { id: string; bank: string; periodStart: string; periodEnd: string },
  added: number,
) =>
  notify(db, {
    kind: 'familyAdded',
    params: { actor: actor.name, what: 'statement', title: `${statement.bank} ${statement.periodStart} – ${statement.periodEnd}`, module: 'Finance' },
    url: '/finance',
    actor: actor.username,
    dedupeKey: `statement:${statement.id}:${added}:${Date.now()}`,
  });
