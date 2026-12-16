import { describe, expect, it } from 'vitest';
import { routeAllowed } from '../api/_lib/access';
import { canEditHousehold, canManageMembers, canOpen, canShareHousehold, isParent, isRole, ROLES } from '../shared/permissions';

describe('roles', () => {
  it('knows the four roles and nothing else', () => {
    expect(ROLES).toEqual(['Admin', 'User', 'Child', 'Guest']);
    expect(['Admin', 'User', 'Child', 'Guest'].every(isRole)).toBe(true);
    expect([undefined, null, 'admin', 'Owner', '', 7].some(isRole)).toBe(false);
  });

  it('gives the parents everything, a child the tasks and the address, a guest only the address', () => {
    expect([isParent('Admin'), isParent('User'), isParent('Child'), isParent('Guest')]).toEqual([true, true, false, false]);
    expect(canOpen('Admin', 'chores') && canOpen('User', 'household')).toBe(true);
    expect([canOpen('Child', 'chores'), canOpen('Child', 'household')]).toEqual([true, true]);
    expect([canOpen('Guest', 'chores'), canOpen('Guest', 'household')]).toEqual([false, true]);
  });

  it('lets only a parent change the household, a child also share it, and only an admin manage people', () => {
    expect(ROLES.map(canEditHousehold)).toEqual([true, true, false, false]);
    expect(ROLES.map(canShareHousehold)).toEqual([true, true, true, false]);
    expect(ROLES.map(canManageMembers)).toEqual([true, false, false, false]);
  });
});

describe('what a child or a guest may ask the server for', () => {
  const guest = ['GET /bootstrap', 'GET /household', 'POST /auth/logout', 'GET /share/abc123', 'GET /health', 'POST /csp-report'];
  const child = [
    ...guest,
    'GET /chores',
    'POST /chores/runs/abc',
    'POST /chores/water/do',
    'POST /household/locations/home/shares',
    'DELETE /household/shares/abc',
  ];
  // A sample of what is for parents only: the family's money, health, children, settings, people, the bot and the admin tools.
  const parentsOnly = [
    'GET /board',
    'GET /board/summary',
    'PUT /data/expenses/x',
    'DELETE /data/health/x',
    'POST /import/statement',
    'POST /expenses/merge',
    'GET /policies',
    'GET /savings',
    'GET /memories',
    'GET /attachment/abc',
    'GET /photo/avatar/x',
    'GET /dates',
    'GET /trip-plan',
    'PUT /trip-plan',
    'PUT /settings',
    'PUT /profile/avatar',
    'GET /notifications',
    'POST /notifications/read',
    'POST /push/subscribe',
    'POST /scan/water',
    'PUT /household/locations/home',
    'DELETE /household/locations/home',
    'PUT /household/contacts/doc',
    'PUT /chores/water',
    'DELETE /chores/water',
    'GET /members',
    'POST /members',
    'POST /members/child-abc/invite',
    'DELETE /members/child-abc',
    'POST /telegram/link',
    'POST /telegram/setup',
    'GET /telegram/status',
    'POST /telegram/test-ai',
    'POST /admin/reset',
    'POST /admin/copy-old',
    'POST /auth/password',
    'POST /auth/logout-all',
    'POST /auth/passkey/register/options',
    'GET /passkeys',
  ];

  it('lets a guest see only the address, the Wi-Fi and the emergency numbers', () => {
    for (const r of guest) expect(routeAllowed('Guest', r), `Guest ${r}`).toBe(true);
    for (const r of [...child.filter((x) => !guest.includes(x)), ...parentsOnly]) expect(routeAllowed('Guest', r), `Guest ${r}`).toBe(false);
  });

  it('lets a child also do the tasks and share the address, and nothing else', () => {
    for (const r of child) expect(routeAllowed('Child', r), `Child ${r}`).toBe(true);
    for (const r of parentsOnly) expect(routeAllowed('Child', r), `Child ${r}`).toBe(false);
  });

  it('never gets in the way of a parent', () => {
    for (const r of [...child, ...parentsOnly]) {
      expect(routeAllowed('Admin', r)).toBe(true);
      expect(routeAllowed('User', r)).toBe(true);
    }
  });

  it('refuses what it has never heard of for a child or a guest, so a new route starts closed', () => {
    expect(routeAllowed('Child', 'GET /something-new')).toBe(false);
    expect(routeAllowed('Guest', 'DELETE /bootstrap')).toBe(false);
    // The pattern is anchored: a longer path that merely starts with an allowed one is not allowed.
    expect(routeAllowed('Guest', 'GET /household/anything/else')).toBe(false);
    expect(routeAllowed('Child', 'GET /chores/../board')).toBe(false);
  });
});
