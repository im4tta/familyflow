import { ChevronLeft } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

/**
 * Navigation bar for module screens on phones, the way native apps do it: "‹ Explore" on the left, and the screen's
 * title appearing in the middle only once the large title has scrolled away (so the title is never shown twice).
 */
export const PageBar: React.FC<{ title: string; onBack: () => void; backLabel: string; right?: React.ReactNode }> = ({ title, onBack, backLabel, right }) => {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 44);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return (
    <header
      className={`md:hidden sticky top-0 z-[50] -mx-4 -mt-[calc(env(safe-area-inset-top,0px)+12px)] mb-1 px-1 pt-[env(safe-area-inset-top,0px)] transition-[background-color,border-color] duration-200 border-b ${
        scrolled
          ? 'bg-white/80 dark:bg-[#12151d]/80 backdrop-blur-xl backdrop-saturate-150 border-slate-200/70 dark:border-white/10'
          : 'bg-transparent border-transparent'
      }`}
    >
      <div className="relative h-11 flex items-center">
        <button type="button" onClick={onBack} className="relative z-10 flex items-center h-11 pr-2 text-primary text-body active:opacity-60 max-w-[40%]">
          <ChevronLeft size={28} strokeWidth={2.2} className="shrink-0" />
          <span className="-ml-0.5 truncate">{backLabel}</span>
        </button>
        <div
          aria-hidden="true"
          className={`absolute inset-x-[30%] text-center text-headline text-slate-900 dark:text-white truncate transition-opacity duration-200 ${scrolled ? 'opacity-100' : 'opacity-0'}`}
        >
          {title}
        </div>
        <div className="relative z-10 ml-auto pr-1 flex items-center">{right}</div>
      </div>
    </header>
  );
};
