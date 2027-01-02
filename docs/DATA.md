# 資料來源與定位方法

## 範圍
MVP 1 為香港版，並非環球完整名單。餐廳參與資格完全以 AMEX 即時官方清單與條款為準，本網站不是 American Express 官方產品，也不保證簽賬回贈。

- 官方頁面：https://www.americanexpress.com/zh-hk/benefits/diningbenefit/
- 該頁面前端實際呼叫的公開資料 API：https://dining-offers-prod.amex.r53.tuimedia.com/api/country/HK/merchants?origin=hk
- 快照時間：`public/data/restaurants.json` 的 `fetchedAt`（UTC）。不是餐廳自行更新時間。
- 匯入保留 `showMerchant` 餐廳、官方 UUID、中英文名稱地址、地區、菜式、官網／訂位連結、電話及酒店付款提醒旗標。
- 連鎖集團（`isMerchantGroup`）本身沒有地址，匯入時展開為 `merchants` 內的各間分店；集團被隱藏時分店亦不匯入。
- 沒有複製 AMEX 標誌、餐廳照片或 API 憑證欄位。原始資料的中文空值回退至英文。

## 座標與精確度
首個快照共 51 個唯一餐廳：22 個由 AMEX 提供的 Google Maps URL 直接擷取座標，29 個由香港政府地點搜尋結果人工核對所屬大廈。

- `official-map-link`：AMEX 地圖連結所載的位置，不保證是餐廳入口。
- `building`：香港政府大廈／地址位置，是近似定位，不是樓層或餐廳門口；同一大廈內餐廳可重疊，使用清單分別選取。
- 政府 endpoint：`https://www.map.gov.hk/gs/api/v1.0.0/locationSearch?q=...`。提供 `x,y` HK1980 方格座標，以 pyproj EPSG:2326 → EPSG:4326（always_xy）轉換。
- 人工核對包括大廈名稱、門牌和地區，不能盲選搜尋第一項。例如麗晶酒店選香港麗晶酒店而非同址的維港文化匯；大館選中央警署大樓；M+ 使用博物館道38號而不是模糊的 `M+` 搜尋結果。
- `data/coordinate-overrides.json` 保留每個政府候選與證據 URL，並綁定官方英文地址，地址改變會停止重用座標。
- 無法可靠定位的新增餐廳保留在清單，座標為 null，絕不填入虛構座標或地區中心點。

## 更新
每週一 `.github/workflows/refresh-data.yml` 自動抓取並直接發佈到 main（Vercel 自動部署）。抓取、測試或 build 失敗不會改動現有資料；餐廳總數跌超過 10%，或任何一個地區跌超過 20%（`scripts/refresh.py` 的 `suspicious_drops`）時不發佈，改開 draft PR 待人手確認。新香港餐廳如無座標，仍會在名單顯示，需按下文人工補 override。

手動更新：
```sh
python3 scripts/import_restaurants.py
python3 scripts/test_import.py
git diff -- public/data/restaurants.json
npm test
npm run build
```
更新 API 出錯不會覆蓋現有快照；更新成功先寫暫存再原子替換。若出現未定位餐廳，先用政府地址資料人工核對並新增 override。匯入脚本不需要 Python 第三方依賴；只有重建政府座標的 `build_reviewed_coordinates.py` 需要 `pyproj`。

`geocode_candidates.py` 是研究輔助工具，抓取結果存檔供審閱，不能自動發佈第一個候選。不要在未重新核對下刷新候選後直接使用舊索引。網站正常運行只讀版本控制內 JSON，不需要瀏覽器跨域呼叫 AMEX，不需要伺服器 API key。

## 美國運通卡優惠（offers.json）
- 來源：[所有合資格美國運通卡](https://www.americanexpress.com/zh-hk/benefits/offers/all-eligible-american-express-cards/) 及 [香港餐饗優惠](https://www.americanexpress.com/zh-hk/benefits/offers/dining/hk-dining-offers/index.html)。優惠卡片在靜態 HTML 中（AEM `<section>` → `<h4>` 標題、`<p>` 內容、`a.btncomp` 連結），類別取自前面最近的類別標題。
- `scripts/import_offers.py`（只用 Python 標準庫）逐一讀取詳情頁的「優惠期」取得 `validFrom`／`validTo`，每頁之間停 0.5 秒。缺年份的完結日沿用開始日年份；找不到日期就留 null，網站顯示「優惠期見官網」。
- 安全閥：解析少於 20 項或過半詳情頁失敗會直接報錯、不寫檔；`.github/workflows/refresh-offers.yml` 每日 06:43 HKT 執行，仍然有效的優惠數目跌超過 50% 改開 draft PR；只有 `fetchedAt` 改變不會 commit。
- 不複製 AMEX 圖片。中國內地餐饗 PDF 只連結。
- 手動更新：`python3 scripts/import_offers.py && python3 scripts/test_offers.py`

## 鼎食聚（DiningCity）餐廳（diningcity.json）
- AMEX 頁面連去 `partner.diningcity.asia`（`program=amexdining{年份}` 精選／全年餐饗；`program=amexplatsaving{年份}` Gourmet Club 饗味日常，白金卡）。該網站本身呼叫公開 JSON：`https://partnerapi.diningcity.asia/{program}/regions/28/restaurants?page=N`（`total_pages` header 分頁，`lang: zh-HK`／`en` header 取中英文）。
- `scripts/import_diningcity.py` 轉成與 restaurants.json 相同格式，加 `promotions`：`featured`（標籤「精選優惠」）、`year-round`（「全年優惠」）、`gourmet-club`、`hk-dining`（未有標籤，即 AMEX 未公布屬精選或全年，網站中性顯示「香港餐饗優惠」）；原有名單一律為 `dining-benefit`，即白金卡「環球餐饗禮遇」（官方優惠頁 global-dining-credit；diningbenefit 只是其參與餐廳名單）。座標用 DiningCity 提供的 lat/lng（`precision: diningcity`），超出香港範圍即留 null。電話 `00000000`（分店多）會清空。
- 連鎖店地址為「詳情請參閱餐廳分店地址」時，DiningCity 給的是佔位座標（多間疊在旺角同一點），一律不定位，只在名單顯示。
- 前端合併兩個檔案：同一間香港餐廳（中英文名去標點後相同；或一個名包含另一個，例如「夏宮」與「夏宮 - 港島香格里拉」，而且兩點相距 150 米內）只顯示一個標記，並列出所有優惠計劃。diningcity.json 載入失敗時，原有名單照常顯示。
- 年份：每日同時抓取今年（香港時間）及明年（未公布即 404，略過）的計劃，每行帶 `year`。網站只顯示當年的行，香港時間 1 月 1 日零時自動轉用新一年名單，毋須改程式或重新部署。`gourmet-club-extra.json` 的餐廳跟 AMEX 頁所連結的計劃年份。
- 安全閥：今年任一計劃少於 10 間，或同一年份的行數跌超過一半，即報錯不寫檔。與優惠同一個每日 workflow，但分開兩個 job，一邊失敗不影響另一邊。

## 已知來源差異（2026-12-02 核對）
- AMEX Gourmet Club 頁列出 56 間，DiningCity 亦 56 間，但名單不完全一樣：城中鴨子、美中‧鴨子、Penthouse、Louise（主餐廳）、Sepoy Mess 只見於 AMEX 頁；Shahrazad 只見於 DiningCity。
- 以上 5 間由 `data/gourmet-club-extra.json` 補上（地址照抄 AMEX 頁）。Penthouse、Louise、Sepoy Mess 用同一大廈內 DiningCity 餐廳的座標（`precision: building`）；城中鴨子及美中‧鴨子為多分店，AMEX 無單一地址，只在名單顯示。每日更新時，AMEX 頁不再列出的會自動移除；DiningCity 一旦收錄同名餐廳，就改用 DiningCity 資料。
- 優惠「新加坡旅遊禮遇」及「香港港安醫院–司徒拔道」官方頁沒有優惠期，網站顯示「優惠期見官網」。

## 限制
資料只代表快照，餐廳可能搬遷、暫停營業或退出計劃。用餐／付款前應再次查看 AMEX 及餐廳官方資訊。酒店餐廳需直接於餐廳付款，不能掛帳房間，詳見官方條款。地圖圖磚依賴外部供應商及其使用條款；網絡失敗時仍可使用清單和外部地圖連結。
