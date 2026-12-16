/**
 * Places from Photon (photon.komoot.io), a free OpenStreetMap search: what the app's place search and "use my location" read, and
 * what the server reads when a location is shared with the bot. Also what kind of spending a kind of place usually is.
 */

export interface Place {
  /** Short name shown on the trip ("Kep Beach"). */
  name: string;
  /** The rest of the address ("Kep, Kep Province, Cambodia"). */
  address: string;
  lat: number;
  lng: number;
  /** What kind of place it is, from OpenStreetMap ("beach", "hotel", "city"). */
  kind?: string;
}

export const PHOTON_API = 'https://photon.komoot.io';
// Phnom Penh: nearby results first, but anywhere in the world can be found.
export const PHOTON_BIAS = { lat: 11.5564, lon: 104.9282 };

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, string | undefined>;
}

/** Turns Photon's GeoJSON into places, dropping duplicates (the same name at the same spot). */
export const parsePhoton = (json: unknown): Place[] => {
  const features = (json as { features?: PhotonFeature[] })?.features ?? [];
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const f of features) {
    const [lng, lat] = f.geometry?.coordinates ?? [];
    const p = f.properties ?? {};
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = p.name || street || p.city || p.county || p.state || p.country;
    if (!name) continue;
    const address = [p.name && street ? street : undefined, p.district, p.city, p.county, p.state, p.country]
      .filter((part, i, all): part is string => !!part && part !== name && all.indexOf(part) === i)
      .join(', ');
    const key = `${name}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({ name, address, lat, lng, kind: p.osm_value && p.osm_value !== 'yes' ? p.osm_value.replace(/_/g, ' ') : undefined });
  }
  return places;
};

/** The place at a point, or null when Photon knows nothing there. `fetchFn` is the caller's fetch (the browser's or the server's). */
export const reversePlace = async (lat: number, lng: number, fetchFn: typeof fetch = fetch, signal?: AbortSignal): Promise<Place | null> => {
  const res = await fetchFn(`${PHOTON_API}/reverse?lat=${lat}&lon=${lng}`, { signal });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  return parsePhoton(await res.json())[0] ?? null;
};

const KIND_CATEGORY: [RegExp, string][] = [
  [/^fuel$|petrol|gas station/, 'Gas'],
  [/restaurant|cafe|coffee|fast food|food court|bakery|bar$|pub|ice cream|food|noodle/, 'Food'],
  [/pharmacy|chemist|hospital|clinic|doctors?$|dentist|health/, 'Medical'],
  [/clothes|shoes|fashion|boutique/, 'Clothes'],
  [/toys?$/, 'Toys'],
  [/kindergarten|childcare|school/, 'Childcare'],
  [/hotel|guest house|hostel|resort|motel/, 'Travel'],
  [/supermarket|convenience|mall|department store|marketplace|market|shop|grocer|store|kiosk/, 'Shopping'],
];

/** The spending category a kind of place usually means ("fuel" is Gas, "cafe" is Food), or null when it says nothing. */
export const categoryForPlace = (kind: string | null | undefined): string | null => {
  const k = (kind ?? '').toLowerCase();
  if (!k) return null;
  return KIND_CATEGORY.find(([re]) => re.test(k))?.[1] ?? null;
};
