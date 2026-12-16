// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../liquid', () => ({ useLiquid: () => ({ on: false, intensity: 0 }) }));

import { BottomNav, type NavTab } from '../components/shell/BottomNav';

const labels: Record<NavTab, string> = { home: 'Home', explore: 'Explore', add: 'Add', calendar: 'Calendar', profile: 'Profile' };
const roots: Root[] = [];
const mount = (node: React.ReactNode) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(node));
  return host;
};
afterEach(() => {
  for (const r of roots.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

describe('the tab bar', () => {
  for (const variant of ['docked', 'floating'] as const) {
    it(`${variant}: Home, Explore, Add, Calendar, Profile, and Add opens the sheet instead of a screen`, () => {
      const onSelect = vi.fn();
      const host = mount(<BottomNav active="home" userName="Demo" hidden={false} labels={labels} onSelect={onSelect} variant={variant} />);
      const buttons = [...host.querySelectorAll('nav button')];
      const names = buttons.map((b) => b.getAttribute('aria-label') || b.textContent?.trim() || '');
      expect(names.slice(0, 4)).toEqual(['Home', 'Explore', 'Add', 'Calendar']);
      expect(buttons).toHaveLength(5);
      const add = buttons[2] as HTMLButtonElement;
      expect(add.getAttribute('aria-haspopup')).toBe('dialog');
      act(() => add.click());
      expect(onSelect).toHaveBeenCalledWith('add');
    });

    it(`${variant}: has no Add for someone who cannot add things`, () => {
      const host = mount(<BottomNav active="home" userName="Demo" hidden={false} labels={labels} onSelect={() => {}} variant={variant} canAdd={false} />);
      expect(host.querySelectorAll('nav button')).toHaveLength(4);
      expect(host.querySelector('[aria-haspopup="dialog"]')).toBeNull();
    });
  }
});
