// Run against a local app. Browser-side Supabase calls are intercepted: no real
// purchase, wallet, vault, account or session operation reaches the service.
// The app server may still read its public catalogue while rendering the route.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const baseURL = process.env.TEST_BASE_URL || "http://localhost:3000";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
const packId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const pack = {
  id: packId, slug: "demo-pack", name: "Test Pack", name_en: "Test Pack", price_points: 999,
  cards_per_pack: 2, status: "active", cover_mode: "default", cover_url: null, set_logo: null,
  set_symbol: null, hero_image: null, hero_name: null, series_name: "Test Series", set_name: "Test Set",
  release_date: "1999-01-01", pool_size: 130, set_id: "test-set", printed_total: 130,
  guarantees: { min_rare_plus: 1, pity_opens: 15 },
};
const cards = Array.from({ length: 130 }, (_, i) => ({
  id: `card-${i + 1}`, name: `Card ${i + 1}`, local_id: String(i + 1), rarity: "Common",
  rarity_tier: i === 1 ? "rare" : "common", image_small: "/foil-pack.jpg", image_large: "/foil-pack.jpg",
  image_status: "ready", set_id: "test-set",
}));
const tierRows = [
  { tier: "common", weight: 90, min_guaranteed: 0 },
  { tier: "rare", weight: 10, min_guaranteed: 0 },
];
const tierMeta = [
  { code: "common", name_th: "คอมมอน", name_en: "Common", color: "#888888", sort_order: 0 },
  { code: "rare", name_th: "แรร์", name_en: "Rare", color: "#3333ff", sort_order: 1 },
];
const paidPull = (i, tier, value) => ({
  vault_item_id: `vault-${i}`, card_id: `card-${i}`, name: `Card ${i}`, rarity: tier, tier,
  tier_name_th: tier === "rare" ? "แรร์" : "คอมมอน", tier_name_en: tier === "rare" ? "Rare" : "Common",
  tier_color: tier === "rare" ? "#3333ff" : "#888888", vfx_level: 0,
  image_small: "/foil-pack.jpg", image_large: "/foil-pack.jpg", set_id: "test-set",
  buyback_points: value, market_price_thb: value, pack_no: 1, slot: i,
});
const paidResult = {
  ok: true, open_id: "paid-open", pack_id: packId, pack_name: "Test Pack", quantity: 1,
  cost_points: 999, balance: 9001, seed: "mock", cards_per_pack: 2,
  pulls: [paidPull(1, "common", 9876), paidPull(2, "rare", 321)],
};
let browser;
let routeSlug = "demo-pack";

before(async () => {
  browser = await chromium.launch({ headless: true, executablePath });
  // The route validates slugs using its server-rendered public catalogue. If a
  // developer's dev server can reach Supabase, use one of those existing slugs;
  // when it is offline the server deliberately falls back to the client page.
  try {
    const html = await (await fetch(`${baseURL}/packs`, { signal: AbortSignal.timeout(15000) })).text();
    const match = html.match(/href="\/packs\/([^"?#/]+)"/);
    if (match) routeSlug = match[1];
  } catch { /* the fixture slug works when the catalogue is unavailable */ }
});
after(async () => { await browser?.close(); });

async function contextFor({
  width = 390, height = 844, mobile = true, lang = "en", authenticated = false,
  claimStatus = "ok", delayClaim = false, failPoolOnce = false, packStatus = "active",
  emptyPool = false, omitPoolCount = false, delayPool = false, delayTier = false,
  tierFailure = null, delayBuyback = false,
} = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce" });
  const requests = [];
  let failuresLeft = failPoolOnce ? 1 : 0;
  let releaseBuyback;
  const buybackGate = delayBuyback ? new Promise((resolve) => { releaseBuyback = resolve; }) : Promise.resolve();
  let markBuybackStarted;
  const buybackStarted = new Promise((resolve) => { markBuybackStarted = resolve; });
  let releasePool;
  const poolGate = delayPool ? new Promise((resolve) => { releasePool = resolve; }) : Promise.resolve();
  let markPoolStarted;
  const poolStarted = new Promise((resolve) => { markPoolStarted = resolve; });
  let tierFailureMode = tierFailure;
  let releaseTier;
  const tierGate = delayTier ? new Promise((resolve) => { releaseTier = resolve; }) : Promise.resolve();
  let markTierStarted;
  const tierStarted = new Promise((resolve) => { markTierStarted = resolve; });
  let releaseClaim;
  const claimGate = delayClaim ? new Promise((resolve) => { releaseClaim = resolve; }) : Promise.resolve();
  let markClaimStarted;
  const claimStarted = new Promise((resolve) => { markClaimStarted = resolve; });
  await context.addInitScript(({ lang, authenticated, userId }) => {
    localStorage.setItem("tcg_lang", lang);
    localStorage.setItem("pokbet_demo_points", "4321");
    if (!authenticated) return;
    // Seed the app's actual Supabase storage key without embedding any real project URL.
    const get = Storage.prototype.getItem;
    const set = Storage.prototype.setItem;
    let seeded = false;
    Storage.prototype.getItem = function (key) {
      if (!seeded && /^sb-.*-auth-token$/.test(key) && !get.call(this, key)) {
        seeded = true;
        set.call(this, key, JSON.stringify({
          access_token: "fake-token", refresh_token: "fake-refresh", token_type: "bearer",
          expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400,
          user: { id: userId, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2025-01-01T00:00:00Z" },
        }));
      }
      return get.call(this, key);
    };
  }, { lang, authenticated, userId });
  await context.route(/\/auth\/v1\//, async (route) => {
    const request = route.request();
    requests.push({ path: new URL(request.url()).pathname, method: request.method() });
    await route.fulfill({ status: request.url().includes("/logout") ? 204 : 200, body: request.url().includes("/logout") ? "" : JSON.stringify({ id: userId }), contentType: "application/json", headers: { "access-control-allow-origin": "*" } });
  });
  await context.route(/\/rest\/v1\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.split("/").pop();
    requests.push({ path: url.pathname, method: request.method(), search: url.search, body: request.postData() });
    let data = [];
    let total = 0;
    let status = 200;
    if (endpoint === "tcg_v_packs") data = [{ ...pack, status: packStatus }];
    if (endpoint === "tcg_pack_tiers") {
      markTierStarted();
      await tierGate;
      if (tierFailureMode === "error") { status = 500; data = { message: "temporary error" }; }
      else data = tierFailureMode === "empty" ? [] : tierRows;
    }
    if (endpoint === "tcg_rarity_tiers") data = tierMeta;
    if (endpoint === "tcg_profiles") data = [{ id: userId, username: "tester", display_name: "Tester", avatar_url: null, role: "customer", status: "active", locale: lang }];
    if (endpoint === "tcg_wallets") data = [{ balance_points: 10000 }];
    if (endpoint === "tcg_settings") data = [
      { key: "contact_instagram", value: "instagram.com/example" },
      { key: "contact_email", value: "help@example.test" },
    ];
    if (endpoint === "tcg_pack_pool") {
      markPoolStarted();
      await poolGate;
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        status = 500;
        data = { message: "temporary error" };
      } else {
        const offset = Number(url.searchParams.get("offset") || 0);
        const limit = Number(url.searchParams.get("limit") || 500);
        // Mimic a server with a lower max-rows cap to exercise pagination as well.
        const available = emptyPool ? [] : cards;
        data = available.slice(offset, offset + Math.min(limit, 60)).map((card) => ({ card }));
        total = available.length;
        // PostgREST can report 206 even for the empty page at offset === count.
        if (omitPoolCount && total > 0 && offset <= total) status = 206;
      }
    }
    if (endpoint === "tcg_session_claim") { markClaimStarted(); await claimGate; data = { status: claimStatus }; }
    if (endpoint === "tcg_session_ping") data = { ok: true, intrusion: null };
    if (endpoint === "tcg_buyback_fee_percent") data = { enabled: false, percent: 0 };
    if (endpoint === "tcg_open_pack") data = paidResult;
    if (endpoint === "tcg_buyback_cards") { markBuybackStarted(); await buybackGate; data = { points_added: 10197, balance: 19198 }; }
    if (Array.isArray(data) && (request.headers().accept || "").includes("vnd.pgrst.object+json")) data = data[0] || null;
    const headers = { "access-control-allow-origin": "*" };
    if (!(endpoint === "tcg_pack_pool" && omitPoolCount)) {
      headers["access-control-expose-headers"] = "content-range";
      headers["content-range"] = total ? `0-${Math.min(total, 60) - 1}/${total}` : "0-0/1";
    }
    await route.fulfill({
      status, contentType: "application/json", headers,
      body: request.method() === "HEAD" ? "" : JSON.stringify(data),
    });
  });
  await context.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ status: 200, body: "", contentType: "text/css" }));
  return { context, requests, claimStarted, releaseClaim, poolStarted, releasePool, tierStarted, releaseTier, buybackStarted, releaseBuyback, allowTiers: () => { tierFailureMode = null; } };
}

async function openPage(context, { waitForTiers = true } = {}) {
  const page = await context.newPage();
  await page.goto(`${baseURL}/packs/${routeSlug}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Test Pack", exact: true }).waitFor({ timeout: 30000 });
  // Pack details arrive in an effect, so this also waits for client hydration.
  if (waitForTiers) await page.getByText("90.00%", { exact: true }).waitFor({ timeout: 30000 });
  return page;
}

async function visibleAndUncovered(page, locator) {
  const box = await locator.boundingBox();
  assert.ok(box, "element should have a box");
  const { width, height } = page.viewportSize();
  assert.ok(box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1, JSON.stringify(box));
  const unobstructed = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return el === top || el.contains(top);
  });
  assert.equal(unobstructed, true, "element should not be covered");
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
const phase = (page, value) => page.waitForFunction((next) => document.querySelector("[data-opening-mode]")?.getAttribute("data-opening-phase") === next, value, { timeout: 30000 });
const countRpc = (requests, name) => requests.filter((r) => r.path.endsWith(`/rpc/${name}`)).length;

async function tear(page, lang = "en") {
  const slider = page.getByRole("slider", { name: lang === "th" ? "ลากเพื่อเปิดซอง" : "Drag to open" });
  await slider.focus();
  await page.keyboard.press("Enter");
}

test("pack and navbar sound toggles stay in sync and persist after reload", { timeout: 90000 }, async () => {
  const { context } = await contextFor({ width: 1100, height: 768, mobile: false });
  try {
    const page = await openPage(context);
    const headerSound = page.locator("header").getByRole("button", { name: "sound" });
    assert.equal(await headerSound.getAttribute("aria-pressed"), "true");
    await button(page, "Free demo").click();
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    const studio = page.locator('[data-opening-mode="demo"]');
    const studioSound = studio.getByRole("button", { name: "sound" });
    assert.equal(await studioSound.getAttribute("aria-pressed"), "true");
    await studioSound.click();
    assert.equal(await studioSound.getAttribute("aria-pressed"), "false");
    assert.equal(await headerSound.getAttribute("aria-pressed"), "false");
    await studioSound.click();
    assert.equal(await headerSound.getAttribute("aria-pressed"), "true");
    await studioSound.click();
    await studio.getByRole("button", { name: "close" }).click();
    assert.equal(await headerSound.getAttribute("aria-pressed"), "false");
    await headerSound.click();
    assert.equal(await page.evaluate(() => localStorage.getItem("tcg_sound")), "1");
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    assert.equal(await studioSound.getAttribute("aria-pressed"), "true");
    await studio.getByRole("button", { name: "close" }).click();
    await headerSound.click();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Test Pack", exact: true }).waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('header button[aria-label="sound"]')?.getAttribute("aria-pressed") === "false");
    assert.equal(await page.evaluate(() => localStorage.getItem("tcg_sound")), "0");
    await headerSound.click();
    assert.equal(await headerSound.getAttribute("aria-pressed"), "true");
  } finally { await context.close(); }
});

test("guest demo reveals and enlarges cards, opens again for free, and never settles or changes a wallet", { timeout: 90000 }, async () => {
  const { context, requests } = await contextFor();
  try {
    const page = await openPage(context);
    await button(page, "Free demo").click();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Try opening")));
    assert.equal(await button(page, "Free demo").getAttribute("aria-pressed"), "true");
    assert.match(await page.locator("main").innerText(), /no account or points needed/i);
    assert.doesNotMatch(await page.locator("main").innerText(), /Price per pack|Your balance|\b999\b/);
    await page.evaluate(() => { Math.random = () => 0; }); // after React hydration
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    assert.equal(await page.locator("[data-opening-mode]").getAttribute("data-opening-mode"), "demo");
    await visibleAndUncovered(page, page.getByRole("slider", { name: "Drag to open" }));
    await tear(page);
    await phase(page, "reveal");
    await button(page, "Card 1").click();
    const studio = page.locator('[data-opening-mode="demo"]');
    assert.doesNotMatch(await studio.innerText(), /9876|9,876|buyback|balance|\bpts\b/i);
    await button(page, "Skip").click();
    await phase(page, "summary");
    assert.match(await studio.innerText(), /Demo only.*not awarded/i);
    assert.doesNotMatch(await studio.innerText(), /9876|9,876|buyback|balance|\bpts\b/i);
    assert.deepEqual(await studio.locator("[data-summary-actions] button").allTextContents(), ["Exit", "Open again"]);
    await studio.getByRole("button", { name: "View Card 1" }).first().click();
    const zoom = page.getByRole("dialog", { name: "Card Card 1" });
    assert.match(await zoom.innerText(), /Card 1/);
    assert.doesNotMatch(await zoom.innerText(), /9876|9,876|points|pts|balance/i);
    await button(zoom, "Close").click();
    await button(studio, "Open again").click();
    await phase(page, "pack");
    assert.equal(await page.getByRole("dialog", { name: "Open again?" }).count(), 0);
    await tear(page);
    await phase(page, "reveal");
    await button(page, "Skip").click();
    await phase(page, "summary");
    await button(studio, "Exit").click();
    assert.equal(await page.locator("[data-opening-mode]").count(), 0);
    assert.equal(countRpc(requests, "tcg_open_pack"), 0);
    assert.equal(countRpc(requests, "tcg_buyback_cards"), 0);
    assert.equal(countRpc(requests, "tcg_buyback_fee_percent"), 0);
    assert.equal(requests.some((r) => /tcg_(wallets|vault_items|pack_opens|pull_items)/.test(r.path) && r.method !== "GET"), false);
    assert.equal(await page.evaluate(() => localStorage.getItem("pokbet_demo_points")), "4321");
    const poolQueries = requests.filter((r) => r.path.endsWith("/tcg_pack_pool"));
    assert.equal(poolQueries.length, 3, "the 130-card pool is paged once then cached for the second demo");
    assert.ok(poolQueries.every((r) => r.method === "GET" && r.search.includes("is_excluded=eq.false") && !r.search.includes("buyback_points")));
  } finally { await context.close(); }
});

test("signed-in demo stays separate from the real wallet and the Thai result has only the two demo actions", { timeout: 90000 }, async () => {
  const { context, requests } = await contextFor({ authenticated: true, lang: "th" });
  try {
    const page = await openPage(context);
    await page.getByText("10,000", { exact: true }).first().waitFor({ timeout: 30000 });
    await button(page, "ทดลองฟรี").click();
    await page.getByRole("button", { name: /ทดลองเปิด 1 ซอง/ }).click();
    await tear(page, "th");
    await phase(page, "reveal");
    await button(page, "ข้าม").click();
    await phase(page, "summary");
    const studio = page.locator('[data-opening-mode="demo"]');
    assert.deepEqual(await studio.locator("[data-summary-actions] button").allTextContents(), ["ออก", "เปิดอีกครั้ง"]);
    assert.doesNotMatch(await studio.innerText(), /มูลค่า|ขายคืน|คงเหลือ|พอยต์|9876|9,876/);
    const walletReadsBeforeExit = requests.filter((r) => r.path.endsWith("/tcg_wallets")).length;
    await button(studio, "ออก").click();
    assert.equal(requests.filter((r) => r.path.endsWith("/tcg_wallets")).length, walletReadsBeforeExit, "demo exit must not refresh or mutate the real wallet");
    assert.equal(countRpc(requests, "tcg_open_pack"), 0);
    assert.equal(countRpc(requests, "tcg_buyback_cards"), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("pokbet_demo_points")), "4321");
  } finally { await context.close(); }
});

test("demo waits for tier rates to load and never starts a uniform fallback prematurely", { timeout: 90000 }, async () => {
  const fixture = await contextFor({ delayTier: true });
  try {
    const page = await openPage(fixture.context, { waitForTiers: false });
    await fixture.tierStarted;
    await button(page, "Free demo").click();
    const start = page.getByRole("button", { name: /Try opening 1 pack/ });
    assert.equal(await start.isDisabled(), true);
    assert.equal(await page.getByText("Loading demo rates…").count(), 1);
    assert.equal(await page.locator("[data-opening-mode]").count(), 0);
    fixture.releaseTier();
    await page.getByText("90.00%", { exact: true }).waitFor({ timeout: 30000 });
    assert.equal(await start.isEnabled(), true);
    await start.click();
    await tear(page);
    await phase(page, "reveal");
    assert.equal(countRpc(fixture.requests, "tcg_open_pack"), 0);
  } finally { fixture.releaseTier?.(); await fixture.context.close(); }
});

test("missing or failed tier rates explain the issue and can be retried without affecting paid mode", { timeout: 90000 }, async () => {
  for (const tierFailure of ["error", "empty"]) {
    const fixture = await contextFor({ tierFailure });
    try {
      const page = await openPage(fixture.context, { waitForTiers: false });
      await button(page, "Free demo").click();
      const error = page.getByRole("alert").filter({ hasText: "Could not load demo rates." });
      await error.waitFor({ timeout: 30000 });
      assert.equal(await page.getByRole("button", { name: /Try opening 1 pack/ }).isDisabled(), true);
      await button(page, "Real opening").click();
      assert.equal(await page.getByRole("button", { name: /Buy 1 pack/ }).isEnabled(), true);
      await button(page, "Free demo").click();
      fixture.allowTiers();
      await error.getByRole("button", { name: "Retry" }).click();
      await page.getByText("90.00%", { exact: true }).waitFor({ timeout: 30000 });
      assert.equal(await page.getByRole("button", { name: /Try opening 1 pack/ }).isEnabled(), true);
      assert.equal(countRpc(fixture.requests, "tcg_open_pack"), 0);
      assert.equal(countRpc(fixture.requests, "tcg_buyback_cards"), 0);
    } finally { await fixture.context.close(); }
  }
});

test("a failed demo pool read is recoverable without spending anything", { timeout: 90000 }, async () => {
  const { context, requests } = await contextFor({ failPoolOnce: true });
  try {
    const page = await openPage(context);
    await button(page, "Free demo").click();
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    await tear(page);
    await page.getByText("Something went wrong — tear again").waitFor({ timeout: 30000 });
    assert.equal(await page.locator("[data-opening-mode]").getAttribute("data-opening-phase"), "pack");
    await tear(page);
    await phase(page, "reveal");
    assert.equal(countRpc(requests, "tcg_open_pack"), 0);
    assert.equal(countRpc(requests, "tcg_buyback_cards"), 0);
  } finally { await context.close(); }
});

test("closing a demo during a slow pool read stops the abandoned reveal", { timeout: 90000 }, async () => {
  const fixture = await contextFor({ delayPool: true });
  try {
    const page = await openPage(fixture.context);
    await button(page, "Free demo").click();
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    await tear(page);
    await fixture.poolStarted;
    const studio = page.locator('[data-opening-mode="demo"]');
    await studio.getByRole("button", { name: "close", exact: true }).click();
    await studio.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.documentElement.style.overflow !== "hidden");
    await page.evaluate(() => {
      window.__latePreloads = 0;
      window.Image = new Proxy(window.Image, {
        construct(target, args) { window.__latePreloads += 1; return Reflect.construct(target, args); },
      });
    });
    const lastPage = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith("/tcg_pack_pool") && url.searchParams.get("offset") === "120";
    });
    fixture.releasePool();
    await lastPage;
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__latePreloads), 0, "a closed demo must not start preloading and revealing cards");
    assert.equal(countRpc(fixture.requests, "tcg_open_pack"), 0);
    assert.equal(countRpc(fixture.requests, "tcg_buyback_cards"), 0);
  } finally { fixture.releasePool?.(); await fixture.context.close(); }
});

test("a paused pack can be previewed for free and an empty pool never fabricates rewards", { timeout: 90000 }, async () => {
  const paused = await contextFor({ packStatus: "paused" });
  try {
    const page = await openPage(paused.context);
    assert.equal(await page.getByRole("button", { name: /Buy 1 pack/ }).isDisabled(), true);
    await button(page, "Free demo").click();
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    await tear(page);
    await phase(page, "reveal");
    assert.equal(countRpc(paused.requests, "tcg_open_pack"), 0);
  } finally { await paused.context.close(); }
  const empty = await contextFor({ emptyPool: true });
  try {
    const page = await openPage(empty.context);
    await button(page, "Free demo").click();
    await page.getByRole("button", { name: /Try opening 1 pack/ }).click();
    await tear(page);
    await page.getByText("There are no cards available to preview in this pack.").waitFor({ timeout: 30000 });
    assert.equal(await page.locator("[data-opening-mode]").getAttribute("data-opening-phase"), "pack");
    assert.equal(countRpc(empty.requests, "tcg_open_pack"), 0);
    assert.equal(countRpc(empty.requests, "tcg_buyback_cards"), 0);
  } finally { await empty.context.close(); }
});

test("pool viewer pages all eligible cards, preserves the scroll position and search, and fits after resize", { timeout: 90000 }, async () => {
  const { context, requests } = await contextFor();
  try {
    const page = await openPage(context);
    const poolLink = button(page, "View full card pool");
    await poolLink.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    assert.ok(before > 0);
    await poolLink.click();
    const dialog = page.getByRole("dialog", { name: "Card pool" });
    await dialog.getByText("Showing 130 of 130 cards", { exact: true }).waitFor({ timeout: 30000 });
    assert.equal(await dialog.locator("[data-pool-grid] button").count(), 130);
    assert.equal(await page.evaluate(() => document.body.style.position), "");
    assert.equal(await page.evaluate(() => document.documentElement.style.overflow), "hidden");
    assert.equal(await dialog.evaluate((el) => getComputedStyle(el).backdropFilter), "none");
    assert.equal(await dialog.locator("input").evaluate((el) => getComputedStyle(el).fontSize), "16px");
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 500);
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2, "background should stay locked");
    const grid = dialog.locator("[data-pool-grid]");
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const scrollBeforeZoom = await grid.evaluate((el) => el.scrollTop);
    assert.ok(scrollBeforeZoom > 0);
    const card = dialog.getByRole("button", { name: "View Card 130" });
    const thumb = await card.boundingBox();
    await card.click();
    const enlarged = page.getByRole("dialog", { name: "Card Card 130" });
    const largeImg = enlarged.getByAltText("Card 130").last();
    const large = await largeImg.boundingBox();
    assert.ok(large.width > thumb.width * 2, JSON.stringify({ thumb, large }));
    await page.waitForFunction(() => {
      const image = document.querySelector('[role="dialog"][aria-label="Card Card 130"] img[alt="Card 130"]');
      return image?.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity !== "0";
    }, null, { timeout: 30000 });
    await page.keyboard.press("Escape");
    assert.equal(await dialog.locator("[data-pool-grid]").evaluate((el) => el.scrollTop), scrollBeforeZoom);
    await dialog.getByRole("textbox", { name: "Search" }).fill("Card 12");
    assert.match(await dialog.innerText(), /Showing 11 of 130 cards/);
    await page.setViewportSize({ width: 390, height: 600 });
    await visibleAndUncovered(page, dialog.getByRole("button", { name: "close" }));
    await dialog.getByRole("button", { name: "View Card 12", exact: true }).click();
    await page.getByRole("button", { name: "Back to pool" }).click();
    assert.equal(await dialog.getByRole("textbox", { name: "Search" }).inputValue(), "Card 12");
    await dialog.getByRole("button", { name: "close" }).click();
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2, "closing restores the original position");
    assert.equal(requests.filter((r) => r.path.endsWith("/tcg_pack_pool")).length, 3);
  } finally { await context.close(); }
});

test("pool pagination works when Content-Range is unavailable", { timeout: 90000 }, async () => {
  const fixture = await contextFor({ omitPoolCount: true });
  try {
    const page = await openPage(fixture.context);
    await button(page, "View full card pool").click();
    const dialog = page.getByRole("dialog", { name: "Card pool" });
    await dialog.getByText("Showing 130 of 130 cards", { exact: true }).waitFor({ timeout: 30000 });
    const offsets = fixture.requests.filter((r) => r.path.endsWith("/tcg_pack_pool"))
      .map((r) => Number(new URLSearchParams(r.search).get("offset") || 0));
    assert.deepEqual(offsets, [0, 60, 120, 130], "continue through the empty page rather than stopping at a short capped page");
  } finally { await fixture.context.close(); }
});

test("the pool viewer reports read errors and retries successfully", { timeout: 90000 }, async () => {
  const fixture = await contextFor({ failPoolOnce: true });
  try {
    const page = await openPage(fixture.context);
    await button(page, "View full card pool").click();
    const dialog = page.getByRole("dialog", { name: "Card pool" });
    const error = dialog.getByRole("alert");
    await error.waitFor({ timeout: 30000 });
    assert.match(await error.innerText(), /Could not load the cards/);
    await error.getByRole("button", { name: "Retry" }).click();
    await dialog.getByText("Showing 130 of 130 cards", { exact: true }).waitFor({ timeout: 30000 });
    assert.equal(fixture.requests.filter((r) => r.path.endsWith("/tcg_pack_pool")).length, 4);
  } finally { await fixture.context.close(); }
});

test("demo studio controls and summary remain reachable on a short landscape phone", { timeout: 90000 }, async () => {
  const { context, requests } = await contextFor({ width: 568, height: 320, lang: "th" });
  try {
    const page = await openPage(context);
    await button(page, "ทดลองฟรี").click();
    await page.getByRole("button", { name: /ทดลองเปิด 1 ซอง/ }).click();
    const slider = page.getByRole("slider", { name: "ลากเพื่อเปิดซอง" });
    await visibleAndUncovered(page, slider);
    await tear(page, "th");
    await phase(page, "reveal");
    const reveal = page.locator('[data-opening-mode="demo"]');
    const currentCard = reveal.locator(".reveal-stage button").first();
    await visibleAndUncovered(page, currentCard);
    await button(page, "ข้าม").click();
    await phase(page, "summary");
    const exit = button(reveal, "ออก");
    const again = button(reveal, "เปิดอีกครั้ง");
    await exit.scrollIntoViewIfNeeded();
    await visibleAndUncovered(page, exit);
    await again.scrollIntoViewIfNeeded();
    await visibleAndUncovered(page, again);
    await exit.click();
    assert.equal(countRpc(requests, "tcg_open_pack"), 0);
  } finally { await context.close(); }
});

test("mobile session warning stays visible and clickable at scroll position and after a viewport change", { timeout: 90000 }, async () => {
  const fixture = await contextFor({ authenticated: true, claimStatus: "in_use", delayClaim: true, lang: "th" });
  const { context, claimStarted, releaseClaim } = fixture;
  try {
    const page = await openPage(context);
    await claimStarted;
    await page.evaluate(() => window.scrollTo(0, 650));
    const before = await page.evaluate(() => window.scrollY);
    assert.ok(before > 200);
    releaseClaim();
    const alert = page.getByRole("alertdialog", { name: "บัญชีนี้มีการใช้งานอยู่" });
    await alert.waitFor({ state: "visible", timeout: 30000 });
    const ok = alert.getByRole("button", { name: "ตกลง", exact: true });
    await visibleAndUncovered(page, ok);
    assert.equal(await alert.evaluate((el) => getComputedStyle(el).backdropFilter), "none");
    assert.equal(await alert.locator(".mobile-dialog-panel").evaluate((el) => getComputedStyle(el).animationName), "none");
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).position), "fixed");
    await page.mouse.wheel(0, 450);
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2);
    await page.setViewportSize({ width: 320, height: 300 });
    await visibleAndUncovered(page, alert.locator(".mobile-dialog-panel"));
    await ok.scrollIntoViewIfNeeded();
    await visibleAndUncovered(page, ok);
    await ok.click();
    assert.equal(await alert.count(), 0);
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2);
  } finally { releaseClaim?.(); await context.close(); }
});

test("mobile drawer locks the page, restores its position and unlocks on desktop resize", { timeout: 90000 }, async () => {
  const { context } = await contextFor();
  try {
    const page = await openPage(context);
    await page.evaluate(() => window.scrollTo(0, 650));
    const before = await page.evaluate(() => window.scrollY);
    assert.ok(before > 200);
    await button(page, "menu").click();
    await page.waitForFunction(() => document.documentElement.style.overflow === "hidden");
    const locked = await page.evaluate(() => window.scrollY);
    await page.mouse.move(2, 700);
    await page.mouse.wheel(0, 400);
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - locked) < 2);
    await button(page, "menu").click();
    await page.waitForFunction(() => document.documentElement.style.overflow !== "hidden");
    assert.ok(Math.abs((await page.evaluate(() => window.scrollY)) - before) < 2);
    await button(page, "menu").click();
    await page.waitForFunction(() => document.documentElement.style.overflow === "hidden");
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.waitForFunction(() => document.documentElement.style.overflow !== "hidden");
  } finally { await context.close(); }
});

test("paid opening still requires confirmation, uses the real RPC and offers the original result actions", { timeout: 90000 }, async () => {
  const { context, requests } = await contextFor({ authenticated: true });
  try {
    const page = await openPage(context);
    await page.getByText("10,000", { exact: true }).first().waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: /Buy 1 pack/ }).click();
    const confirmation = page.getByRole("dialog", { name: "Confirm this purchase?" });
    await confirmation.waitFor();
    assert.equal(countRpc(requests, "tcg_open_pack"), 0);
    await confirmation.getByRole("button", { name: "Confirm purchase" }).click();
    assert.equal(await page.locator("[data-opening-mode]").getAttribute("data-opening-mode"), "real");
    assert.equal(countRpc(requests, "tcg_open_pack"), 0);
    await tear(page);
    await phase(page, "reveal");
    assert.equal(countRpc(requests, "tcg_open_pack"), 1);
    await button(page, "Card 1").click();
    assert.match(await page.locator('[data-opening-mode="real"]').innerText(), /9,876/);
    await button(page, "Skip").click();
    await phase(page, "summary");
    const studio = page.locator('[data-opening-mode="real"]');
    assert.match(await studio.innerText(), /Buyback value|Balance/);
    const actions = await studio.locator("[data-summary-actions] button").allTextContents();
    assert.equal(actions.length, 3);
    assert.match(actions[0], /Keep all in vault/);
    assert.match(actions[1], /Sell all back/);
    assert.match(actions[2], /Open again/);
    await button(studio, "Open again").click();
    const again = page.getByRole("dialog", { name: "Open again?" });
    await again.waitFor();
    await again.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await page.evaluate(() => document.documentElement.style.overflow), "hidden", "studio keeps its lock after the nested confirmation closes");
    assert.equal(countRpc(requests, "tcg_open_pack"), 1);
    await button(studio, "Open again").click();
    await again.getByRole("button", { name: "Confirm purchase" }).click();
    await phase(page, "pack");
    await tear(page);
    await phase(page, "reveal");
    assert.equal(countRpc(requests, "tcg_open_pack"), 2);
    assert.equal(countRpc(requests, "tcg_buyback_cards"), 0);
  } finally { await context.close(); }
});

test("paid keep and buyback actions still act on the real opening results", { timeout: 90000 }, async () => {
  for (const action of ["keep", "sell"]) {
    const fixture = await contextFor({ authenticated: true, delayBuyback: action === "sell" });
    try {
      const page = await openPage(fixture.context);
      await page.getByText("10,000", { exact: true }).first().waitFor({ timeout: 30000 });
      await page.getByRole("button", { name: /Buy 1 pack/ }).click();
      await page.getByRole("dialog", { name: "Confirm this purchase?" }).getByRole("button", { name: "Confirm purchase" }).click();
      await tear(page);
      await phase(page, "reveal");
      await button(page, "Skip").click();
      await phase(page, "summary");
      const studio = page.locator('[data-opening-mode="real"]');
      if (action === "keep") {
        await studio.getByRole("button", { name: /Keep all in vault/ }).click();
        await studio.waitFor({ state: "detached", timeout: 30000 });
        assert.equal(countRpc(fixture.requests, "tcg_buyback_cards"), 0);
      } else {
        const sell = studio.getByRole("button", { name: /Sell all back/ });
        await sell.click();
        await fixture.buybackStarted;
        assert.equal(await sell.isDisabled(), true, "a pending buyback cannot be submitted again");
        assert.equal(countRpc(fixture.requests, "tcg_buyback_cards"), 1);
        fixture.releaseBuyback();
        await studio.waitFor({ state: "detached", timeout: 30000 });
        const calls = fixture.requests.filter((r) => r.path.endsWith("/rpc/tcg_buyback_cards"));
        assert.equal(calls.length, 1);
        const body = JSON.parse(calls[0].body);
        assert.deepEqual(body.p_vault_ids, ["vault-1", "vault-2"]);
        assert.ok(body.p_idem);
      }
      assert.equal(countRpc(fixture.requests, "tcg_open_pack"), 1);
    } finally { fixture.releaseBuyback?.(); await fixture.context.close(); }
  }
});

test("footer is compact and two-column on phones, with unchanged desktop geometry", { timeout: 90000 }, async () => {
  const mobileFixture = await contextFor({ width: 320, height: 640, lang: "th" });
  try {
    const page = await openPage(mobileFixture.context);
    const footer = page.locator("footer");
    await footer.scrollIntoViewIfNeeded();
    const mobile = await footer.evaluate((el) => {
      const grid = el.firstElementChild;
      const children = [...grid.children].map((child) => child.getBoundingClientRect());
      return { viewport: innerWidth, document: document.documentElement.scrollWidth, cols: getComputedStyle(grid).gridTemplateColumns, rects: children.map((r) => ({ left: r.left, top: r.top, right: r.right })) };
    });
    assert.ok(mobile.document <= mobile.viewport + 1, JSON.stringify(mobile));
    assert.equal(mobile.rects[1].top, mobile.rects[2].top, "platform and support should share a row");
    assert.ok(mobile.rects[1].right <= mobile.rects[2].left);
    assert.ok(mobile.rects[3].top > mobile.rects[1].top);
    assert.equal(await footer.getByText("แพลตฟอร์ม", { exact: true }).count(), 1);
    assert.equal(await footer.getByText("ช่วยเหลือ", { exact: true }).count(), 1);
  } finally { await mobileFixture.context.close(); }

  const desktopFixture = await contextFor({ width: 1280, height: 800, mobile: false });
  try {
    const page = await openPage(desktopFixture.context);
    const comparison = await page.locator("footer").evaluate((original) => {
      // Reconstruct the pre-change desktop classes in a sibling, then compare
      // actual relative boxes, not just class strings.
      const clone = original.cloneNode(true);
      const grid = clone.children[0];
      grid.className = "mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-4";
      grid.children[0].className = "min-w-0";
      grid.children[0].querySelector("p")?.remove();
      grid.children[1].className = "text-sm";
      grid.children[2].className = "text-sm";
      grid.children[3].className = "min-w-0 text-sm text-white/45";
      for (const heading of [grid.children[1].firstElementChild, grid.children[2].firstElementChild, grid.children[3].firstElementChild]) heading.className = "mb-2 font-semibold text-white/80";
      for (const list of grid.querySelectorAll("ul")) list.className = "space-y-1.5 text-white/45";
      for (const link of grid.querySelectorAll('a:not([target="_blank"])')) link.className = "hover:text-white";
      for (const link of grid.querySelectorAll('a[target="_blank"]')) link.className = "flex items-center gap-1 hover:text-white";
      clone.children[1].className = "border-t border-white/6 py-4 text-center text-xs text-white/30";
      document.body.appendChild(clone);
      const measure = (footer) => {
        const base = footer.getBoundingClientRect();
        return [footer.children[0], ...footer.children[0].children, ...footer.querySelectorAll("li a"), footer.children[1]].map((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return { rect: [rect.left - base.left, rect.top - base.top, rect.width, rect.height], style: [style.color, style.backgroundColor, style.fontSize, style.lineHeight, style.display] };
        });
      };
      const current = measure(original), previous = measure(clone);
      clone.remove();
      return { current, previous };
    });
    assert.equal(comparison.current.length, comparison.previous.length);
    for (let i = 0; i < comparison.current.length; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        assert.ok(Math.abs(comparison.current[i].rect[j] - comparison.previous[i].rect[j]) < 1, JSON.stringify({ index: i, current: comparison.current[i], previous: comparison.previous[i] }));
      }
      assert.deepEqual(comparison.current[i].style, comparison.previous[i].style, `desktop style at element ${i}`);
    }
  } finally { await desktopFixture.context.close(); }
});
