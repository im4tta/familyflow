import type { Caregiver } from './types.js';

/**
 * The children of the family, and which child a record belongs to. Nothing here assumes one child: a record names its child
 * (`childId`); a record from before children were recorded (no `childId`) belongs to the only child when there is just one,
 * and to the first child otherwise, so older data stays visible until someone assigns it.
 */

export const childrenOf = (caregivers: readonly Caregiver[]): Caregiver[] => caregivers.filter((c) => c.role === 'Child');

/** The child to show: the one asked for if it is still a child of the family, otherwise the first. */
export const pickChild = (children: readonly Caregiver[], preferredId?: string | null): Caregiver | undefined =>
  children.find((c) => c.id === preferredId) ?? children[0];

/** Whether a record with an optional `childId` belongs to `childId`. */
export const belongsTo = (record: { childId?: string | null }, childId: string | undefined, children: readonly Caregiver[]): boolean => {
  if (!childId) return true;
  if (record.childId) return record.childId === childId;
  return children.length <= 1 || children[0]?.id === childId;
};

export const forChild = <T extends { childId?: string | null }>(records: readonly T[], childId: string | undefined, children: readonly Caregiver[]): T[] =>
  records.filter((r) => belongsTo(r, childId, children));

/** A child's name without the role written after it ("Vichea (Son)" is shown as "Vichea"). */
export const childName = (c: Pick<Caregiver, 'name'>): string => c.name.replace(/\s*\([^)]*\)\s*$/, '').trim() || c.name;
