import { isParent, type Role } from '../../shared/permissions.js';
import { HttpError, type Req } from './http.js';
import { readUser } from './session.js';

/**
 * The one place that says what a child or a guest may ask the server for. Everything not listed is refused with 403, so a new
 * route is closed to them by default, and a parent is never affected. Requests that do not need a sign-in (the share page, the
 * Telegram webhook, the cron jobs, signing in) are listed so that having a session never makes them fail.
 */

const SIGNED_OUT_OK = [
  /^GET \/health$/,
  /^POST \/csp-report$/,
  /^GET \/share\/[^/]+$/,
  /^POST \/telegram\/webhook$/,
  /^GET \/cron\/(reminders|tick)$/,
  /^POST \/auth\/(login|logout|telegram)$/,
  /^POST \/auth\/passkey\/login\/(options|verify)$/,
  /^GET \/auth\/neon\/config$/,
  /^POST \/auth\/neon$/,
];

const GUEST = [...SIGNED_OUT_OK, /^GET \/bootstrap$/, /^GET \/household$/];

const CHILD = [
  ...GUEST,
  /^GET \/pocket$/,
  /^POST \/pocket\/requests$/,
  /^GET \/chores$/,
  /^POST \/chores\/runs\/[^/]+$/,
  /^POST \/chores\/[^/]+\/do$/,
  /^POST \/household\/locations\/[^/]+\/shares$/,
  /^DELETE \/household\/shares\/[^/]+$/,
];

/** Whether a role may make a request, written as "GET /household". Parents may make any. */
export const routeAllowed = (role: Role, route: string): boolean => isParent(role) || (role === 'Child' ? CHILD : GUEST).some((pattern) => pattern.test(route));

/** Refuses the request when the signed-in person is a child or a guest and the request is not one of theirs. */
export const enforceAccess = async (req: Req, route: string): Promise<void> => {
  const user = await readUser(req);
  if (user && !routeAllowed(user.role, route)) throw new HttpError(403, 'This account cannot do that', 'forbidden');
};
