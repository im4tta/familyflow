import { describe, expect, it } from 'vitest';
import { belongsTo, childrenOf, forChild, pickChild } from '../shared/children';
import type { Caregiver } from '../shared/types';

const person = (id: string, role: Caregiver['role']): Caregiver => ({ id, name: id, role, phone: '', email: '', accessLevel: 'Full', lastActive: '' });
const mom = person('mom', 'Parent');
const son = person('son', 'Child');
const daughter = person('daughter', 'Child');

describe('children', () => {
  it('lists only the children', () => {
    expect(childrenOf([mom, son, daughter]).map((c) => c.id)).toEqual(['son', 'daughter']);
    expect(childrenOf([mom])).toEqual([]);
  });

  it('shows the chosen child, or the first when the choice is gone', () => {
    const kids = [son, daughter];
    expect(pickChild(kids, 'daughter')?.id).toBe('daughter');
    expect(pickChild(kids, 'removed')?.id).toBe('son');
    expect(pickChild(kids, null)?.id).toBe('son');
    expect(pickChild([], 'son')).toBeUndefined();
  });

  it('keeps each child’s records apart', () => {
    const kids = [son, daughter];
    expect(belongsTo({ childId: 'son' }, 'son', kids)).toBe(true);
    expect(belongsTo({ childId: 'son' }, 'daughter', kids)).toBe(false);
  });

  it('gives a record from before children were recorded to the only child, or to the first child when there are several', () => {
    expect(belongsTo({}, 'son', [son])).toBe(true);
    expect(belongsTo({ childId: null }, 'son', [son, daughter])).toBe(true);
    expect(belongsTo({}, 'daughter', [son, daughter])).toBe(false);
  });

  it('filters a list', () => {
    const rows = [{ id: 1, childId: 'son' }, { id: 2, childId: 'daughter' }, { id: 3 }];
    expect(forChild(rows, 'daughter', [son, daughter]).map((r) => r.id)).toEqual([2]);
    expect(forChild(rows, 'son', [son, daughter]).map((r) => r.id)).toEqual([1, 3]);
    expect(forChild(rows, undefined, [son, daughter])).toHaveLength(3);
  });
});
