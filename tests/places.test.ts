import { describe, expect, it } from 'vitest';
import { directionsLink, mapEmbed, parsePhoton } from '../src/services/places';

describe('place search results', () => {
  it('turns Photon results into names, addresses and points', () => {
    const places = parsePhoton({
      features: [
        {
          geometry: { coordinates: [104.33, 10.48] },
          properties: { name: 'Kep Beach', osm_value: 'beach', city: 'Kep', state: 'Kep Province', country: 'Cambodia' },
        },
        // The same place twice, and a result without a point: both dropped.
        {
          geometry: { coordinates: [104.33001, 10.48001] },
          properties: { name: 'Kep Beach', osm_value: 'beach', city: 'Kep', country: 'Cambodia' },
        },
        { properties: { name: 'Nowhere' } },
        // A street address with no name.
        {
          geometry: { coordinates: [104.92, 11.55] },
          properties: { street: 'Street 240', housenumber: '12', city: 'Phnom Penh', country: 'Cambodia', osm_value: 'yes' },
        },
      ],
    });
    expect(places).toEqual([
      { name: 'Kep Beach', address: 'Kep, Kep Province, Cambodia', lat: 10.48, lng: 104.33, kind: 'beach' },
      { name: '12 Street 240', address: 'Phnom Penh, Cambodia', lat: 11.55, lng: 104.92, kind: undefined },
    ]);
    expect(parsePhoton(null)).toEqual([]);
  });

  it('links to the exact point when there is one, else to the name', () => {
    expect(directionsLink({ lat: 10.48, lng: 104.33, location: 'Kep' })).toBe('https://www.google.com/maps/dir/?api=1&destination=10.48,104.33');
    expect(directionsLink({ location: 'Kep Beach' })).toBe('https://www.google.com/maps/dir/?api=1&destination=Kep%20Beach');
    expect(mapEmbed({ lat: 10.48, lng: 104.33 })).toContain('q=10.48,104.33');
  });
});

describe('merchant marks', async () => {
  const { merchantMark } = await import('../src/merchants');
  it('recognises well-known brands by whole words, and leaves the rest to the category icon', () => {
    expect(merchantMark('Netflix')?.glyph).toBe('N');
    expect(merchantMark('GRAB*TAXI ride')?.bg).toBe('#00B14F');
    expect(merchantMark('Lucky Supermarket, BKK1')?.glyph).toBe('L');
    expect(merchantMark('Kampuchea Tela')?.glyph).toBe('T');
    // "Smartphone case" is not the Smart network, and an unknown shop has no mark.
    expect(merchantMark('Smartphone case')).toBeNull();
    expect(merchantMark('Diapers')).toBeNull();
  });
});
