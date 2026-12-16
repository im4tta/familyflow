/**
 * Which cards Home shows, in which order, and which wait under "More". Each person sets their own (kept on their phone, by account):
 * Dad may want money first and Mom the chores. Cards the app adds later show up in their default place.
 */

export const HOME_CARDS = [
  'medicine',
  'glucose',
  'attention',
  'chores',
  'health',
  'feed',
  'dates',
  'board',
  'school',
  'loans',
  'policy',
  'setup',
  'address',
] as const;
export type HomeCard = (typeof HOME_CARDS)[number];

export interface HomeLayout {
  order: HomeCard[];
  /** Under "More" (folded) instead of on the page. */
  more: HomeCard[];
}

export const DEFAULT_LAYOUT: HomeLayout = { order: [...HOME_CARDS], more: ['loans', 'policy', 'setup', 'address'] };

const key = (username: string) => `ff-home-layout:${username}`;

/** The layout saved for this account, with any card it does not know of (added since) in its default place. */
export const loadLayout = (username: string): HomeLayout => {
  try {
    const saved = JSON.parse(localStorage.getItem(key(username)) ?? 'null') as Partial<HomeLayout> | null;
    if (!saved?.order) return DEFAULT_LAYOUT;
    const known = saved.order.filter((c): c is HomeCard => (HOME_CARDS as readonly string[]).includes(c));
    // A card added since goes right after the card that precedes it by default, not at the very bottom where it would never be seen.
    const order = [...known];
    for (const [i, card] of HOME_CARDS.entries()) {
      if (order.includes(card)) continue;
      const before = HOME_CARDS.slice(0, i)
        .reverse()
        .find((c) => order.includes(c));
      order.splice(before ? order.indexOf(before) + 1 : 0, 0, card);
    }
    const more = (saved.more ?? []).filter((c): c is HomeCard => (HOME_CARDS as readonly string[]).includes(c));
    return { order, more };
  } catch {
    return DEFAULT_LAYOUT;
  }
};

export const saveLayout = (username: string, layout: HomeLayout) => {
  try {
    localStorage.setItem(key(username), JSON.stringify(layout));
  } catch {
    // Storage blocked: the layout lasts until the app is closed.
  }
};

/** Moves a card one place up or down. */
export const moveCard = (layout: HomeLayout, card: HomeCard, by: -1 | 1): HomeLayout => {
  const order = [...layout.order];
  const i = order.indexOf(card);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return layout;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
};

/** Puts a card on the page, or under "More". */
export const toggleMore = (layout: HomeLayout, card: HomeCard): HomeLayout => ({
  ...layout,
  more: layout.more.includes(card) ? layout.more.filter((c) => c !== card) : [...layout.more, card],
});
