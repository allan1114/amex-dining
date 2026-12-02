"""Scrape AMEX HK offers (Python 3 stdlib) into public/data/offers.json.

Sources (public AEM pages, offers are in the static HTML):
  - all-eligible-american-express-cards: every offer card, grouped under
    category headings (飲食 / 購物 / 旅遊 / ...).
  - hk-dining-offers: extra dining cards (hotel restaurants etc.).
Each card's detail page is fetched once for its 優惠期 (validity dates).

Usage:
  python3 scripts/import_offers.py            # fetch + write
  python3 scripts/import_offers.py --dry-run  # fetch + print summary only
Never writes a partial/empty file: parse failures raise before writing.
"""
import argparse, datetime, html, json, pathlib, re, sys, time, urllib.request
ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'data' / 'offers.json'
LISTING = 'https://www.americanexpress.com/zh-hk/benefits/offers/all-eligible-american-express-cards/'
DINING = 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/hk-dining-offers/index.html'
CATEGORIES = ['飲食', '購物', '旅遊', '韓亞航空', '生活', '保障與健康']
UA = 'Mozilla/5.0 (compatible; amex-dining-offers/1.0)'
MIN_OFFERS = 20  # ponytail: sanity floor; real page has ~90. Below this the layout probably changed.

def fetch(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Language': 'zh-HK'})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception:
            if i == tries - 1: raise
            time.sleep(2 * (i + 1))

def text(fragment):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', fragment)).replace('\xa0', ' ')).strip()

def norm_url(url):
    url = html.unescape(url).strip()
    m = re.search(r'site-redirection/\?targetUrl=(.+)$', url)  # unwrap AMEX exit-redirect
    if m: url = m.group(1)
    if url.startswith('/'): url = 'https://www.americanexpress.com' + url
    url = re.sub(r'/index\.html$', '/', url)
    last = url.rsplit('/', 1)[-1]
    return url if re.search(r'[?#]', url) or url.endswith('/') or '.' in last else url + '/'

def slug(url):
    m = re.search(r'/offers/(.+?)(?:\.html)?/?$', url)
    return re.sub(r'[^\w-]+', '-', m.group(1) if m else url.split('//', 1)[-1]).strip('-')

def parse_cards(page, default_category=None):
    """Return offer cards in page order. Category = nearest preceding category heading."""
    heads = [(m.start(), text(m.group(1))) for m in re.finditer(r'<h[1-3][^>]*>(.*?)</h[1-3]>', page, re.S)]
    heads = [(pos, t) for pos, t in heads if t in CATEGORIES]
    cards = []
    for m in re.finditer(r'<section>(.*?)</section>', page, re.S):
        s = m.group(1)
        link = re.search(r'class="[^"]*btncomp[^"]*"[^>]*href="([^"]+)"', s)
        h4 = re.search(r'<h4>(.*?)</h4>', s, re.S)
        if not (link and h4): continue
        alt = re.search(r'<img[^>]*alt="([^"]*)"', s)
        title = text(h4.group(1)) or (text(alt.group(1)) if alt else '')
        summary = ' '.join(t for t in (text(p) for p in re.findall(r'<p>(.*?)</p>', s, re.S)) if t)
        if not title: continue
        cat = [t for pos, t in heads if pos < m.start()]
        url = norm_url(link.group(1))
        cards.append({'id': slug(url), 'category': cat[-1] if cat else default_category,
                      'title': title, 'summary': summary, 'url': url})
    return cards

DATE = r'(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日'

def parse_validity(page):
    """('2026-01-01', '2026-12-31') from the 優惠期 block; missing year inherits the previous one."""
    i = page.find('優惠期')
    if i < 0: return None, None
    found, year = [], None
    for y, mo, d in re.findall(DATE, text(page[i:i + 1500])[:200]):
        year = int(y) if y else year
        if year is None: continue
        try: found.append(datetime.date(year, int(mo), int(d)).isoformat())
        except ValueError: continue
        if len(found) == 2: break
    if not found: return None, None
    return (found[0], found[1]) if len(found) == 2 else (None, found[0])

def build(fetch=fetch, delay=0.5):
    offers, seen = [], set()
    for page_url, default in ((LISTING, None), (DINING, '飲食')):
        for c in parse_cards(fetch(page_url), default):
            if c['url'] in seen: continue
            seen.add(c['url']); offers.append(c)
    if len(offers) < MIN_OFFERS:
        raise SystemExit(f'Only {len(offers)} offers parsed (< {MIN_OFFERS}); page layout may have changed. Not writing.')
    failed = 0
    for o in offers:
        o['validFrom'] = o['validTo'] = None
        if not o['url'].startswith('https://www.americanexpress.com/'):
            o['validFrom'], o['validTo'] = parse_validity(o['summary'])  # partner links: dates sit in the card text
            continue
        try:
            o['validFrom'], o['validTo'] = parse_validity(fetch(o['url']))
        except Exception as e:
            failed += 1; print(f'  ! detail failed: {o["url"]} ({e})', file=sys.stderr)
        time.sleep(delay)
    if failed > len(offers) // 2:
        raise SystemExit(f'{failed}/{len(offers)} detail pages failed; not writing.')
    return offers

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()
    offers = build()
    from collections import Counter
    print(f'Offers: {len(offers)}  ' + ', '.join(f'{k}:{v}' for k, v in Counter(o['category'] for o in offers).items()))
    print(f'  with end date: {sum(1 for o in offers if o["validTo"])}')
    if args.dry_run: return
    snap = {'sourceUrls': [LISTING, DINING],
            'fetchedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'offers': offers}
    tmp = OUT.with_suffix('.tmp')
    tmp.write_text(json.dumps(snap, ensure_ascii=False, indent=2) + '\n'); tmp.replace(OUT)
    print(f'Wrote {OUT}')

if __name__ == '__main__':
    main()
