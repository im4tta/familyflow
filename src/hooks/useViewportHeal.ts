import { useEffect } from 'react';

/**
 * On an iPhone, closing the keyboard (or a sheet that had it open) can leave the page's viewport shifted: the tab bar and anything else
 * fixed to the screen's edge then floats in the middle of the screen, over the content, until the next scroll. Putting the scroll
 * position back to where it already is makes the browser lay the page out again. It waits for the keyboard to finish closing, and does
 * nothing while a field still has focus or a sheet is open.
 */
export const healViewport = () => {
  for (const ms of [0, 150, 450])
    window.setTimeout(() => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      if (typing || document.body.classList.contains('modal-open')) return;
      window.scrollTo(window.scrollX, window.scrollY);
    }, ms);
};

/** Heals the viewport whenever a field loses focus or the visual viewport grows back to the full screen. */
export const useViewportHeal = () => {
  useEffect(() => {
    const vv = window.visualViewport;
    const onResize = () => {
      if (vv && vv.height >= window.innerHeight - 1) healViewport();
    };
    document.addEventListener('focusout', healViewport);
    vv?.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('focusout', healViewport);
      vv?.removeEventListener('resize', onResize);
    };
  }, []);
};
