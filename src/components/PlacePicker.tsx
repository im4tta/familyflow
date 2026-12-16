import type { TranslateFn } from '@shared/types';
import { History, Loader2, LocateFixed, MapPin, Navigation, Search, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { mapEmbed, type Place, placeAt, searchPlaces } from '../services/places';

/** What a record keeps about its place: the short name always, the address and point when picked on the map. */
interface PlaceValue {
  location: string;
  address?: string;
  lat?: number;
  lng?: number;
}

interface Props {
  label: string;
  value: PlaceValue;
  onChange: (value: PlaceValue) => void;
  /** Places used before, offered before anything is typed. */
  recent: PlaceValue[];
  t: TranslateFn;
}

const pinned = (v: PlaceValue) => v.lat !== undefined && v.lng !== undefined;

/**
 * Search for a place and pick it, the way maps apps do: results appear while typing, recent places and the current
 * location are one tap away, and the picked place shows on a small map. Typing a name without picking anything still
 * works (offline, or a place no map knows).
 */
export const PlacePicker: React.FC<Props> = ({ label, value, onChange, recent, t }) => {
  const [query, setQuery] = useState(value.location);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  // The query the current results belong to, so "nothing found" only shows once a search has really come back empty.
  const [searched, setSearched] = useState('');
  const [state, setState] = useState<'idle' | 'searching' | 'failed' | 'locating'>('idle');
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setQuery(value.location), [value.location]);

  // Search as you type, a moment after the last key, cancelling the previous request.
  // biome-ignore lint/correctness/useExhaustiveDependencies: state is only read to reset the spinner
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setResults([]);
      if (state === 'searching') setState('idle');
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setState('searching');
      try {
        setResults(await searchPlaces(q, ctrl.signal));
        setSearched(q);
        setState('idle');
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setState('failed');
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, open]);

  // Close the list when tapping elsewhere.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const pick = (p: PlaceValue) => {
    onChange({ location: p.location, address: p.address, lat: p.lat, lng: p.lng });
    setQuery(p.location);
    setOpen(false);
    setResults([]);
  };

  const locate = () => {
    if (!navigator.geolocation) return setState('failed');
    setState('locating');
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const here = await placeAt(coords.latitude, coords.longitude);
          pick({
            location: here?.name ?? t('currentLocation'),
            address: here?.address,
            lat: coords.latitude,
            lng: coords.longitude,
          });
          setState('idle');
        } catch {
          // The point is still useful without a name.
          pick({ location: t('currentLocation'), lat: coords.latitude, lng: coords.longitude });
          setState('idle');
        }
      },
      () => setState('failed'),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const typed = query.trim();
  const recentShown = recent.filter((r) => r.location?.toLowerCase().includes(typed.toLowerCase())).slice(0, 5);
  const row =
    'w-full flex items-center gap-3 px-3.5 min-h-[52px] text-left hover:bg-slate-50 dark:hover:bg-white/5 active:bg-slate-100 dark:active:bg-white/10';

  return (
    <div className="mb-4" ref={box}>
      <label htmlFor={`${listId}-input`} className="block text-footnote font-medium text-slate-600 dark:text-slate-300">
        {label}
      </label>

      {pinned(value) ? (
        <div className="mt-1.5 rounded-2xl overflow-hidden bg-slate-100 dark:bg-white/[0.06]">
          <iframe
            title={value.location}
            src={mapEmbed(value)}
            className="w-full h-40 border-0 pointer-events-none"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
          <div className="flex items-center gap-3 p-3">
            <span className="pop-sm inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-raised text-ink dark:text-white">
              <MapPin size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-slate-900 dark:text-white truncate">{value.location}</p>
              {value.address && <p className="text-footnote text-slate-500 dark:text-slate-400 truncate">{value.address}</p>}
            </div>
            <button
              type="button"
              onClick={() => {
                onChange({ location: value.location });
                setOpen(true);
              }}
              className="shrink-0 h-9 px-3 rounded-full text-footnote font-semibold text-primary active:bg-primary/10"
            >
              {t('changePlace')}
            </button>
            <button
              type="button"
              aria-label={t('removePlace')}
              onClick={() => {
                onChange({ location: '' });
                setQuery('');
              }}
              className="shrink-0 size-9 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 active:bg-slate-200 dark:active:bg-white/10"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative mt-1.5">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 pointer-events-none" />
          <input
            id={`${listId}-input`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              // Typing a name is already a valid place; picking a result adds the address and the point.
              onChange({ location: e.target.value });
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder={t('searchPlace')}
            autoComplete="off"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            className="w-full min-h-[44px] py-2 pl-10 pr-10 rounded-xl bg-white dark:bg-white/[0.07] border border-edge dark:border-edge-dark text-base text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none dark:focus:bg-white/10 focus:border-primary focus:ring-4 focus:ring-primary/15"
          />
          {(state === 'searching' || state === 'locating') && (
            <Loader2 size={18} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-primary" aria-label={t('loading')} />
          )}

          {open && (
            <div
              id={listId}
              role="listbox"
              className="absolute z-30 mt-1.5 w-full max-h-80 overflow-y-auto rounded-2xl bg-raised ring-1 ring-ink/10 dark:ring-white/10 shadow-xl divide-y divide-slate-100 dark:divide-white/[0.06]"
            >
              {!typed && (
                <button type="button" onClick={locate} className={row}>
                  <LocateFixed size={20} className="shrink-0 text-primary" />
                  <span className="text-body font-medium text-primary">{state === 'locating' ? t('locating') : t('useCurrentLocation')}</span>
                </button>
              )}
              {recentShown.map((r) => (
                <button type="button" key={`recent-${r.location}`} role="option" aria-selected={false} onClick={() => pick(r)} className={row}>
                  <History size={18} className="shrink-0 text-slate-500 dark:text-slate-400" />
                  <span className="min-w-0">
                    <span className="block text-body text-slate-900 dark:text-white truncate">{r.location}</span>
                    {r.address && <span className="block text-footnote text-slate-500 dark:text-slate-400 truncate">{r.address}</span>}
                  </span>
                </button>
              ))}
              {results.map((p) => (
                <button
                  type="button"
                  key={`${p.name}-${p.lat}-${p.lng}`}
                  role="option"
                  aria-selected={false}
                  onClick={() => pick({ location: p.name, address: p.address, lat: p.lat, lng: p.lng })}
                  className={row}
                >
                  <MapPin size={18} className="shrink-0 text-primary" />
                  <span className="min-w-0">
                    <span className="block text-body font-medium text-slate-900 dark:text-white truncate">{p.name}</span>
                    <span className="block text-footnote text-slate-500 dark:text-slate-400 truncate">{[p.kind, p.address].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              ))}
              {searched === typed && state === 'idle' && results.length === 0 && (
                <p className="px-3.5 py-3 text-footnote text-slate-500 dark:text-slate-400">{t('noPlacesFound')}</p>
              )}
              {state === 'failed' && <p className="px-3.5 py-3 text-footnote text-amber-700 dark:text-amber-300">{t('placeSearchFailed')}</p>}
              {typed && (
                <button type="button" onClick={() => pick({ location: typed })} className={row}>
                  <Navigation size={18} className="shrink-0 text-slate-500 dark:text-slate-400" />
                  <span className="text-body text-slate-700 dark:text-slate-200 truncate">{t('useTypedPlace').replace('{text}', typed)}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
