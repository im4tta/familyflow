import { categoryForPlace, type Place } from '@shared/places';
import type { Expense, TranslateFn } from '@shared/types';
import { Loader2, LocateFixed, MapPin } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { placeAt } from '../services/places';
import { Button, Combobox } from './UI';

type Status = 'idle' | 'locating' | 'denied' | 'failed';

/** Where the phone is, as a place with a name; null when the browser cannot tell or the person said no. */
const here = (): Promise<{ place: Place | null; denied: boolean }> =>
  new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve({ place: null, denied: false });
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          resolve({ place: await placeAt(pos.coords.latitude, pos.coords.longitude), denied: false });
        } catch {
          resolve({ place: null, denied: false });
        }
      },
      (err) => resolve({ place: null, denied: err.code === err.PERMISSION_DENIED }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 },
    );
  });

/** Whether the browser has already been told no (then the app does not ask again on its own). */
const deniedBefore = async (): Promise<boolean> => {
  try {
    const p = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    return p?.state === 'denied';
  } catch {
    return false;
  }
};

/**
 * What a new expense takes from where it was paid: the place's name, and (when the person has not chosen yet) the category paid
 * there last time, or else the one the kind of place means (a petrol station is Gas, a café Food), and the title used there last
 * time when none is typed.
 */
export const fromPlace = (form: Partial<Expense>, place: Place, past: readonly Expense[], untouchedCategory: string): Partial<Expense> => {
  if (form.location?.trim()) return form;
  const before = [...past]
    .filter((e) => e.location && e.location.trim().toLowerCase() === place.name.trim().toLowerCase())
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const category = form.category === untouchedCategory ? (before?.category ?? categoryForPlace(place.kind) ?? form.category) : form.category;
  return {
    ...form,
    location: place.name.slice(0, 200),
    category: category as Expense['category'],
    title: form.title?.trim() ? form.title : (before?.title ?? form.title),
  };
};

interface Props {
  t: TranslateFn;
  value: string;
  onChange: (location: string) => void;
  /** Places paid at before, offered while typing. */
  suggestions: string[];
  label?: string;
  /** A place was found where the phone is. */
  onPlace: (place: Place) => void;
  /** Look the place up as soon as the field shows (a new expense): the browser asks the first time, then it is automatic. */
  auto: boolean;
}

/**
 * Where the money was spent: typed, picked from places used before, or found from where the phone is. A new expense asks for the
 * location as the sheet opens (the browser asks once; after a "no" it never asks again on its own), and 📍 looks again any time.
 */
export const ExpensePlace: React.FC<Props> = ({ t, value, onChange, suggestions, label, onPlace, auto }) => {
  const [status, setStatus] = useState<Status>('idle');
  const asked = useRef(false);

  const locate = useCallback(async () => {
    setStatus('locating');
    const { place, denied } = await here();
    if (place) {
      onPlace(place);
      setStatus('idle');
    } else setStatus(denied ? 'denied' : 'failed');
  }, [onPlace]);

  useEffect(() => {
    if (!auto || asked.current || value.trim()) return;
    asked.current = true;
    deniedBefore().then((no) => {
      if (!no) void locate();
    });
  }, [auto, value, locate]);

  return (
    <div>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Combobox
            label={label ?? t('place')}
            icon={<MapPin size={16} />}
            value={value}
            onChange={onChange}
            suggestions={suggestions}
            placeholder={status === 'locating' ? t('placeLocating') : t('placeHint')}
          />
        </div>
        <Button
          variant="secondary"
          className="mb-4"
          aria-label={t('placeHere')}
          icon={status === 'locating' ? <Loader2 className="animate-spin" /> : <LocateFixed />}
          disabled={status === 'locating'}
          onClick={() => void locate()}
        >
          {t('placeHereShort')}
        </Button>
      </div>
      {(status === 'denied' || status === 'failed') && (
        <p className="-mt-2 mb-3 text-footnote text-slate-500 dark:text-slate-400">{status === 'denied' ? t('placeDenied') : t('placeFailed')}</p>
      )}
    </div>
  );
};
