export const AMEX_URL = 'https://www.americanexpress.com/zh-hk/benefits/diningbenefit/';
export const SUPPORTED_REGIONS = ['HK', 'AU', 'NZ', 'SG', 'TW', 'TH', 'AT', 'FR', 'DE', 'IT', 'ES', 'GB', 'CA', 'MX', 'US'] as const;
export type Region = typeof SUPPORTED_REGIONS[number];
export const REGION_LABELS: Record<Region, string> = {
  HK: '香港',
  TW: '台灣',
  SG: '新加坡',
  TH: '泰國',
  AU: '澳洲',
  NZ: '新西蘭',
  AT: '奧地利',
  FR: '法國',
  DE: '德國',
  IT: '意大利',
  ES: '西班牙',
  US: '美國',
  GB: '英國',
  CA: '加拿大',
  MX: '墨西哥',
};
export const REGION_GROUPS: Record<'local' | 'overseas', Region[]> = {
  local: ['HK'],
  overseas: ['AU', 'NZ', 'SG', 'TW', 'TH', 'AT', 'FR', 'DE', 'IT', 'ES', 'GB', 'CA', 'MX', 'US'],
};
export function isRegion(value: unknown): value is Region {
  return typeof value === 'string' && (SUPPORTED_REGIONS as readonly string[]).includes(value);
}
/** Which AMEX promotion a restaurant belongs to. `dining-benefit` = the original restaurants.json list. */
export const PROMOTIONS = ['dining-benefit', 'featured', 'year-round', 'hk-dining', 'gourmet-club'] as const;
export type Promotion = typeof PROMOTIONS[number];
export const PROMOTION_LABELS: Record<'zh' | 'en', Record<Promotion, string>> = {
  zh: { 'dining-benefit': '環球餐饗禮遇（白金卡）', featured: '精選餐饗優惠', 'year-round': '全年餐饗優惠', 'hk-dining': '香港餐饗優惠', 'gourmet-club': 'Gourmet Club 饗味日常（白金卡）' },
  en: { 'dining-benefit': 'Global Dining Credit (Platinum)', featured: 'Featured Dining Offer', 'year-round': 'Year-round Dining Offer', 'hk-dining': 'Hong Kong Dining Offer', 'gourmet-club': 'Gourmet Club (Platinum)' },
};
export const PROMOTION_URLS: Record<Promotion, string> = {
  // restaurants.json is the participating list (AMEX_URL) of this offer page
  'dining-benefit': 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/global-dining-credit/index.html',
  featured: 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/hk-dining-offers/index.html',
  'year-round': 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/hk-dining-offers/index.html',
  // DiningCity has the restaurant but not yet whether it is featured or year-round
  'hk-dining': 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/hk-dining-offers/index.html',
  'gourmet-club': 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/gourmet-club/index.html',
};
const isPromotion = (v: unknown): v is Promotion => typeof v === 'string' && (PROMOTIONS as readonly string[]).includes(v);
export interface Restaurant {
  id: string;
  name: string;
  nameEn?: string;
  address: string;
  addressEn?: string;
  district?: string;
  cuisine?: string;
  website?: string;
  phone?: string;
  googleMapsUrl?: string;
  isInHotel?: boolean;
  isNew?: boolean;
  region: Region;
  /** Calendar year the promotions run in (DiningCity rows); absent = not tied to a year. */
  year?: number;
  promotions?: Promotion[];
  coordinates: null | { lat: number; lng: number; source?: string; precision?: string };
}
export interface Snapshot {
  sourceUrl: string;
  fetchedAt: string;
  regions: Region[];
  restaurants: Restaurant[];
}
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
export function hasCoordinates(r: { coordinates: { lat: number; lng: number } | null }): boolean {
  const c = r.coordinates;
  return !!c && Number.isFinite(c.lat) && Number.isFinite(c.lng) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180;
}
/** Days since the snapshot was fetched, rounded down. Returns Infinity if the date is unparseable. */
export function snapshotAgeDays(fetchedAt: string, now: Date = new Date()): number {
  const t = Date.parse(fetchedAt);
  if (!Number.isFinite(t)) return Infinity;
  const diffMs = now.getTime() - t;
  return Math.max(0, Math.floor(diffMs / (24 * 60 * 60 * 1000)));
}
export const STALE_DAYS = 60;
export function isStale(fetchedAt: string, now: Date = new Date()): boolean {
  return snapshotAgeDays(fetchedAt, now) > STALE_DAYS;
}
/** Today's date in Hong Kong as YYYY-MM-DD (offers end at HK midnight). */
export const hkToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(now);
/** Rows of another promotion year are dropped, so lists switch over at HK New Year without a deploy. */
export function parseSnapshot(raw: unknown, today = hkToday()): Snapshot {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid snapshot');
  const d = raw as Snapshot;
  if (!safeUrl(d.sourceUrl) || typeof d.fetchedAt !== 'string' || !Number.isFinite(Date.parse(d.fetchedAt))) throw new Error('Invalid snapshot');
  const regionList: Region[] = Array.isArray(d.regions) ? d.regions.filter(isRegion) : [];
  if (regionList.length === 0) throw new Error('Invalid snapshot: regions missing or unsupported');
  if (!Array.isArray(d.restaurants)) throw new Error('Invalid snapshot');
  const ids = new Set<string>();
  const thisYear = Number(today.slice(0, 4));
  const restaurants = d.restaurants.filter((r) => r?.year == null || r.year === thisYear).map((r) => {
    if (!r || typeof r.id !== 'string' || !r.id || ids.has(r.id) || typeof r.name !== 'string' || !r.name || typeof r.address !== 'string') throw new Error('Invalid restaurant');
    ids.add(r.id);
    for (const key of ['nameEn', 'addressEn', 'district', 'cuisine', 'website', 'phone', 'googleMapsUrl'] as const) {
      if (r[key] != null && typeof r[key] !== 'string') throw new Error('Invalid restaurant field');
    }
    if (!isRegion(r.region)) throw new Error(`Invalid restaurant region: ${r.region}`);
    const promotions = Array.isArray(r.promotions) ? r.promotions.filter(isPromotion) : [];
    return { ...r, promotions: promotions.length ? promotions : ['dining-benefit' as const], coordinates: hasCoordinates(r) ? r.coordinates : null };
  });
  return { sourceUrl: d.sourceUrl, fetchedAt: d.fetchedAt, regions: regionList, restaurants };
}

// Letters/digits/CJK only, so "Nadaman (Island Shangri-la)" == "Nadaman - Island Shangri-La".
const nameKey = (v?: string) => (v ?? '').normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu, '');
const metres = (a: Restaurant['coordinates'], b: Restaurant['coordinates']) =>
  a && b ? 111_000 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) : Infinity;
export const SAME_PLACE_METRES = 150;
/** Same restaurant across lists: equal name, or one name contains the other (DiningCity adds
 * " - Hotel name") while the pins are within SAME_PLACE_METRES. Checks zh and en names. */
export function sameRestaurant(a: Restaurant, b: Restaurant): boolean {
  const as = [nameKey(a.name), nameKey(a.nameEn)].filter((k) => k.length >= 2);
  const bs = [nameKey(b.name), nameKey(b.nameEn)].filter((k) => k.length >= 2);
  if (as.some((x) => bs.includes(x))) return true;
  return metres(a.coordinates, b.coordinates) <= SAME_PLACE_METRES &&
    as.some((x) => bs.some((y) => x.includes(y) || y.includes(x)));
}
/** Add DiningCity rows to the main snapshot. A DiningCity restaurant that is the same HK
 * restaurant as an existing row adds its promotions to that row instead of a second pin. */
export function mergeSnapshots(base: Snapshot, extra: Snapshot | null): Snapshot {
  if (!extra) return base;
  const rows: Restaurant[] = base.restaurants.map((r) => ({ ...r, promotions: [...(r.promotions ?? [])] }));
  const hk = rows.filter((r) => r.region === 'HK');
  const ids = new Set(rows.map((r) => r.id));
  for (const r of extra.restaurants) {
    const match = hk.find((h) => sameRestaurant(h, r)); // ponytail: O(n·m) scan, ~50×250 rows; index by grid cell if lists grow 100×
    if (match) { match.promotions = [...new Set([...(match.promotions ?? []), ...(r.promotions ?? [])])]; continue; }
    if (!ids.has(r.id)) { rows.push(r); ids.add(r.id); }
  }
  return { ...base, restaurants: rows };
}
