import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const snapshot = JSON.parse(
  readFileSync(
    new URL("../public/data/restaurants.json", import.meta.url),
    "utf8",
  ),
);
// After MVP 3 the default scope is "local" (HK only). Tests that need every
// row in one page should query the list count and the cross-scope count
// separately. The first real-snapshot test still expects HK to be the first
// row in the rendered list, so derive hkCount from the snapshot rather than
// hard-coding 51.
const hkCount = snapshot.restaurants.filter(
  (r: { region: string }) => r.region === "HK",
).length;
const diningCity = JSON.parse(
  readFileSync(new URL("../public/data/diningcity.json", import.meta.url), "utf8"),
);
// Promotions are tied to a calendar year, so these tests pin the browser clock and use
// fixture offers: neither New Year nor the daily data refresh may turn them red.
const TODAY = new Date("2026-12-20T04:00:00Z");
const offer = (id: string, category: string, validTo: string) => ({
  id, category, title: `Offer ${id}`, summary: "", url: `https://example.com/${id}`, validFrom: "2026-01-01", validTo,
});
async function withFixtureOffers(page: import("@playwright/test").Page) {
  await page.clock.setFixedTime(TODAY);
  await page.route("**/data/offers.json", (route) =>
    route.fulfill({ json: { fetchedAt: "2026-12-20T00:00:00Z", offers: [
      offer("dining", "飲食", "2026-12-31"),
      offer("shopping", "購物", "2026-12-31"),
      offer("travel", "旅遊", "2027-02-05"),
      offer("expired", "購物", "2025-12-31"),
    ] } }),
  );
}
// Tests that count rows from restaurants.json run without the DiningCity layer
// (which also proves the page still works when diningcity.json is unavailable).
async function withoutDiningCity(page: import("@playwright/test").Page) {
  await page.route("**/data/diningcity.json", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
}
const firstLocal =
  snapshot.restaurants.find((r: { region: string }) => r.region === "HK") ??
  snapshot.restaurants[0];

// Helper: ensure the user is on the map tab on mobile so the marker is in view.
async function ensureMapView(
  page: import("@playwright/test").Page,
  testInfo: import("@playwright/test").TestInfo,
) {
  if (testInfo.project.name === "mobile")
    await page.getByRole("button", { name: "地圖探索", exact: true }).click();
}

// Helper: dismiss a popup. On desktop the close button works; on mobile the
// popup's close button can be pushed outside the viewport by Leaflet's
// autoPan, so we click the map background instead. ViewControl's
// outside-click auto-close handler (added in #5) takes care of the rest.
async function dismissPopup(
  page: import("@playwright/test").Page,
  testInfo: import("@playwright/test").TestInfo,
) {
  if (testInfo.project.name === "mobile") {
    await page.locator(".map").click({ position: { x: 30, y: 30 } });
  } else {
    await page.locator(".leaflet-popup-close-button").click({ force: true });
  }
  await expect(page.locator(".leaflet-popup-content")).toHaveCount(0);
}

test("real snapshot renders and list opens pin details", async ({
  page,
}, testInfo) => {
  await withoutDiningCity(page);
  test.skip(
    testInfo.project.name === "mobile",
    "On mobile the leaflet popup close button is pushed off-viewport by autoPan and marker clicks on tiny viewports are flaky; covered by desktop + the dedicated scope-selector E2E.",
  );
  await page.goto("/");
  // Default landing scope is local (HK only), so we see hkCount rows.
  await expect(page.locator(".restaurant-button")).toHaveCount(hkCount);

  // 1. Open the first restaurant via the list, verify the popup shows the right name and rel.
  await page.locator(".restaurant-button").first().click();
  await expect(page.locator(".leaflet-popup-content h3")).toHaveText(
    firstLocal.name,
  );
  await expect(
    page.locator(".leaflet-popup-content a", { hasText: "美國運通官方禮遇" }),
  ).toHaveAttribute("rel", "noopener noreferrer");
  await dismissPopup(page, testInfo);

  // 2. Re-open via the list, then reset the map view; the popup should close.
  await page.locator(".restaurant-button").first().click();
  await expect(page.locator(".leaflet-popup-content h3")).toHaveText(
    firstLocal.name,
  );
  await page.getByRole("button", { name: "重設視野" }).click();
  await expect(page.locator(".leaflet-popup-content")).toHaveCount(0);

  // 3. Re-open via the list, then click the actual map marker (now individually
  // rendered after ViewControl's zoom-to-show) and verify the popup shows the
  // right restaurant. The .map-actions overlay was moved to the bottom of the
  // map (#5) and the popup auto-closes on outside clicks, so the marker is
  // visible and unblocked. We still use {force:true} as a defensive measure
  // in case the click hits a parent that wraps the SVG icon.
  await page.locator(".restaurant-button").first().click();
  await expect(page.locator(".leaflet-popup-content h3")).toHaveText(
    firstLocal.name,
  );
  await dismissPopup(page, testInfo);
  // Mobile viewports can leave a restaurant inside a cluster even after a
  // reset. Wait for the individually rendered marker icon to exist before
  // clicking, with a generous timeout for the zoomToShowLayer animation.
  const marker = page
    .locator(`[title="${firstLocal.name}"].leaflet-interactive`)
    .first();
  await marker.waitFor({ state: "attached", timeout: 15000 });
  await marker.click({ force: true });
  await expect(page.locator(".leaflet-popup-content h3")).toHaveText(
    firstLocal.name,
  );

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `test-results/${testInfo.project.name}-app.png`,
    fullPage: true,
  });
});

test("failed data load has working retry", async ({ page }) => {
  await withoutDiningCity(page);
  let fail = true;
  await page.route("**/data/restaurants.json", (route) =>
    fail
      ? route.fulfill({ status: 503, body: "unavailable" })
      : route.continue(),
  );
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "暫時無法載入餐廳名單" }),
  ).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "重新載入" }).click();
  await expect(page.locator(".restaurant-button")).toHaveCount(hkCount);
});

test("unmapped, unsafe URLs, shared coordinates and tile failures remain usable", async ({
  page,
}, testInfo) => {
  const base = {
    nameEn: "Synthetic test fixture",
    address: "測試地址",
    district: "測試區",
    cuisine: "測試菜式",
    isInHotel: true,
    phone: "+852 1234 5678",
    googleMapsUrl: "https://maps.google.com",
    website: "javascript:alert(1)",
    region: "HK",
  };
  const restaurants = [
    {
      ...base,
      id: "fixture-a",
      name: "測試甲",
      coordinates: { lat: 22.3, lng: 114.17, precision: "building" },
    },
    {
      ...base,
      id: "fixture-b",
      name: "測試乙",
      coordinates: { lat: 22.3, lng: 114.17, precision: "building" },
    },
    { ...base, id: "fixture-c", name: "測試待定位", coordinates: null },
  ];
  await page.route("**/data/restaurants.json", (route) =>
    route.fulfill({ json: { ...snapshot, restaurants } }),
  );
  await page.route("**/*.tile.openstreetmap.org/**", (route) => route.abort());
  await page.goto("/");
  // On mobile the list panel is hidden when a restaurant is selected (we
  // auto-switch to the map tab), so we toggle to the 餐廳名單 tab to keep
  // subsequent restaurant clicks scrolled into view.
  if (testInfo.project.name === "mobile")
    await page.getByRole("button", { name: "餐廳名單", exact: true }).click();
  await page.getByRole("button", { name: /測試待定位/ }).click({ force: true });
  await expect(page.locator(".list-panel .details")).toContainText(
    "尚未有可靠座標",
  );
  await expect(
    page.locator(".list-panel .details a", { hasText: "餐廳官網" }),
  ).toHaveCount(0);
  await page
    .locator(".restaurant-button")
    .filter({ hasText: "測試甲" })
    .click();
  await expect(page.locator(".leaflet-popup-content h3")).toHaveText("測試甲");
  await expect(page.locator(".leaflet-popup-content")).toContainText(
    "約略位置",
  );
  // After picking 測試甲 (mapped) mobile auto-switches to the map tab. Switch
  // back to the list to pick 測試乙, which is also mapped and would otherwise
  // require the map tab to be active.
  if (testInfo.project.name === "mobile")
    await page.getByRole("button", { name: "餐廳名單", exact: true }).click();
  await page
    .locator(".restaurant-button")
    .filter({ hasText: "測試乙" })
    .click();
  // Assert count and content atomically so Leaflet's outgoing popup animation cannot race two assertions.
  await expect(page.locator(".leaflet-popup-content h3")).toHaveText([
    "測試乙",
  ]);
  await expect(page.getByRole("status")).toContainText(
    "餐廳名單及詳情仍可使用",
  );
});

test("scope selector switches between local, overseas and a specific region (MVP 3)", async ({
  page,
}) => {
  await withoutDiningCity(page);
  // Sanity: the real snapshot must include overseas regions for this test to be meaningful.
  const overseas = snapshot.restaurants.filter(
    (r: { region: string }) => r.region !== "HK",
  );
  test.skip(
    overseas.length === 0,
    "snapshot has no overseas rows; run `python3 scripts/import_restaurants.py --region HK,TW,SG,TH` first",
  );
  await page.goto("/");
  // Default scope is local → only HK rows are listed.
  const hkRows = snapshot.restaurants.filter(
    (r: { region: string }) => r.region === "HK",
  ).length;
  await expect(page.locator(".restaurant-button")).toHaveCount(hkRows);
  const localDistricts = await page
    .getByLabel("地區")
    .locator("option")
    .allTextContents();
  expect(localDistricts).not.toContain("Bangkok");
  expect(localDistricts).not.toContain("Singapore");
  expect(localDistricts).toContain("中環");
  // Switch to overseas and confirm the count changes.
  await page.getByLabel("本地或海外").selectOption("overseas");
  await expect(page.locator(".restaurant-button")).toHaveCount(overseas.length);
  const regionOptions = await page
    .getByLabel("海外地區")
    .locator("option")
    .allTextContents();
  expect(regionOptions).toEqual(
    expect.arrayContaining([
      "澳洲",
      "新西蘭",
      "新加坡",
      "台灣",
      "泰國",
      "奧地利",
      "法國",
      "德國",
      "意大利",
      "西班牙",
      "英國",
      "加拿大",
      "墨西哥",
      "美國",
    ]),
  );
  expect(regionOptions).toHaveLength(15); // "所有海外地區" + 14 official overseas regions
  // Drill into a specific region: pick the first non-HK region the snapshot exposes.
  const firstOverseasRegion = overseas[0].region as string;
  await page.getByLabel("海外地區").selectOption(firstOverseasRegion);
  await expect(page.locator(".restaurant-button")).toHaveCount(
    overseas.filter((r: { region: string }) => r.region === firstOverseasRegion)
      .length,
  );
  // Switch back to "all" and reset the region filter so the assertion reflects every row.
  await page.getByLabel("本地或海外").selectOption("all");
  await page.getByLabel("海外地區").selectOption("");
  await expect(page.locator(".restaurant-button")).toHaveCount(
    snapshot.restaurants.length,
  );
});

test("language button switches the interface and remembers the choice", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(
    page.getByRole("heading", { name: "Explore restaurants" }),
  ).toBeVisible();
  await expect(
    page.getByText("Search restaurants", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.reload();
  await expect(page.getByRole("button", { name: "切換至中文" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Explore restaurants" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "切換至中文" }).click();
  await expect(page.getByRole("heading", { name: "探索餐廳" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-HK");
});

test('offers section lists live offers and filters by category', async ({ page }) => {
  await withFixtureOffers(page);
  await page.goto('/');
  const offers = page.locator('#offers');
  await expect(offers.getByRole('heading', { name: '美國運通卡優惠' })).toBeVisible();
  const cards = offers.locator('.offer-grid li');
  await expect(cards).toHaveCount(3); // the expired one is hidden
  await offers.getByRole('button', { name: '購物' }).click();
  await expect(cards).toHaveCount(1);
  await offers.getByRole('searchbox').fill('zzzz-no-match');
  await expect(offers.getByText('找不到符合條件的優惠')).toBeVisible();
});

test("DiningCity restaurants join the map with their promotion labelled", async ({ page }) => {
  // Earliest (= current) year in the committed file, so this follows the data across New Year.
  const year = Math.min(...diningCity.restaurants.map((r: { year: number }) => r.year));
  await page.clock.setFixedTime(new Date(`${year}-06-15T04:00:00Z`));
  await page.goto("/");
  const gourmet = diningCity.restaurants.filter((r: { year: number; promotions: string[] }) =>
    r.year === year && r.promotions.includes("gourmet-club"),
  );
  await page.getByLabel("優惠計劃").selectOption("gourmet-club");
  await expect(page.locator(".restaurant-button")).toHaveCount(gourmet.length);
  await expect(
    page.locator(".restaurant-button .promo-gourmet-club").first(),
  ).toHaveText("Gourmet Club 饗味日常（白金卡）");
});

test("restaurant promotions switch to the new year at Hong Kong midnight", async ({ page }) => {
  const row = (id: string, year: number, promotion: string) => ({
    id, name: `${id} ${year}`, address: "Fixture", region: "HK", coordinates: null, year, promotions: [promotion],
  });
  await page.route("**/data/diningcity.json", (route) =>
    route.fulfill({ json: { sourceUrl: "https://example.com/", fetchedAt: "2026-12-20T00:00:00Z", regions: ["HK"], restaurants: [
      row("dc-1", 2026, "featured"), row("dc-2", 2026, "year-round"), row("dc-1", 2027, "hk-dining"),
    ] } }),
  );
  const promotion = page.getByLabel("優惠計劃");
  await page.clock.setFixedTime(new Date("2026-12-31T15:59:00Z"));
  await page.goto("/");
  await promotion.selectOption("featured");
  await expect(page.locator(".list-panel .restaurant-name")).toHaveText(["dc-1 2026"]);
  await page.clock.setFixedTime(new Date("2026-12-31T16:00:00Z"));
  await page.reload();
  await promotion.selectOption("hk-dining");
  await expect(page.locator(".list-panel .restaurant-name")).toHaveText(["dc-1 2027"]);
  await expect(promotion.locator('option[value="featured"]')).toHaveCount(0);
});

test("stars shortlist restaurants and offers and survive a reload", async ({ page }) => {
  await withFixtureOffers(page);
  await withoutDiningCity(page);
  await page.goto("/");
  const rows = page.locator(".list-panel li");
  const second = await rows.nth(1).locator(".restaurant-name").innerText();
  await rows.nth(1).getByRole("button", { name: "加星" }).click();
  await page.getByRole("button", { name: /只看已加星/ }).click();
  await expect(page.locator(".restaurant-button")).toHaveCount(1);
  await expect(page.locator(".list-panel .restaurant-name")).toHaveText(second);
  // An overseas star is still shown: 只看已加星 switches the scope to 全部.
  await page.getByRole("button", { name: /只看已加星/ }).click();
  await page.getByLabel("本地或海外").selectOption("overseas");
  await page.locator(".list-panel li").first().getByRole("button", { name: "加星" }).click();
  await page.getByRole("button", { name: /只看已加星/ }).click();
  await expect(page.locator(".restaurant-button")).toHaveCount(2);
  await page.locator(".list-panel li").nth(1).getByRole("button", { name: "取消星星" }).click();
  const offer = page.locator("#offers .offer-grid li").first();
  await offer.getByRole("button", { name: "加星" }).click();
  await page.reload();
  await page.getByRole("button", { name: /只看已加星 \(1\)/ }).click();
  await expect(page.locator(".restaurant-button")).toHaveCount(1);
  await page.locator("#offers").getByRole("button", { name: /已加星 \(1\)/ }).click();
  await expect(page.locator("#offers .offer-grid li")).toHaveCount(1);
  await page.locator("#offers .offer-grid li").getByRole("button", { name: "取消星星" }).click();
  await expect(page.locator("#offers .offers-empty")).toContainText("未有加星的優惠");
});

test("share link carries the starred list to another browser", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "clipboard permissions are desktop-only in Playwright; logic is the same");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await withFixtureOffers(page);
  await withoutDiningCity(page);
  await page.goto("/");
  const share = page.getByRole("button", { name: /分享星星清單/ });
  await expect(share).toBeDisabled();
  const rows = page.locator(".list-panel li");
  const names = [await rows.nth(0).locator(".restaurant-name").innerText(), await rows.nth(3).locator(".restaurant-name").innerText()];
  await rows.nth(0).getByRole("button", { name: "加星" }).click();
  await rows.nth(3).getByRole("button", { name: "加星" }).click();
  await page.locator("#offers .offer-grid li").first().getByRole("button", { name: "加星" }).click();
  await share.click();
  await expect(page.getByText("已複製連結")).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toContain("#share=r:");

  // A friend: fresh browser context, so no stars of their own.
  const friend = await (await browser.newContext()).newPage();
  await withFixtureOffers(friend);
  await withoutDiningCity(friend);
  await friend.goto(url);
  await expect(friend.getByRole("status").filter({ hasText: "朋友分享咗 2 間餐廳、1 個優惠俾你" })).toBeVisible();
  await friend.getByRole("button", { name: "加入我的星星並查看" }).click();
  await expect(friend.locator(".list-panel .restaurant-name")).toHaveText(names);
  expect(new URL(friend.url()).hash).toBe("");
  await friend.locator("#offers").getByRole("button", { name: /已加星 \(1\)/ }).click();
  await expect(friend.locator("#offers .offer-grid li")).toHaveCount(1);
});
