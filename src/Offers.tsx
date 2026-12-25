import { useEffect, useMemo, useState } from 'react';
import { hkToday } from './model';
import { StarButton, type Starred } from './starred';
import { endingSoon, filterOffers, isNewOffer, parseOffers, OFFER_CATEGORIES, OFFER_CATEGORY_EN, type OfferCategory, type OfferSnapshot } from './offers';

const copy = {
  zh: {
    title: '美國運通卡優惠', sub: '所有合資格美國運通卡適用 · 每日自動更新', search: '搜尋優惠', placeholder: '商戶或優惠內容，例如「9折」',
    all: '全部', found: '項有效優惠', until: '至', noEnd: '優惠期見官網', soon: '即將完結', new: '新優惠', details: '官方詳情 ↗',
    empty: '找不到符合條件的優惠', error: '暫時無法載入優惠', snapshot: '資料快照',
    starred: '已加星', star: '加星', unstar: '取消星星', noStarred: '未有加星的優惠，撳優惠右上角 ☆ 加星。',
  },
  en: {
    title: 'American Express offers', sub: 'For all eligible Amex cards · Refreshed daily', search: 'Search offers', placeholder: 'Merchant or offer, e.g. “10% off”',
    all: 'All', found: 'active offers', until: 'until', noEnd: 'See official page for dates', soon: 'Ending soon', new: 'New', details: 'Official details ↗',
    empty: 'No matching offers', error: 'Unable to load offers', snapshot: 'Data snapshot',
    starred: 'Starred', star: 'Star', unstar: 'Unstar', noStarred: 'No starred offers yet. Tap ☆ on an offer to shortlist it.',
  },
} as const;

export function Offers({ language, stars }: { language: 'zh' | 'en'; stars: Starred }) {
  const t = copy[language];
  const [data, setData] = useState<OfferSnapshot | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<OfferCategory | '' | 'starred'>('');
  useEffect(() => {
    const c = new AbortController();
    fetch(`${import.meta.env.BASE_URL}data/offers.json`, { signal: c.signal })
      .then((r) => { if (!r.ok) throw Error('load'); return r.json(); })
      .then(parseOffers).then(setData)
      .catch((e) => { if (e.name !== 'AbortError') setError(true); });
    return () => c.abort();
  }, []);
  const today = hkToday();
  const visible = useMemo(
    () => category === 'starred'
      ? filterOffers(data?.offers ?? [], query, '', today).filter((o) => stars.starred.has(`o:${o.id}`))
      : filterOffers(data?.offers ?? [], query, category, today),
    [data, query, category, today, stars.starred],
  );
  const starCount = (data?.offers ?? []).filter((o) => stars.starred.has(`o:${o.id}`)).length;
  const label = (c: OfferCategory) => (language === 'en' ? OFFER_CATEGORY_EN[c] : c);
  const present = OFFER_CATEGORIES.filter((c) => data?.offers.some((o) => o.category === c));

  return (
    <section className="offers" id="offers" aria-labelledby="offers-title">
      <div className="collection-bar">
        <div>
          <h2 id="offers-title">{t.title}</h2>
          <span>{t.sub}</span>
        </div>
        {data && <p className="snapshot-meta">{t.snapshot} · <time dateTime={data.fetchedAt}>{data.fetchedAt.slice(0, 10)}</time></p>}
      </div>
      {error ? <p className="offers-empty">{t.error}</p> : !data ? null : (
        <>
          <div className="filters offer-filters">
            <label className="search-field">
              {t.search}
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.placeholder} />
            </label>
            <div className="offer-chips" role="group" aria-label={t.search}>
              {(['', ...present] as const).map((c) => (
                <button key={c || 'all'} aria-pressed={category === c} onClick={() => setCategory(c)}>
                  {c ? label(c) : t.all}
                </button>
              ))}
              <button className="chip-star" aria-pressed={category === 'starred'} onClick={() => setCategory(category === 'starred' ? '' : 'starred')}>
                ★ {t.starred} ({starCount})
              </button>
            </div>
            <p className="result-summary" aria-live="polite">{visible.length} {t.found}</p>
          </div>
          <ul className="offer-grid">
            {visible.map((o) => (
              <li key={o.id}>
                <StarButton on={stars.starred.has(`o:${o.id}`)} onToggle={() => stars.toggle(`o:${o.id}`)} label={stars.starred.has(`o:${o.id}`) ? t.unstar : t.star} />
                <a href={o.url} target="_blank" rel="noopener noreferrer">
                  <span className="restaurant-meta">{label(o.category)}</span>
                  <span className="restaurant-name">{o.title}</span>
                  <span className="offer-summary">{o.summary}</span>
                  <span className="tags">
                    <span>{o.validTo ? `${t.until} ${o.validTo}` : t.noEnd}</span>
                    {endingSoon(o, today) && <span className="unmapped">{t.soon}</span>}
                    {isNewOffer(o, today) && <span>{t.new}</span>}
                  </span>
                  <span className="offer-link">{t.details}</span>
                </a>
              </li>
            ))}
          </ul>
          {visible.length === 0 && <p className="offers-empty">{category === 'starred' && starCount === 0 ? t.noStarred : t.empty}</p>}
        </>
      )}
    </section>
  );
}
