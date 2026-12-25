import { describe, expect, it } from 'vitest';
import { endingSoon, filterOffers, isNewOffer, parseOffers, type Offer } from './offers';
import { hkToday } from './model';

const o = (id: string, extra: Partial<Offer> = {}): Offer => ({
  id, category: '飲食', title: id, summary: '', url: 'https://example.com/', validFrom: '2026-01-01', validTo: '2026-12-31', ...extra,
});
const today = '2026-12-02';

describe('offers', () => {
  it('hides expired and future offers and sorts soonest-ending first, open-ended last', () => {
    const rows = [o('open', { validTo: null }), o('late'), o('soon', { validTo: '2026-12-05' }), o('expired', { validTo: '2026-12-01' }), o('future', { validFrom: '2027-01-01' })];
    expect(filterOffers(rows, '', '', today).map((r) => r.id)).toEqual(['soon', 'late', 'open']);
  });
  it('filters by category and searches title + summary', () => {
    const rows = [o('a', { title: '割烹櫓杏', summary: '9折優惠' }), o('b', { category: '購物', title: 'Gift Flowers' })];
    expect(filterOffers(rows, '9折', '', today).map((r) => r.id)).toEqual(['a']);
    expect(filterOffers(rows, 'ＧＩＦＴ', '', today).map((r) => r.id)).toEqual(['b']);
    expect(filterOffers(rows, '', '購物', today).map((r) => r.id)).toEqual(['b']);
  });
  it('flags ending-soon and new offers', () => {
    expect(endingSoon(o('x', { validTo: '2026-12-10' }), today)).toBe(true);
    expect(endingSoon(o('x'), today)).toBe(false);
    expect(isNewOffer(o('x', { validFrom: '2026-11-25' }), today)).toBe(true);
    expect(isNewOffer(o('x'), today)).toBe(false);
  });
  it('drops unsafe or malformed rows', () => {
    const snap = parseOffers({ fetchedAt: '2026-12-02T00:00:00Z', offers: [o('ok'), { ...o('js'), url: 'javascript:alert(1)' }, { ...o('cat'), category: 'x' }, { ...o('d'), validTo: 'soon' }] });
    expect(snap.offers.map((r) => r.id)).toEqual(['ok', 'd']);
    expect(snap.offers[1].validTo).toBeNull();
    expect(() => parseOffers({})).toThrow();
  });
  it('uses the Hong Kong calendar day', () => {
    expect(hkToday(new Date('2026-12-01T17:00:00Z'))).toBe('2026-12-02');
  });
});
