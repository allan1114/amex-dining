import importlib.util, json, pathlib, unittest
ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('dc', ROOT / 'scripts' / 'import_diningcity.py')
assert spec is not None and spec.loader is not None
mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)

def api_row(rid, name='去滾', tags=(), lat=22.27, lng=114.18, phone='25438222'):
    return {'detail_url': f'https://partner.diningcity.asia/profile?restaurant_id={rid}', 'tags': [{'name': t} for t in tags],
            'restaurant': {'id': rid, 'name': name, 'address': '銅鑼灣', 'lat': lat, 'lng': lng, 'phone': phone,
                           'location': {'name': '銅鑼灣'}, 'cuisines': [{'name': '廣東菜'}]}}

class DiningCityTests(unittest.TestCase):
    def test_tags_map_to_promotions(self):
        rows = mod.normalize('amexdining', 2026, [api_row(1, tags=['精選優惠']), api_row(2), api_row(3, tags=['全年優惠', '精選優惠'])], [])
        self.assertEqual([r['promotions'] for r in rows], [['featured'], ['hk-dining'], ['featured', 'year-round']])
        self.assertEqual(mod.normalize('amexplatsaving', 2026, [api_row(4)], [])[0]['promotions'], ['gourmet-club'])

    def test_english_and_cleanup(self):
        r = mod.normalize('amexdining', 2026, [api_row(1, phone='00000000', lat=None)], [{'restaurant': {'id': 1, 'name': 'A Smoking Affair', 'address': 'Causeway Bay'}}])[0]
        self.assertEqual((r['id'], r['nameEn'], r['phone'], r['coordinates']), ('dc-1', 'A Smoking Affair', '', None))

    def test_out_of_hk_coordinates_dropped(self):
        self.assertIsNone(mod.normalize('amexdining', 2026, [api_row(1, lat=31.2, lng=121.4)], [])[0]['coordinates'])

    def test_chain_placeholder_address_has_no_pin(self):
        row = api_row(1); row['restaurant']['address'] = '詳情請參閱餐廳分店地址'
        self.assertIsNone(mod.normalize('amexdining', 2026, [row], [])[0]['coordinates'])

    def test_same_restaurant_in_two_programmes_merges(self):
        a = mod.normalize('amexdining', 2026, [api_row(1)], []); b = mod.normalize('amexplatsaving', 2026, [api_row(1)], [])
        merged = mod.merge([a, b])
        self.assertEqual(len(merged), 1); self.assertEqual(merged[0]['promotions'], ['gourmet-club', 'hk-dining'])

    def test_extras_follow_amex_page_and_yield_to_diningcity(self):
        page = '<a href="?program=amexplatsaving2026"></a><li>Penthouse</li><li>Sepoy Mess</li><li>城中鴨子</li>'
        names = [r['name'] for r in mod.extras([], page)]
        self.assertEqual(names, ['Penthouse', 'Sepoy Mess', '城中鴨子'])  # Louise / 美中 not on this page → dropped
        dc = mod.normalize('amexplatsaving', 2026, [api_row(9, name='SEPOY MESS')], [])
        self.assertNotIn('Sepoy Mess', [r['name'] for r in mod.extras(dc, page)])  # DiningCity has it now
        self.assertEqual({r['year'] for r in mod.extras([], page)}, {2026})
        self.assertEqual({r['year'] for r in mod.extras([], page.replace('2026', '2027'))}, {2027})
        with self.assertRaises(ValueError): mod.extras([], '<li>Penthouse</li>')  # year unknown → caller keeps old rows
        r = mod.extras([], page)[0]
        self.assertEqual((r['promotions'], r['region'], r['coordinates']['precision']), (['gourmet-club'], 'HK', 'building'))

    def test_guard_compares_each_year_separately(self):
        # New Year: 2026 rows leave the file and only the smaller 2027 list remains → fine.
        self.assertEqual(mod.collapsed({2026: 251, 2027: 100}, {2027: 105, 2028: 0}), [])
        self.assertEqual(mod.collapsed({2026: 251, 2027: 100}, {2026: 120, 2027: 100}), [2026])

    def test_snapshot_shape(self):
        rows = json.loads((ROOT / 'public' / 'data' / 'diningcity.json').read_text())['restaurants']
        self.assertGreaterEqual(len(rows), mod.MIN_ROWS); self.assertEqual(len(rows), len({(r['id'], r['year']) for r in rows}))
        for r in rows:
            self.assertTrue(r['name']); self.assertTrue(r['promotions']); self.assertTrue(r['website'].startswith('https://'))

if __name__ == '__main__':
    unittest.main()
