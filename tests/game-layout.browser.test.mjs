// Browser-level regressions for the result rails and aquarium. Start the app first;
// all Supabase REST/auth calls are intercepted, and every round is played in demo mode.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const baseURL = process.env.TEST_BASE_URL || "http://localhost:3000";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
const enabledGames = ["hilo", "blackjack", "mines"];
const gameConfig = Object.fromEntries(enabledGames.map((name) => [`${name}_enabled`, true]));
let browser;

before(async () => {
  browser = await chromium.launch({ headless: true, executablePath });
});
after(async () => {
  await browser?.close();
});

async function contextFor({ width, height, mobile = true, lang = "en", extremeFish = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: "reduce",
  });
  await context.addInitScript(({ lang, extremeFish }) => {
    localStorage.setItem("pokbet_play_mode", "demo");
    localStorage.setItem("pokbet_demo_points", extremeFish ? "100000" : "10000");
    localStorage.setItem("tcg_lang", lang);
  }, { lang, extremeFish });
  // Do not contact real accounts or settle real rounds, even if the local app has real env settings.
  await context.route(/\/auth\/v1\//, (route) => route.abort());
  await context.route(/\/rest\/v1\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data = [];
    if (path.endsWith("/rpc/tcg_games_public_config")) data = gameConfig;
    if (path.endsWith("/rpc/tcg_casino_public_config")) {
      data = extremeFish
        ? { fish_species: { dragon: { multiplier: 100000, chance_bp: 10000 }, whale: { multiplier: 100000, chance_bp: 10000 } } }
        : {};
    }
    if ((request.headers().accept || "").includes("vnd.pgrst.object+json")) data = data[0] || null;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*", "content-range": "0-0/1" },
      body: request.method() === "HEAD" ? "" : JSON.stringify(data),
    });
  });
  // Use local fallback fonts so these tests don't need a Google Fonts connection.
  await context.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ status: 200, body: "", contentType: "text/css" }));
  return context;
}

const button = (page, name) => page.getByRole("button", { name, exact: true }).first();
const setRandom = (page, value) => page.evaluate((n) => { Math.random = () => n; }, value);

async function waitForDemoAction(page, label, lang = "en") {
  await page.waitForFunction(({ label, tab }) => {
    const selected = document.querySelector('[role="tab"][aria-selected="true"]');
    const action = [...document.querySelectorAll("button")].find((e) => e.textContent.trim() === label);
    return selected?.textContent.includes(tab) && action && !action.disabled;
  }, { label, tab: lang === "th" ? "เดโม่" : "Demo" });
  // Let the mounted game and its independently subscribed demo wallet finish rendering.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function assertResultVisible(page, width) {
  const status = page.locator('[role="status"]').first();
  await status.waitFor({ state: "visible", timeout: 20000 });
  const state = await page.evaluate(() => {
    const rect = (e) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    const displayed = (e) => e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0;
    const bar = document.querySelector(".mobile-play-bar");
    return {
      main: rect(document.querySelector('[role="status"]')),
      summaries: [...document.querySelectorAll("[data-result-summary]")].filter(displayed).map(rect),
      bottom: displayed(bar) ? bar.getBoundingClientRect().top : innerHeight,
      width: innerWidth,
      height: innerHeight,
      documentWidth: document.documentElement.scrollWidth,
    };
  });
  const visible = (r, bottom) => r.top >= 63 && r.bottom <= bottom + 1 && r.left >= 0 && r.right <= width + 1;
  assert.equal(state.width, width, JSON.stringify(state));
  assert.ok(state.documentWidth <= width + 1, JSON.stringify(state));
  assert.ok(visible(state.main, state.bottom) || state.summaries.some((r) => visible(r, state.height)), JSON.stringify(state));
  assert.equal(await status.getAttribute("aria-live"), "polite");
  assert.equal(await status.evaluate((e) => ["absolute", "fixed"].includes(getComputedStyle(e).position)), false);
  return status;
}

test("Hi-Lo shows the dealt card before the loss and never shows HP", { timeout: 45000 }, async () => {
  const context = await contextFor({ width: 320, height: 640 });
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/hilo`, { waitUntil: "domcontentloaded" });
    await waitForDemoAction(page, "Deal first card");
    await setRandom(page, 0.5);
    await button(page, "Deal first card").click();
    await setRandom(page, 0.1);
    await page.getByRole("button", { name: /^Higher/ }).first().click();
    const result = await assertResultVisible(page, 320);
    assert.match(await result.innerText(), /Wrong call!/);
    assert.doesNotMatch(await page.locator("body").innerText(), /\bHP\b/i);
    const positions = await page.evaluate(() => {
      const card = document.querySelector('[class*="outline-red-400"]').getBoundingClientRect();
      const banner = document.querySelector('[role="status"]').getBoundingClientRect();
      return { cardBottom: card.bottom, bannerTop: banner.top };
    });
    assert.ok(positions.cardBottom <= positions.bannerTop + 1, JSON.stringify(positions));
  } finally {
    await context.close();
  }
});

test("Thai Blackjack result stays visible after standing on a short landscape phone", { timeout: 45000 }, async () => {
  const context = await contextFor({ width: 844, height: 390, lang: "th" });
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/blackjack`, { waitUntil: "domcontentloaded" });
    await page.locator('input[inputmode="numeric"]').first().fill("100");
    await waitForDemoAction(page, "แจกไพ่", "th");
    await page.evaluate(() => {
      let seed = 17;
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    });
    await button(page, "แจกไพ่").click();
    await button(page, "หยุด").click();
    const result = await assertResultVisible(page, 844);
    assert.match(await result.innerText(), /พอยต์/);
  } finally {
    await context.close();
  }
});

test("Mines loss is visible beside a low board row on a short phone", { timeout: 45000 }, async () => {
  const context = await contextFor({ width: 568, height: 320 });
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/mines`, { waitUntil: "domcontentloaded" });
    await page.locator('input[inputmode="numeric"]').first().fill("100");
    await waitForDemoAction(page, "Start round");
    await page.evaluate(() => {
      let seed = 1;
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    });
    await button(page, "Start round").click();
    await button(page, "Tile 17").click();
    const result = await assertResultVisible(page, 568);
    assert.match(await result.innerText(), /mine|bust|lost/i);
  } finally {
    await context.close();
  }
});

async function fishPoint(page, fish, mobile) {
  await fish.scrollIntoViewIfNeeded();
  if (mobile) {
    await fish.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const bar = document.querySelector(".mobile-play-bar").getBoundingClientRect();
      scrollBy(0, (r.top + r.bottom) / 2 - (64 + bar.top) / 2);
    });
  }
  return fish.evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (const y of [0.2, 0.4, 0.6, 0.8]) {
      for (const x of [0.2, 0.4, 0.6, 0.8]) {
        const point = { x: r.left + r.width * x, y: r.top + r.height * y };
        if (document.elementFromPoint(point.x, point.y)?.closest("[data-fish]") === el) return point;
      }
    }
    return null;
  });
}

for (const scenario of [
  { width: 320, height: 640, lang: "en", species: "dragon", name: "Sea dragon", mobile: true },
  { width: 390, height: 844, lang: "en", species: "whale", name: "Golden whale", mobile: true },
  { width: 568, height: 320, lang: "th", species: "dragon", name: "พญามังกรน้ำ", mobile: true },
  { width: 1100, height: 768, lang: "th", species: "dragon", name: "พญามังกรน้ำ", mobile: false },
]) {
  test(`Fish Hunter stays stable at max payout: ${scenario.width}×${scenario.height} ${scenario.lang}`, { timeout: 45000 }, async () => {
    const context = await contextFor({ ...scenario, extremeFish: true });
    try {
      const page = await context.newPage();
      await page.goto(`${baseURL}/games/fishing`, { waitUntil: "domcontentloaded" });
      await page.getByText(scenario.lang === "th" ? "แตะปลาเพื่อยิง" : "Tap a fish to fire").waitFor();
      await page.waitForFunction(() => [...document.querySelectorAll("[data-fish]")].some((fish) => !fish.disabled));
      await page.evaluate(() => document.fonts.ready);
      await page.locator('input[inputmode="numeric"]').first().fill("100000");
      await setRandom(page, 0);
      const fish = page.locator(`[data-fish="${scenario.species}"]`).first();
      const point = await fishPoint(page, fish, scenario.mobile);
      assert.ok(point, "target should have an unobstructed clickable area");
      const measure = () => page.evaluate(() => {
        const water = document.querySelector("[data-aquarium-water]").getBoundingClientRect();
        return { top: water.top + scrollY, height: water.height };
      });
      const before = await measure();
      if (scenario.mobile) await page.touchscreen.tap(point.x, point.y);
      else await page.mouse.click(point.x, point.y);
      const result = await assertResultVisible(page, scenario.width);
      assert.match(await result.innerText(), new RegExp(scenario.name));
      assert.match(await result.innerText(), /9,999,900,000/);
      const after = await measure();
      assert.ok(Math.abs(after.top - before.top) < 1 && Math.abs(after.height - before.height) < 1, JSON.stringify({ before, after }));
      assert.equal(await result.evaluate((e) => e.getBoundingClientRect().bottom <= document.querySelector("[data-aquarium-water]").getBoundingClientRect().top + 1), true);
    } finally {
      await context.close();
    }
  });
}
