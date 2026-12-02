import importlib.util, json, pathlib, unittest
ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('offers', ROOT / 'scripts' / 'import_offers.py')
assert spec is not None and spec.loader is not None
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)

# Trimmed copy of the real AEM card markup (all-eligible-american-express-cards).
CARD = '''<section><div class="image parbase"><a href="{url}"><img data-src="/x.jpg" alt="{alt}"/></a></div>
<div class="richtext parbase"><div><h4><b>{title}</b><br></h4></div></div>
<div class="richtext parbase"><div><p>{summary}<br></p><p>&nbsp;</p></div></div>
<div class="button parbase"><div class="button"><a class="icon--new-window btn btncomp margin-1-b" target="_blank" href="{url}">更多詳情</a></div></div></section>'''

def card(**kw):
    base = dict(url='https://www.americanexpress.com/zh-hk/benefits/offers/dining/kappo-ro-ann/', alt='alt', title='割烹櫓杏', summary='9折優惠。')
    base.update(kw); return CARD.format(**base)

LISTING = ('<h2>飲食</h2>' + card() + '<h2>購物</h2>'
           + card(url='/zh-hk/benefits/offers/shopping/cmk', title='', alt='CMK 電器', summary='HK$200 折扣')
           + '<section><p>not a card</p></section>')
DETAIL = '<h3><b>優惠期：</b></h3><p><span>2026年1月1日&nbsp;</span>至 <span>2026年12月31日</span></p>'

class OfferTests(unittest.TestCase):
    def test_cards_and_categories(self):
        cards = mod.parse_cards(LISTING)
        self.assertEqual([c['category'] for c in cards], ['飲食', '購物'])
        self.assertEqual(cards[0]['id'], 'dining-kappo-ro-ann')
        self.assertEqual(cards[0]['summary'], '9折優惠。')
        self.assertEqual(cards[1]['title'], 'CMK 電器')  # empty <h4> falls back to image alt
        self.assertEqual(cards[1]['url'], 'https://www.americanexpress.com/zh-hk/benefits/offers/shopping/cmk/')

    def test_url_normalisation(self):
        self.assertEqual(mod.norm_url('https://www.americanexpress.com/zh-hk/security/site-redirection/?targetUrl=https://partner.example/#/a?b=1&amp;c=2'),
                         'https://partner.example/#/a?b=1&c=2')
        self.assertTrue(mod.norm_url('/hk/ch/x/agoda.html').endswith('agoda.html'))
        self.assertTrue(mod.norm_url('/zh-hk/benefits/offers/dining/x/index.html').endswith('/x/'))

    def test_validity(self):
        self.assertEqual(mod.parse_validity(DETAIL), ('2026-01-01', '2026-12-31'))
        self.assertEqual(mod.parse_validity('優惠期：2026年10月1日至12月31日'), ('2026-10-01', '2026-12-31'))
        self.assertEqual(mod.parse_validity('優惠期：即日起至2027年1月31日'), (None, '2027-01-31'))
        self.assertEqual(mod.parse_validity('no dates here'), (None, None))

    def test_too_few_offers_refuses_to_write(self):
        with self.assertRaises(SystemExit):
            mod.build(fetch=lambda url: LISTING if 'all-eligible' in url else '', delay=0)

    def test_snapshot_shape(self):
        data = json.loads((ROOT / 'public' / 'data' / 'offers.json').read_text())
        rows = data['offers']; self.assertGreaterEqual(len(rows), mod.MIN_OFFERS)
        self.assertEqual(len(rows), len({r['id'] for r in rows}))
        for r in rows:
            self.assertIn(r['category'], mod.CATEGORIES); self.assertTrue(r['title'])
            self.assertTrue(r['url'].startswith('https://'))
            if r['validFrom'] and r['validTo']: self.assertLessEqual(r['validFrom'], r['validTo'])

if __name__ == '__main__':
    unittest.main()
