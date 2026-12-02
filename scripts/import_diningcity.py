"""Import AMEX HK DiningCity (鼎食聚) restaurant lists (Python 3 stdlib) into
public/data/diningcity.json, in the same row shape as restaurants.json plus
`promotions`. The frontend merges it with restaurants.json.

Programmes (the `program=` value AMEX links to on partner.diningcity.asia):
  amexdining2026      精選／全年餐饗優惠 (all cards); the row's tag says which
  amexplatsaving2026  Gourmet Club 饗味日常 (Platinum)
Data: the public JSON the partner site itself calls,
  https://partnerapi.diningcity.asia/{program}/regions/28/restaurants

Usage: python3 scripts/import_diningcity.py [--dry-run]
Refuses to write when a programme returns too few rows or the total drops by
more than half versus the current file (likely an API change, not real churn).
"""
import argparse, datetime, json, pathlib, re, time, urllib.parse, urllib.request
ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'data' / 'diningcity.json'
API = 'https://partnerapi.diningcity.asia/{program}/regions/28/restaurants?handle=&page={page}&per_page=50'
SOURCE = 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/hk-dining-offers/index.html'
# program -> (promotion key when the row has no matching tag, {tag name: promotion key})
PROGRAMS = {
    'amexdining2026': ('year-round', {'全年優惠': 'year-round', '精選優惠': 'featured'}),
    'amexplatsaving2026': ('gourmet-club', {}),
}
MIN_ROWS = 10
GOURMET_PAGE = 'https://www.americanexpress.com/zh-hk/benefits/offers/dining/gourmet-club/index.html'
EXTRA = ROOT / 'data' / 'gourmet-club-extra.json'
HK_BBOX = (22.10, 22.60, 113.80, 114.50)

def fetch_program(program, lang):
    rows, page = [], 1
    while True:
        req = urllib.request.Request(API.format(program=program, page=page), headers={'lang': lang, 'User-Agent': 'Mozilla/5.0 (amex-dining)'})
        for attempt in range(3):  # DiningCity occasionally resets connections
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    rows += json.load(r); total = int(r.headers.get('total_pages') or 1)
                break
            except OSError:
                if attempt == 2: raise
                time.sleep(3 * (attempt + 1))
        if page >= total: return rows
        page += 1; time.sleep(0.3)

def coords(rest):
    lat, lng = rest.get('lat'), rest.get('lng')
    if not (isinstance(lat, (int, float)) and isinstance(lng, (int, float))): return None
    s, n, w, e = HK_BBOX
    if not (s <= lat <= n and w <= lng <= e): return None
    return {'lat': lat, 'lng': lng, 'source': 'https://partner.diningcity.asia/', 'precision': 'diningcity'}

def is_placeholder(address):
    return not address or '分店' in address

def normalize(program, zh_rows, en_rows):
    default, tagmap = PROGRAMS[program]
    en = {r['restaurant']['id']: r['restaurant'] for r in en_rows}
    out = []
    for row in zh_rows:
        rest = row['restaurant']; e = en.get(rest['id'], {})
        promos = sorted({tagmap[t['name']] for t in row.get('tags', []) if t.get('name') in tagmap}) or [default]
        phone = (rest.get('phone') or '').strip()
        addr = (rest.get('address') or '').strip()
        out.append({
            'id': f"dc-{rest['id']}",
            'name': rest['name'].strip(),
            'nameEn': (e.get('name') or '').strip() or None,
            'address': addr,
            'addressEn': (e.get('address') or '').strip() or None,
            'district': (rest.get('location') or {}).get('name') or '',
            'cuisine': ((rest.get('cuisines') or [{}])[0]).get('name') or '',
            'website': row.get('detail_url') or '',
            'phone': '' if set(phone) <= {'0'} else phone,  # DiningCity uses 00000000 for "see outlets"
            'googleMapsUrl': f"https://www.google.com/maps/search/?api=1&query={urllib.parse.quote(rest['name'] + ' ' + addr)}",
            'region': 'HK',
            'promotions': promos,
            # Chains list '詳情請參閱餐廳分店地址' with a placeholder pin; no single real location.
            'coordinates': None if is_placeholder(addr) else coords(rest),
        })
    return out

def merge(lists):
    """Same restaurant in two programmes → one row with both promotions."""
    by_id = {}
    for rows in lists:
        for r in rows:
            if r['id'] in by_id: by_id[r['id']]['promotions'] = sorted(set(by_id[r['id']]['promotions']) | set(r['promotions']))
            else: by_id[r['id']] = r
    return list(by_id.values())

def page_text(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (amex-dining)'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8', 'replace')

def name_key(v):
    return re.sub(r'\W+', '', (v or '').lower())

def extras(dc_rows, amex_page):
    """Gourmet Club restaurants on the AMEX page that DiningCity lacks (data/gourmet-club-extra.json).
    Kept only while the AMEX page still lists them; dropped once DiningCity has the same name.
    amex_page=None (page unreachable) keeps them all rather than flapping for a day."""
    text = name_key(amex_page) if amex_page is not None else None
    have = {name_key(n) for r in dc_rows for n in (r['name'], r.get('nameEn'))} - {''}
    out = []
    for e in json.loads(EXTRA.read_text())['restaurants']:
        if text is not None and name_key(e['match']) not in text: continue
        if {name_key(e['name']), name_key(e.get('nameEn'))} & have: continue
        out.append({
            'id': e['id'], 'name': e['name'], 'nameEn': e.get('nameEn'), 'address': e['address'], 'addressEn': None,
            'district': e.get('district', ''), 'cuisine': e.get('cuisine', ''), 'website': GOURMET_PAGE, 'phone': '',
            'googleMapsUrl': f"https://www.google.com/maps/search/?api=1&query={urllib.parse.quote(e['name'] + ' ' + e['address'])}",
            'region': 'HK', 'promotions': ['gourmet-club'], 'coordinates': e.get('coordinates'),
        })
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dry-run', action='store_true'); args = ap.parse_args()
    lists = []
    for program in PROGRAMS:
        zh = fetch_program(program, 'zh-HK')
        if len(zh) < MIN_ROWS: raise SystemExit(f'{program}: only {len(zh)} rows; API may have changed. Not writing.')
        lists.append(normalize(program, zh, fetch_program(program, 'en')))
        print(f'{program}: {len(zh)} rows')
    rows = merge(lists)
    try:
        amex_page = page_text(GOURMET_PAGE)
    except Exception as e:
        print(f'  ! Gourmet Club page unreachable ({e}); keeping all manual extras')
        amex_page = None
    extra = extras(rows, amex_page)
    print(f'Gourmet Club extras (AMEX page, not in DiningCity): {[r["name"] for r in extra]}')
    rows += extra
    before = len(json.loads(OUT.read_text())['restaurants']) if OUT.exists() else 0
    if before and len(rows) * 2 < before: raise SystemExit(f'Row count dropped {before} -> {len(rows)}; not writing.')
    print(f'DiningCity restaurants: {before} -> {len(rows)}, mapped {sum(1 for r in rows if r["coordinates"])}')
    if args.dry_run: return
    snap = {'sourceUrl': SOURCE, 'fetchedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'regions': ['HK'], 'restaurants': rows}
    tmp = OUT.with_suffix('.tmp'); tmp.write_text(json.dumps(snap, ensure_ascii=False, indent=2) + '\n'); tmp.replace(OUT)
    print(f'Wrote {OUT}')

if __name__ == '__main__':
    main()
