import { safeUrl } from './model';

export const OFFER_CATEGORIES = ['飲食', '購物', '旅遊', '生活', '保障與健康', '韓亞航空'] as const;
export type OfferCategory = typeof OFFER_CATEGORIES[number];
export const OFFER_CATEGORY_EN: Record<OfferCategory, string> = {
  飲食: 'Dining', 購物: 'Shopping', 旅遊: 'Travel', 生活: 'Lifestyle', 保障與健康: 'Health & protection', 韓亞航空: 'Asiana Airlines',
};
export interface Offer {
  id: string; category: OfferCategory; title: string; summary: string; url: string;
  validFrom: string | null; validTo: string | null;
}
export interface OfferSnapshot { fetchedAt: string; offers: Offer[] }

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Drops malformed rows instead of failing the whole page. */
export function parseOffers(raw: unknown): OfferSnapshot {
  const d = raw as { fetchedAt?: unknown; offers?: unknown };
  if (!d || typeof d.fetchedAt !== 'string' || !Array.isArray(d.offers)) throw new Error('Invalid offers');
  const offers = d.offers.flatMap((o): Offer[] => {
    const url = safeUrl(o?.url);
    if (!url || typeof o.title !== 'string' || !o.title || !(OFFER_CATEGORIES as readonly string[]).includes(o.category)) return [];
    return [{ id: String(o.id), category: o.category, title: o.title, summary: typeof o.summary === 'string' ? o.summary : '', url,
      validFrom: isDate(o.validFrom) ? o.validFrom : null, validTo: isDate(o.validTo) ? o.validTo : null }];
  });
  return { fetchedAt: d.fetchedAt, offers };
}

/** Today's date in Hong Kong as YYYY-MM-DD (offers end at HK midnight). */
export const hkToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong' }).format(now);

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const SOON_DAYS = 14;
export const endingSoon = (o: Offer, today: string) => !!o.validTo && daysBetween(today, o.validTo) <= SOON_DAYS;
export const isNewOffer = (o: Offer, today: string) => !!o.validFrom && daysBetween(o.validFrom, today) <= SOON_DAYS && o.validFrom <= today;

const norm = (v: string) => v.normalize('NFKC').toLocaleLowerCase('en');

/** Hide expired and not-yet-started offers, match search terms, soonest-ending first (no end date last). */
export function filterOffers(offers: Offer[], query: string, category: OfferCategory | '', today: string): Offer[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  return offers
    .filter((o) => (!o.validTo || o.validTo >= today) && (!o.validFrom || o.validFrom <= today))
    .filter((o) => !category || o.category === category)
    .filter((o) => { const t = norm(`${o.title} ${o.summary}`); return terms.every((x) => t.includes(x)); })
    .sort((a, b) => (a.validTo ?? '9999').localeCompare(b.validTo ?? '9999') || a.title.localeCompare(b.title, 'zh-HK'));
}
