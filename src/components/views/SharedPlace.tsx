import { addressLineFor, formatPhone, hasPin, landmarkFor, mapLinks, riderNote, type SharedLocation, shareExpiresIn } from '@shared/household';
import { useQuery } from '@tanstack/react-query';
import { Copy, MapPin, Navigation, Phone } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { ApiError } from '../../services/api';
import { fetchSharedPlace } from '../../services/household';
import { copyText } from '../../services/share';

/**
 * What someone sees when they open a share link: the place in Khmer and English with buttons for the maps apps and a way to copy
 * the note. No sign-in, no menu, nothing about the family beyond what the link's maker chose to show. Both languages are written
 * out in full because the person opening it (a rider, a guest) is not known.
 */

const button =
  'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-slate-100 px-5 text-base font-semibold text-slate-900 transition active:scale-[0.98] dark:bg-white/10 dark:text-white [&_svg]:size-5';
const primary = `${button} !bg-primary !text-white`;

const Note: React.FC<{ title: string; text: string }> = ({ title, text }) => (
  <div className="mt-6 text-center">
    <h1 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h1>
    <p className="mt-2 text-base text-slate-700 dark:text-slate-200">{text}</p>
  </div>
);

export const SharedPlacePage: React.FC<{ token: string }> = ({ token }) => {
  const { data, error, isPending } = useQuery({ queryKey: ['shared-place', token], queryFn: () => fetchSharedPlace(token), retry: false, staleTime: 60_000 });
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);

  // A shared address must never turn up in a search engine.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
  useEffect(() => {
    if (data) document.title = data.location.label;
  }, [data]);

  const place: SharedLocation | undefined = data?.location;
  const status = error instanceof ApiError ? error.status : 0;
  const links = place && mapLinks(place);
  const km = place && addressLineFor(place, 'km');
  const en = place && addressLineFor(place, 'en');
  const left = data && shareExpiresIn(data.expiresAt);

  const copy = async () => {
    if (!place) return;
    setCopied((await copyText(riderNote(place))) ? 'ok' : 'failed');
    setTimeout(() => setCopied(null), 3000);
  };

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 pb-10 pt-8">
      {isPending && (
        <p className="mt-16 text-center text-slate-600 dark:text-slate-300" role="status">
          …
        </p>
      )}
      {status === 410 && <Note title="តំណនេះផុតកំណត់ហើយ · This link has expired" text="សូមសុំតំណថ្មី · Please ask for a new one." />}
      {error && status !== 410 && (
        <Note
          title={status === 404 ? 'រកមិនឃើញតំណនេះ · This link was not found' : 'មិនអាចបើកបានទេ · Could not open this'}
          text={status === 429 ? 'សូមរង់ចាំបន្តិច · Please wait a few minutes.' : 'សូមពិនិត្យតំណ · Please check the link.'}
        />
      )}

      {place && links && (
        <>
          <div className="text-center">
            <span className="inline-flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <MapPin size={28} aria-hidden="true" />
            </span>
            <h1 className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">{place.label}</h1>
          </div>

          <div className="mt-5 space-y-3 rounded-3xl bg-slate-100 p-5 dark:bg-white/[0.07]">
            {km && (
              <p className="break-words text-lg font-medium text-slate-900 dark:text-white" lang="km">
                {km}
              </p>
            )}
            {en && en !== km && (
              <p className="break-words text-base text-slate-700 dark:text-slate-200" lang="en">
                {en}
              </p>
            )}
            {landmarkFor(place, 'km') && (
              <p className="text-base text-slate-700 dark:text-slate-200" lang="km">
                សម្គាល់ · Landmark: {landmarkFor(place, 'km')}
              </p>
            )}
            {(place.noteKm || place.noteEn) && <p className="text-base text-slate-700 dark:text-slate-200">📝 {place.noteKm || place.noteEn}</p>}
          </div>

          <div className="mt-5 space-y-2.5">
            <a className={primary} href={links.google} target="_blank" rel="noopener noreferrer">
              <MapPin aria-hidden="true" />
              Google Maps
            </a>
            <a className={button} href={links.apple} target="_blank" rel="noopener noreferrer">
              <MapPin aria-hidden="true" />
              Apple Maps
            </a>
            {hasPin(place) && (
              <a className={button} href={links.directions} target="_blank" rel="noopener noreferrer">
                <Navigation aria-hidden="true" />
                ជួយបង្ហាញផ្លូវ · Directions
              </a>
            )}
            {place.phone && (
              <a className={button} href={`tel:${place.phone.replace(/[^\d+]/g, '')}`}>
                <Phone aria-hidden="true" />
                {formatPhone(place.phone)}
                {place.contactName ? ` · ${place.contactName}` : ''}
              </a>
            )}
            <button type="button" className={button} onClick={copy}>
              <Copy aria-hidden="true" />
              {copied === 'ok' ? 'បានចម្លង · Copied' : copied === 'failed' ? 'មិនអាចចម្លងបាន · Could not copy' : 'ចម្លងអាសយដ្ឋាន · Copy address'}
            </button>
          </div>

          {left && (
            <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-300">
              {left.hours >= 48
                ? `តំណនេះផុតក្នុង ${Math.ceil(left.hours / 24)} ថ្ងៃ · This link ends in ${Math.ceil(left.hours / 24)} days`
                : `តំណនេះផុតក្នុង ${left.hours} ម៉ោង · This link ends in ${left.hours} h`}
            </p>
          )}
        </>
      )}
    </main>
  );
};
