import { childrenOf, pickChild } from '@shared/children';
import type { Caregiver } from '@shared/types';
import { useCallback, useSyncExternalStore } from 'react';

/**
 * Which child the screens are showing. Remembered on this device (a parent keeps looking at the same child between visits) and shared
 * by every screen, so choosing a child in one place changes it everywhere. A child that has since been removed is ignored.
 */
const KEY = 'ff_active_child';
const EVENT = 'familyflow:active-child';

const read = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

let memory: string | null = read();

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

export const setActiveChild = (id: string) => {
  memory = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* the choice lasts until the page closes */
  }
  window.dispatchEvent(new Event(EVENT));
};

/** The children of the family, the one being looked at (the first when none was chosen), and a way to choose another. */
export const useActiveChild = (caregivers: readonly Caregiver[]) => {
  const preferred = useSyncExternalStore(
    subscribe,
    () => memory,
    () => null,
  );
  const children = childrenOf(caregivers);
  const child = pickChild(children, preferred);
  const select = useCallback((id: string) => setActiveChild(id), []);
  return { children, child, select };
};
