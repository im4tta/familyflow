/**
 * Place search for trips: Photon (photon.komoot.io), a free OpenStreetMap search made for search-as-you-type, with
 * results biased towards Cambodia. No key needed; the browser calls it directly.
 */

import { PHOTON_API as API, PHOTON_BIAS as BIAS, type Place, parsePhoton, reversePlace } from '@shared/places';

export type { Place };
export { parsePhoton };

export const searchPlaces = async (query: string, signal?: AbortSignal): Promise<Place[]> => {
  const params = new URLSearchParams({ q: query, limit: '7', lat: String(BIAS.lat), lon: String(BIAS.lon) });
  const res = await fetch(`${API}/api/?${params}`, { signal });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  return parsePhoton(await res.json());
};

/** The place at a point (for "use my current location"). */
export const placeAt = (lat: number, lng: number, signal?: AbortSignal): Promise<Place | null> => reversePlace(lat, lng, fetch, signal);

/** Links that open the place in the phone's maps app (Google Maps, or Apple Maps through the same URL on iOS). */
export const mapsLink = (p: { lat?: number; lng?: number; location?: string }) =>
  p.lat !== undefined && p.lng !== undefined
    ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.location ?? '')}`;

export const directionsLink = (p: { lat?: number; lng?: number; location?: string }) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat !== undefined && p.lng !== undefined ? `${p.lat},${p.lng}` : encodeURIComponent(p.location ?? '')}`;

/** An embeddable map centred on the place (no key needed). */
export const mapEmbed = (p: { lat?: number; lng?: number; location?: string }) =>
  p.lat !== undefined && p.lng !== undefined
    ? `https://maps.google.com/maps?q=${p.lat},${p.lng}&z=14&output=embed`
    : `https://www.google.com/maps?q=${encodeURIComponent(p.location ?? '')}&output=embed`;
