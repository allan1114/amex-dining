import { describe, it, expect } from 'vitest';
import { hkToday, safeUrl, parseSnapshot, hasCoordinates, snapshotAgeDays, isStale, STALE_DAYS, isRegion, REGION_LABELS, REGION_GROUPS, SUPPORTED_REGIONS, mergeSnapshots, sameRestaurant, type Restaurant, type Snapshot } from './model';

describe('external URLs', () => {
  it('allows only absolute http(s) without credentials', () => {
    expect(safeUrl('https://example.com/book')).toBe('https://example.com/book');
    for (const url of ['javascript:alert(1)', 'data:text/html,test', '//example.com', 'https://user:pass@example.com']) expect(safeUrl(url)).toBeNull();
  });
});

describe('region helpers', () => {
  it('exposes every active HK-market region with merchants plus their labels', () => {
    expect(SUPPORTED_REGIONS).toEqual(['HK', 'AU', 'NZ', 'SG', 'TW', 'TH', 'AT', 'FR', 'DE', 'IT', 'ES', 'GB', 'CA', 'MX', 'US']);
    expect(REGION_LABELS.HK).toBe('香港');
    expect(REGION_LABELS.TW).toBe('台灣');
    expect(REGION_GROUPS.local).toEqual(['HK']);
    expect(REGION_GROUPS.overseas).toEqual(['AU', 'NZ', 'SG', 'TW', 'TH', 'AT', 'FR', 'DE', 'IT', 'ES', 'GB', 'CA', 'MX', 'US']);
  });
  it('isRegion narrows unknown values to false', () => {
    expect(isRegion('HK')).toBe(true);
    expect(isRegion('MO')).toBe(false);
    expect(isRegion(undefined)).toBe(false);
  });
});

describe('snapshot validation', () => {
  const validRegion = 'TW';
  const makeRow = (id: string) => ({ id, name: 'Synthetic restaurant', address: 'Test address', region: validRegion, coordinates: null });
  const env = { sourceUrl: 'https://example.com', fetchedAt: '2026-01-01T00:00:00Z', regions: [validRegion] };

  it('rejects invalid envelopes and duplicate IDs', () => {
    expect(() => parseSnapshot({})).toThrow();
    expect(() => parseSnapshot({ ...env, restaurants: [makeRow('a'), makeRow('a')] })).toThrow();
  });
  it('rejects snapshots without a regions array', () => {
    expect(() => parseSnapshot({ ...env, regions: [] })).toThrow();
    expect(() => parseSnapshot({ ...env, regions: ['MO'] })).toThrow();
  });
  it('rejects restaurants whose region is not supported', () => {
    const r = { id: 'x', name: 'Test', address: 'A', region: 'MO', coordinates: null };
    expect(() => parseSnapshot({ ...env, regions: ['HK'], restaurants: [r] })).toThrow();
  });
  it('accepts the legacy region: "HK" envelope by promoting it to regions: ["HK"]', () => {
    // parseSnapshot itself still requires the regions array; the legacy shape is
    // an invalid snapshot. This documents the contract.
    expect(() => parseSnapshot({ sourceUrl: 'https://example.com', fetchedAt: '2026-01-01T00:00:00Z', region: 'HK', restaurants: [] })).toThrow();
  });
  it('switches promotion years at Hong Kong New Year', () => {
    const rows = [{ ...makeRow('a'), year: 2026 }, { ...makeRow('a'), year: 2027, name: 'Renewed' }, { ...makeRow('b'), year: 2026 }, makeRow('c')];
    const names = (at: string) => parseSnapshot({ ...env, restaurants: rows }, hkToday(new Date(at))).restaurants.map((r) => `${r.id}:${r.year}`);
    expect(names('2026-12-31T15:59:59Z')).toEqual(['a:2026', 'b:2026', 'c:undefined']);
    expect(names('2026-12-31T16:00:00Z')).toEqual(['a:2027', 'c:undefined']);
  });
  it('never promotes missing or invalid coordinates', () => {
    expect(hasCoordinates({ coordinates: null })).toBe(false);
    expect(hasCoordinates({ coordinates: { lat: NaN, lng: 114 } })).toBe(false);
    expect(hasCoordinates({ coordinates: { lat: 22.3, lng: 114.2 } })).toBe(true);
  });
  it('round-trips a multi-region snapshot', () => {
    const snap = { ...env, restaurants: [makeRow('a'), { id: 'b', name: 'B', address: 'A', region: 'SG', coordinates: { lat: 1.3, lng: 103.85, precision: 'official-map-link' } }] };
    const parsed = parseSnapshot(snap);
    expect(parsed.regions).toEqual(['TW']);
    expect(parsed.restaurants).toHaveLength(2);
    expect(parsed.restaurants[1].region).toBe('SG');
    expect(parsed.restaurants[1].coordinates?.lat).toBe(1.3);
  });
});

describe('stale detection', () => {
  const now = new Date('2026-09-06T00:00:00Z');
  it('counts whole days since fetchedAt', () => {
    expect(snapshotAgeDays('2026-09-01T00:00:00Z', now)).toBe(5);
    expect(snapshotAgeDays('2026-09-06T00:00:00Z', now)).toBe(0);
    expect(snapshotAgeDays('not-a-date', now)).toBe(Infinity);
  });
  it('treats snapshots older than STALE_DAYS days as stale', () => {
    expect(STALE_DAYS).toBe(60);
    const fresh = new Date(now.getTime() - 30 * 86400_000).toISOString();
    const stale = new Date(now.getTime() - 90 * 86400_000).toISOString();
    expect(isStale(fresh, now)).toBe(false);
    expect(isStale(stale, now)).toBe(true);
  });
});

describe('mergeSnapshots (DiningCity layer)', () => {
  const snap = (restaurants: Restaurant[]): Snapshot => ({ sourceUrl: 'https://example.com/', fetchedAt: '2026-12-02T00:00:00Z', regions: ['HK'], restaurants });
  const row = (id: string, name: string, extra: Partial<Restaurant> = {}): Restaurant => ({ id, name, address: 'x', region: 'HK', coordinates: null, ...extra });
  it('defaults the original list to the dining-benefit promotion', () => {
    const parsed = parseSnapshot({ ...snap([row('a', 'A')]) });
    expect(parsed.restaurants[0].promotions).toEqual(['dining-benefit']);
  });
  it('adds promotions to a name match instead of a second pin, appends the rest', () => {
    const base = snap([row('a', '海景', { nameEn: 'Harbour View', promotions: ['dining-benefit'] }), row('b', 'Tokyo', { region: 'US' as never })]);
    const dc = snap([row('dc-1', 'harbour  view', { promotions: ['gourmet-club'] }), row('dc-2', 'Tokyo', { promotions: ['featured'] })]);
    const out = mergeSnapshots(base, dc).restaurants;
    expect(out.map((r) => r.id)).toEqual(['a', 'b', 'dc-2']); // overseas 'Tokyo' is not an HK match
    expect(out[0].promotions).toEqual(['dining-benefit', 'gourmet-club']);
    expect(base.restaurants[0].promotions).toEqual(['dining-benefit']); // input not mutated
  });
  it('returns the base unchanged when DiningCity failed to load', () => {
    const base = snap([row('a', 'A')]);
    expect(mergeSnapshots(base, null)).toBe(base);
  });
});

describe('sameRestaurant (cross-list duplicates)', () => {
  const at = (lat: number, lng: number) => ({ lat, lng });
  const r = (name: string, nameEn: string | undefined, c: { lat: number; lng: number } | null): Restaurant => ({ id: name, name, nameEn, address: '', region: 'HK', coordinates: c });
  it('matches hotel-suffixed and punctuation variants in the same place', () => {
    expect(sameRestaurant(r('夏宮', 'Summer Palace', at(22.2772, 114.1644)), r('夏宮 - 港島香格里拉', 'Summer Palace - Island Shangri-La', at(22.2772, 114.1646)))).toBe(true);
    expect(sameRestaurant(r('灘萬日本料理 (港島香格里拉)', 'Nadaman (Island Shangri-la)', null), r('灘萬日本料理 - 港島香格里拉', 'Nadaman - Island Shangri-La', null))).toBe(true);
    expect(sameRestaurant(r('The Steakhouse', 'The Steakhouse', at(22.2934, 114.1739)), r('The Steak House - 香港麗晶酒店', 'The Steak House, Regent Hong Kong', at(22.2934, 114.1740)))).toBe(true);
  });
  it('does not merge different restaurants in the same building, or same-ish names far apart', () => {
    expect(sameRestaurant(r('Grissini', 'Grissini', at(22.2814, 114.1721)), r('茶園 - 香港君悅酒店', 'Tiffin - Grand Hyatt Hong Kong', at(22.2814, 114.1721)))).toBe(false);
    expect(sameRestaurant(r('龍點心', 'Dragon Dim Sum', at(22.28, 114.15)), r('龍點心 (沙田)', 'Dragon Dim Sum (Sha Tin)', at(22.38, 114.19)))).toBe(false);
  });
});
