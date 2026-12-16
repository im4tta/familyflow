/**
 * Search across everything in the app. The index is built from what the screens already hold (nothing is sent anywhere), and the
 * matching is plain: every word typed must appear, better matches (the title starts with it, a word starts with it) come first.
 */

export type SearchKind =
  | 'expense'
  | 'health'
  | 'trip'
  | 'milestone'
  | 'member'
  | 'subject'
  | 'grade'
  | 'homework'
  | 'schoolEvent'
  | 'activity'
  | 'document'
  | 'goal'
  | 'loan';

/** Where a result opens: the screen, an optional record, an optional section (type) and the child it belongs to. */
export interface SearchTarget {
  category: string;
  id?: string;
  type?: string;
  childId?: string;
}

export interface SearchEntry {
  kind: SearchKind;
  id: string;
  title: string;
  /** A second line (the category, the date, the child). */
  subtitle?: string | null;
  /** More words that can match but are not shown (a doctor's name, a lender). */
  extra?: string | null;
  /** The date it concerns, so that among equal matches the newer comes first. */
  date?: string;
  target: SearchTarget;
}

export interface SearchHit extends SearchEntry {
  score: number;
}

/** Lower case, accents on Latin letters removed ("Café" matches "cafe"), everything else (Khmer included) left as written. */
export const fold = (s: string): string => s.normalize('NFC').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

const words = (q: string): string[] =>
  fold(q)
    .split(/[\s,.;:/\\|()[\]{}"'`~!?@#$%^&*+=<>_-]+/u)
    .filter(Boolean);

const score = (entry: SearchEntry, tokens: string[]): number => {
  const title = fold(entry.title);
  const rest = fold(`${entry.subtitle ?? ''} ${entry.extra ?? ''}`);
  let total = 0;
  for (const token of tokens) {
    if (title.startsWith(token)) total += 100;
    else if (title.split(/[\s,.;:/\\|()[\]{}"'`~!?@#$%^&*+=<>_-]+/u).some((w) => w.startsWith(token))) total += 60;
    else if (title.includes(token)) total += 40;
    else if (rest.includes(token)) total += 10;
    else return 0;
  }
  return total;
};

/** The entries that match every word of the query, best first (newer first among equals); an empty query finds nothing. */
export const search = (entries: readonly SearchEntry[], query: string, limit = 60): SearchHit[] => {
  const tokens = words(query);
  if (!tokens.length) return [];
  return entries
    .map((e) => ({ ...e, score: score(e, tokens) }))
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title))
    .slice(0, limit);
};

/** The hits grouped by kind, in the order the kinds first appear (so the best match's group is first), each group at most `perKind` long. */
export const groupHits = (hits: readonly SearchHit[], perKind = 5): { kind: SearchKind; hits: SearchHit[]; more: number }[] => {
  const groups = new Map<SearchKind, SearchHit[]>();
  for (const h of hits) groups.set(h.kind, [...(groups.get(h.kind) ?? []), h]);
  return [...groups.entries()].map(([kind, list]) => ({ kind, hits: list.slice(0, perKind), more: Math.max(0, list.length - perKind) }));
};
