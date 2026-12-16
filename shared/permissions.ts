/**
 * Who can do what. Four roles:
 *  - Admin and User are the parents: the whole family app. Only an Admin manages the people and the settings that affect everyone.
 *  - Child: the tasks, the home address (and sharing it), the emergency numbers. Nothing about money, health or the other children.
 *  - Guest (extended family, a visitor): the home address, the Wi-Fi and the emergency numbers, to look at. Nothing else.
 *
 * Children and guests have no password: they sign in only through Telegram (see api/_lib/tma.ts), as the account an Admin invited.
 * The server decides (api/_lib/access.ts lists the few requests a child or a guest may make; everything else is refused); the app
 * only uses these helpers to show them a screen with nothing in it that would be refused.
 */

export type Role = 'Admin' | 'User' | 'Child' | 'Guest';

export const ROLES: readonly Role[] = ['Admin', 'User', 'Child', 'Guest'];

export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);

/** The parents have the whole family app. */
export const isParent = (role: Role): boolean => role === 'Admin' || role === 'User';

/** The few areas of the app a child or a guest can open (a parent can open them all). */
type Area = 'household' | 'chores';

export const canOpen = (role: Role, area: Area): boolean =>
  isParent(role) ? true : role === 'Child' ? area === 'household' || area === 'chores' : area === 'household';

/** Change the address, the Wi-Fi and the contacts. */
export const canEditHousehold = (role: Role): boolean => isParent(role);

/** Make a link that shows the address to someone else. */
export const canShareHousehold = (role: Role): boolean => isParent(role) || role === 'Child';

/** Add and remove people, change their roles, invite them. */
export const canManageMembers = (role: Role): boolean => role === 'Admin';

/** What a child may do with a task: tick it off, or ask to be reminded later. Handing it to someone else or skipping it is for parents. */
export const CHILD_TASK_ACTIONS: readonly string[] = ['done', 'snooze'];

/** The roles an Admin can give to someone they add. They have no password and sign in through Telegram (an Admin comes from FAMILY_USERS). */
export const INVITABLE_ROLES = ['User', 'Child', 'Guest'] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];
