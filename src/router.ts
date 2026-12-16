import { Category } from '@shared/types';
import { useCallback, useSyncExternalStore } from 'react';

/** Real URLs for every screen, so the back button, refresh, shared links and notification taps all land in the right place. */
export const PATHS: Record<Category, string> = {
  [Category.Dashboard]: '/',
  [Category.Explore]: '/explore',
  [Category.Alerts]: '/alerts',
  [Category.Calendar]: '/calendar',
  [Category.Development]: '/development',
  [Category.Health]: '/health',
  [Category.Finance]: '/finance',
  [Category.Planning]: '/planning',
  [Category.Caregivers]: '/caregivers',
  [Category.Analytics]: '/analytics',
  [Category.Settings]: '/settings',
  [Category.Board]: '/board',
  [Category.Dates]: '/dates',
  [Category.Household]: '/household',
  [Category.MedicalCard]: '/medical',
  [Category.SharedCosts]: '/shared',
  [Category.Pocket]: '/pocket',
  [Category.Shopping]: '/shopping',
  [Category.Chores]: '/chores',
  [Category.TripPlan]: '/trip',
  [Category.Children]: '/children',
  [Category.Education]: '/education',
  [Category.Loans]: '/loans',
  [Category.Documents]: '/documents',
  [Category.Goals]: '/goals',
};

const NAV_EVENT = 'familyflow:navigate';

const subscribe = (cb: () => void) => {
  window.addEventListener('popstate', cb);
  window.addEventListener(NAV_EVENT, cb);
  return () => {
    window.removeEventListener('popstate', cb);
    window.removeEventListener(NAV_EVENT, cb);
  };
};

const snapshot = () => window.location.pathname + window.location.search;

interface Route {
  category: Category;
  params: URLSearchParams;
}

const parse = (href: string): Route => {
  const url = new URL(href, window.location.origin);
  let path = url.pathname.replace(/\/+$/, '') || '/';
  // The medicine plan is a tab of Health now; old links, bookmarks and notifications to /medicine land on it.
  if (path === '/medicine') {
    path = '/health';
    if (!url.searchParams.has('open')) url.searchParams.set('open', 'medicine');
  }
  const category = (Object.entries(PATHS).find(([, p]) => p === path)?.[0] as Category | undefined) ?? Category.Dashboard;
  return { category, params: url.searchParams };
};

export const navigate = (to: string, opts: { replace?: boolean } = {}) => {
  if (to === snapshot()) return;
  window.history[opts.replace ? 'replaceState' : 'pushState'](null, '', to);
  window.dispatchEvent(new Event(NAV_EVENT));
};

const urlFor = (category: Category | string, id?: string, type?: string, extra?: Record<string, string>): string => {
  const base = PATHS[category as Category] ?? '/';
  const q = new URLSearchParams(extra);
  if (id) q.set('open', id);
  if (type) q.set('type', type);
  return q.size ? `${base}?${q}` : base;
};

export const useRoute = () => {
  const href = useSyncExternalStore(subscribe, snapshot, () => '/');
  const route = parse(href);
  const go = useCallback(
    (category: Category | string, id?: string, type?: string, extra?: Record<string, string>) => navigate(urlFor(category, id, type, extra)),
    [],
  );
  /** Clears ?open= after a screen has acted on it, without adding a history entry. */
  const consume = useCallback(() => navigate(PATHS[parse(snapshot()).category], { replace: true }), []);
  const back = useCallback(() => (window.history.length > 1 ? window.history.back() : navigate('/', { replace: true })), []);
  const open = route.params.get('open');
  const type = route.params.get('type');
  // ?open=<id> targets one record; ?type=Loan alone targets a section of the screen.
  const deepLink = open || type ? { id: open ?? '', type: type ?? '', member: route.params.get('member') ?? undefined } : null;
  return { route, href, deepLink, go, consume, back };
};
