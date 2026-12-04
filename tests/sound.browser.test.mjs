// Start the development app first. All browser Supabase requests are mocked;
// these tests never execute paid rounds or touch a real wallet.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const baseURL = process.env.TEST_BASE_URL || "http://localhost:3000";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
let browser;

before(async () => { browser = await chromium.launch({ headless: true, executablePath }); });
after(async () => { await browser?.close(); });

async function contextFor({ mobile = false, reduced = true, fishHit = true, authenticated = false } = {}) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 768 },
    deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await context.addInitScript(({ authenticated }) => {
    localStorage.setItem("pokbet_play_mode", authenticated ? "real" : "demo");
    localStorage.setItem("pokbet_demo_points", "10000");
    localStorage.setItem("tcg_lang", "en");
    localStorage.setItem("tcg_sound", "1");
    if (authenticated) {
      // Seed a fake session under whatever Supabase storage key this app uses.
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      let seeded = false;
      Storage.prototype.getItem = function (key) {
        if (!seeded && /^sb-.*-auth-token$/.test(key) && !get.call(this, key)) {
          seeded = true;
          set.call(this, key, JSON.stringify({
            access_token: "fake-token", refresh_token: "fake-refresh", token_type: "bearer",
            expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400,
            user: { id: "22222222-2222-4222-8222-222222222222", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2025-01-01T00:00:00Z" },
          }));
        }
        return get.call(this, key);
      };
    }
    window.__audioAudit = { media: [], violations: [] };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      const record = { src: this.src, result: "pending" };
      window.__audioAudit.media.push(record);
      const result = play.apply(this, args);
      result.then(() => { record.result = "played"; }, (error) => { record.result = error.name; });
      return result;
    };
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__audioAudit.violations.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
    });
  }, { authenticated });
  await context.route(/\/auth\/v1\//, (route) => authenticated
    ? route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ id: "22222222-2222-4222-8222-222222222222" }) })
    : route.abort());
  await context.route(/\/rest\/v1\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data = [];
    if (path.endsWith("/rpc/tcg_games_public_config")) data = { blackjack_enabled: true, mines_enabled: true, wheel_enabled: true };
    if (path.endsWith("/rpc/tcg_casino_public_config")) {
      data = { fish_species: { dragon: { multiplier: 30, chance_bp: fishHit ? 10000 : 1 } } };
    }
    if (path.endsWith("/tcg_profiles")) data = [{ id: "22222222-2222-4222-8222-222222222222", username: "tester", display_name: "Tester", role: "customer", status: "active", locale: "en" }];
    if (path.endsWith("/tcg_wallets")) data = [{ balance_points: 10000 }];
    if (path.endsWith("/rpc/tcg_session_claim")) data = { status: "ok" };
    if (path.endsWith("/rpc/tcg_session_ping")) data = { ok: true, intrusion: null };
    if (path.endsWith("/rpc/tcg_videopoker_start")) data = { round_id: "mock-round", progress: { hand: [9, 22, 1, 16, 32] }, balance: 9900 };
    if (path.endsWith("/rpc/tcg_videopoker_draw")) data = { result: "jacks", payout_points: 100, progress: { hand: [9, 22, 1, 16, 32] }, balance: 10000 };
    if (path.endsWith("/rpc/tcg_pokdeng_deal")) data = {
      round_id: "mock-round", result: "push", payout_points: 100, balance: 10000,
      progress: { player: [0, 7], dealer: [13, 20], result: "push" },
    };
    if (Array.isArray(data) && (request.headers().accept || "").includes("vnd.pgrst.object+json")) data = data[0] || null;
    await route.fulfill({
      status: 200, contentType: "application/json",
      headers: { "access-control-allow-origin": "*", "content-range": "0-0/1" },
      body: request.method() === "HEAD" ? "" : JSON.stringify(data),
    });
  });
  await context.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ status: 200, body: "", contentType: "text/css" }));
  return context;
}

async function waitForDemo(page) {
  await page.waitForFunction(() => {
    const tab = document.querySelector('[role="tab"][aria-selected="true"]');
    return tab?.textContent.includes("Demo") && !!window.__tcgSfx?.effects;
  }, null, { timeout: 30000 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function instrument(page) {
  await page.evaluate(() => {
    window.__sfxCalls = [];
    const effects = window.__tcgSfx.effects;
    for (const name of Object.keys(effects)) {
      const original = effects[name];
      effects[name] = (...args) => {
        window.__sfxCalls.push({ name, args, time: performance.now() });
        return original(...args);
      };
    }
  });
}
const clearCalls = (page) => page.evaluate(() => { window.__sfxCalls = []; });
const calls = (page) => page.evaluate(() => window.__sfxCalls);
const button = (page, name) => page.getByRole("button", { name, exact: true }).first();

for (const mobile of [false, true]) {
  test(`native WebAudio, mute and media unlock work on ${mobile ? "emulated phone" : "desktop"}`, { timeout: 60000 }, async () => {
    const context = await contextFor({ mobile });
    try {
      const page = await context.newPage();
      const sampleRequests = [];
      page.on("request", (request) => { if (request.url().includes("/audio/sfx/")) sampleRequests.push(request.url()); });
      const response = await page.goto(`${baseURL}/games/videopoker`, { waitUntil: "domcontentloaded" });
      assert.match(response.headers()["content-security-policy"], /media-src 'self' data:/);
      await waitForDemo(page);
      await page.locator("h1").first().click(); // real gesture, installs/unlocks WebAudio and the media primer
      await page.waitForFunction(() => window.__tcgSfx.state() === "running", null, { timeout: 15000 });
      await page.waitForFunction(() => window.__audioAudit.media.some((entry) => entry.result === "played"), null, { timeout: 15000 });
      const beforeMute = await page.evaluate(async () => {
        window.__tcgSfx.play("win", true);
        let peak = 0;
        for (let i = 0; i < 12; i++) {
          await new Promise((resolve) => setTimeout(resolve, 25));
          peak = Math.max(peak, window.__tcgSfx.energy());
        }
        return peak;
      });
      assert.ok(beforeMute > 0.001, `expected a real WebAudio signal, got ${beforeMute}`);
      const sound = page.locator("header").getByRole("button", { name: "sound" });
      await sound.click();
      assert.equal(await sound.getAttribute("aria-pressed"), "false");
      const muted = await page.evaluate(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        window.__tcgSfx.play("card");
        let peak = 0;
        for (let i = 0; i < 8; i++) {
          await new Promise((resolve) => setTimeout(resolve, 25));
          peak = Math.max(peak, window.__tcgSfx.energy());
        }
        return peak;
      });
      assert.ok(muted < 0.00001, `mute should also silence notes already playing, got ${muted}`);
      await sound.click();
      assert.equal(await sound.getAttribute("aria-pressed"), "true");
      const afterUnmute = await page.evaluate(async () => {
        window.__tcgSfx.play("card");
        let peak = 0;
        for (let i = 0; i < 6; i++) {
          await new Promise((resolve) => setTimeout(resolve, 15));
          peak = Math.max(peak, window.__tcgSfx.energy());
        }
        return peak;
      });
      assert.ok(afterUnmute > 0.0001, `sound should return after unmuting, got ${afterUnmute}`);
      // A delayed result must be cancelled, not resurrected by a quick unmute.
      await page.waitForTimeout(700);
      await page.evaluate(() => window.__tcgSfx.effects.win(false, 0.4));
      await sound.click();
      await sound.click();
      const stalePeak = await page.evaluate(async () => {
        // The deliberate unmute-confirmation coin has finished by this point.
        await new Promise((resolve) => setTimeout(resolve, 500));
        let peak = 0;
        for (let i = 0; i < 8; i++) {
          await new Promise((resolve) => setTimeout(resolve, 25));
          peak = Math.max(peak, window.__tcgSfx.energy());
        }
        return peak;
      });
      assert.ok(stalePeak < 0.00001, `a cancelled result resumed after unmute: ${stalePeak}`);
      const audit = await page.evaluate(() => window.__audioAudit);
      assert.ok(audit.media.some((entry) => entry.src.startsWith("data:audio/wav") && entry.result === "played"));
      assert.deepEqual(audit.violations.filter((entry) => entry.directive === "media-src"), []);
      assert.deepEqual(sampleRequests, []);
    } finally { await context.close(); }
  });
}

test("sound preference and live mute stay synchronized between browser tabs", { timeout: 60000 }, async () => {
  const context = await contextFor();
  try {
    const first = await context.newPage();
    const second = await context.newPage();
    await first.goto(`${baseURL}/games/videopoker`, { waitUntil: "domcontentloaded" });
    await second.goto(`${baseURL}/games/videopoker`, { waitUntil: "domcontentloaded" });
    await waitForDemo(first);
    await waitForDemo(second);
    const firstSound = first.locator("header").getByRole("button", { name: "sound" });
    const secondSound = second.locator("header").getByRole("button", { name: "sound" });
    await firstSound.click();
    await second.waitForFunction(() => document.querySelector('header button[aria-label="sound"]')?.getAttribute("aria-pressed") === "false");
    assert.equal(await secondSound.getAttribute("aria-pressed"), "false");
    await secondSound.click();
    await first.waitForFunction(() => document.querySelector('header button[aria-label="sound"]')?.getAttribute("aria-pressed") === "true");
    assert.equal(await firstSound.getAttribute("aria-pressed"), "true");
  } finally { await context.close(); }
});

test("video poker plays one card cue before the result, and no deal cue when all cards are held", { timeout: 60000 }, async () => {
  const context = await contextFor();
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/videopoker`, { waitUntil: "domcontentloaded" });
    await waitForDemo(page);
    await button(page, "Deal").waitFor({ state: "visible" });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Deal" && !el.disabled));
    await instrument(page);
    await button(page, "Deal").click();
    await button(page, "Draw cards").waitFor();
    await clearCalls(page);
    await button(page, "Draw cards").click();
    await page.getByRole("status").first().waitFor();
    const first = await calls(page);
    assert.equal(first.filter((entry) => entry.name === "card").length, 1, JSON.stringify(first));
    const result = first.find((entry) => ["win", "lose", "push"].includes(entry.name));
    assert.ok(result, JSON.stringify(first));
    assert.equal(result.args[result.name === "win" ? 1 : 0], 0.15);
    assert.ok(first.findIndex((entry) => entry.name === "card") < first.indexOf(result));

    await button(page, "Change stake").click();
    await button(page, "Deal").click();
    await button(page, "Draw cards").waitFor();
    for (let i = 1; i <= 5; i++) await button(page, `Card ${i}`).click();
    await clearCalls(page);
    await button(page, "Draw cards").click();
    await page.getByRole("status").first().waitFor();
    const held = await calls(page);
    assert.equal(held.filter((entry) => entry.name === "card").length, 0, JSON.stringify(held));
    const heldResult = held.find((entry) => ["win", "lose", "push"].includes(entry.name));
    assert.ok(heldResult, JSON.stringify(held));
    assert.equal(heldResult.args[heldResult.name === "win" ? 1 : 0], 0);
  } finally { await context.close(); }
});

test("mocked real video poker keeps RPC payloads intact and plays a single tie cue", { timeout: 60000 }, async () => {
  const context = await contextFor({ authenticated: true });
  try {
    const page = await context.newPage();
    const requests = [];
    page.on("request", (request) => {
      if (/\/rpc\/tcg_videopoker_(start|draw)$/.test(new URL(request.url()).pathname)) {
        requests.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
      }
    });
    await page.goto(`${baseURL}/games/videopoker`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => {
      const tab = document.querySelector('[role="tab"][aria-selected="true"]');
      return tab?.textContent.includes("Real") && !!window.__tcgSfx?.effects;
    });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Deal" && !el.disabled), null, { timeout: 30000 });
    await instrument(page);
    await button(page, "Deal").click();
    await button(page, "Draw cards").waitFor();
    await clearCalls(page);
    await button(page, "Draw cards").click();
    await page.getByRole("status").first().waitFor();
    const first = await calls(page);
    assert.deepEqual(first.map((entry) => entry.name), ["card", "push"]);
    assert.deepEqual(first[1].args, [0.15]);
    assert.equal(requests[0].body.p_points, 100);
    assert.equal(requests[0].body.p_legal_confirmed, true);
    assert.equal(requests[1].body.p_round_id, "mock-round");
    assert.deepEqual(requests[1].body.p_holds, []);

    await button(page, "Change stake").click();
    await button(page, "Deal").click();
    await button(page, "Draw cards").waitFor();
    for (let i = 1; i <= 5; i++) await button(page, `Card ${i}`).click();
    await clearCalls(page);
    await button(page, "Draw cards").click();
    await page.getByRole("status").first().waitFor();
    const held = await calls(page);
    assert.deepEqual(held.map((entry) => entry.name), ["push"]);
    assert.deepEqual(held[0].args, [0]);
    assert.deepEqual(requests.at(-1).body.p_holds, [0, 1, 2, 3, 4]);
  } finally { await context.close(); }
});

test("mocked real Pok Deng spaces card reveals and a tie even with reduced motion", { timeout: 60000 }, async () => {
  const context = await contextFor({ authenticated: true, reduced: true });
  try {
    const page = await context.newPage();
    let dealBody;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.endsWith("/rpc/tcg_pokdeng_deal")) dealBody = request.postDataJSON();
    });
    await page.goto(`${baseURL}/games/pokdeng`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => {
      const tab = document.querySelector('[role="tab"][aria-selected="true"]');
      return tab?.textContent.includes("Real") && !!window.__tcgSfx?.effects;
    });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Deal" && !el.disabled), null, { timeout: 30000 });
    await instrument(page);
    await button(page, "Deal").click();
    await page.getByRole("status").first().waitFor();
    const events = await calls(page);
    assert.deepEqual(events.map((entry) => entry.name), ["card", "card", "push"], JSON.stringify(events));
    assert.ok(events[1].time - events[0].time >= 130, JSON.stringify(events));
    assert.ok(events[2].time - events[1].time >= 130, JSON.stringify(events));
    assert.equal(dealBody.p_points, 100);
    assert.equal(dealBody.p_legal_confirmed, true);
  } finally { await context.close(); }
});

for (const game of ["sicbo", "updown"]) {
  for (const reduced of [false, true]) {
    test(`${game} uses one dice sound and no wheel ticks (${reduced ? "reduced" : "normal"} motion)`, { timeout: 60000 }, async () => {
      const context = await contextFor({ reduced });
      try {
        const page = await context.newPage();
        await page.goto(`${baseURL}/games/${game}`, { waitUntil: "domcontentloaded" });
        await waitForDemo(page);
        await instrument(page);
        const spot = page.getByRole("button", { name: game === "sicbo" ? /Small 4–10/ : /^Down/ }).first();
        await spot.click();
        await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Roll dice" && !el.disabled));
        await clearCalls(page);
        await button(page, "Roll dice").click();
        await page.waitForFunction(() => window.__sfxCalls.some((entry) => entry.name === "land"), null, { timeout: 10000 });
        const events = await calls(page);
        assert.equal(events.filter((entry) => entry.name === "dice").length, 1, JSON.stringify(events));
        assert.equal(events.filter((entry) => entry.name === "spinTick").length, 0, JSON.stringify(events));
        assert.equal(events.filter((entry) => entry.name === "bet").length, 0, JSON.stringify(events));
        const land = events.find((entry) => entry.name === "land");
        assert.equal(land.args[1], reduced ? (game === "sicbo" ? 0.25 : 0.3) : 0);
      } finally { await context.close(); }
    });
  }
}

test("bingo finishes the card sound before its reduced-motion result", { timeout: 60000 }, async () => {
  const context = await contextFor({ reduced: true });
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/bingo`, { waitUntil: "domcontentloaded" });
    await waitForDemo(page);
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Buy cards & draw" && !el.disabled));
    await instrument(page);
    await button(page, "Buy cards & draw").click();
    await page.getByRole("status").first().waitFor();
    const events = await calls(page);
    assert.equal(events.filter((entry) => entry.name === "card").length, 1, JSON.stringify(events));
    const result = events.find((entry) => ["win", "lose", "push"].includes(entry.name));
    assert.ok(result, JSON.stringify(events));
    assert.equal(result.args[result.name === "win" ? 1 : 0], 0.15);
  } finally { await context.close(); }
});

test("clearing the demo Mines board plays cashout without a simultaneous safe-tile pop", { timeout: 60000 }, async () => {
  const context = await contextFor();
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/mines`, { waitUntil: "domcontentloaded" });
    await waitForDemo(page);
    await button(page, "100").click();
    await button(page, "10").click();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Start round" && !el.disabled));
    // With this fixed shuffle, the mines are tiles 2–11 and the rest are safe.
    await page.evaluate(() => { Math.random = () => 0; });
    await instrument(page);
    await button(page, "Start round").click();
    for (const tile of [1, 12, 13, 14, 15, 16, 17, 18, 19]) await button(page, `Tile ${tile}`).click();
    await clearCalls(page);
    await button(page, "Tile 20").click();
    await page.getByRole("status").first().waitFor();
    assert.deepEqual((await calls(page)).map((entry) => entry.name), ["cashout"]);
  } finally { await context.close(); }
});

for (const game of ["wheel", "roulette"]) {
  test(`${game} starts once and still plays its timed stop before the outcome`, { timeout: 60000 }, async () => {
    const context = await contextFor({ reduced: true });
    try {
      const page = await context.newPage();
      await page.goto(`${baseURL}/games/${game}`, { waitUntil: "domcontentloaded" });
      await waitForDemo(page);
      await instrument(page);
      if (game === "roulette") await button(page, "Red").click();
      const label = game === "wheel" ? "Spin" : "Spin roulette";
      await page.waitForFunction((text) => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === text && !el.disabled), label);
      await clearCalls(page);
      await button(page, label).click();
      await page.waitForFunction(() => window.__sfxCalls.some((entry) => entry.name === "land"), null, { timeout: 10000 });
      const events = await calls(page);
      assert.equal(events.filter((entry) => entry.name === "bet").length, 1, JSON.stringify(events));
      assert.equal(events.filter((entry) => entry.name === "spinStart").length, 0, JSON.stringify(events));
      assert.equal(events.filter((entry) => entry.name === "wheelStop").length, 1, JSON.stringify(events));
      assert.ok(events.findIndex((entry) => entry.name === "wheelStop") < events.findIndex((entry) => entry.name === "land"));
      if (game === "wheel") assert.ok(events.some((entry) => entry.name === "spinTick"), JSON.stringify(events));
    } finally { await context.close(); }
  });
}

for (const hit of [true, false]) {
  test(`fish ${hit ? "catch" : "miss"} separates the shot, impact and result sounds`, { timeout: 60000 }, async () => {
    const context = await contextFor({ reduced: true, fishHit: hit });
    try {
      const page = await context.newPage();
      await page.goto(`${baseURL}/games/fishing`, { waitUntil: "domcontentloaded" });
      await waitForDemo(page);
      const fish = page.locator('[data-fish="dragon"]').first();
      await fish.waitFor({ state: "visible" });
      await page.waitForFunction(() => [...document.querySelectorAll('[data-fish="dragon"]')].some((el) => !el.disabled));
      await instrument(page);
      await fish.evaluate((el) => el.click());
      await page.waitForFunction(() => window.__sfxCalls.some((entry) => entry.name === "win" || entry.name === "lose"), null, { timeout: 10000 });
      const events = await calls(page);
      assert.deepEqual(events.map((entry) => entry.name), hit ? ["shot", "catch", "win"] : ["shot", "splash", "lose"]);
      assert.ok(events[1].time - events[0].time >= 180, JSON.stringify(events));
      assert.equal(events[2].args[hit ? 1 : 0], hit ? 0.3 : 0.36);
    } finally { await context.close(); }
  });
}

test("leaving Fish Hunter before impact does not play its result on the next page", { timeout: 60000 }, async () => {
  const context = await contextFor({ reduced: false });
  try {
    const page = await context.newPage();
    // Warm the destination so a first-time development compilation cannot keep
    // the fish page mounted past the impact before the client route is ready.
    await page.goto(`${baseURL}/games`, { waitUntil: "domcontentloaded" });
    await page.goto(`${baseURL}/games/fishing`, { waitUntil: "domcontentloaded" });
    await waitForDemo(page);
    const fish = page.locator('[data-fish="dragon"]').first();
    await fish.waitFor({ state: "visible" });
    await page.waitForFunction(() => [...document.querySelectorAll('[data-fish="dragon"]')].some((el) => !el.disabled));
    await instrument(page);
    await fish.evaluate((el) => el.click());
    await page.locator("header").getByRole("link", { name: "Games", exact: true }).click();
    await page.waitForURL(/\/games\/?$/);
    await page.waitForTimeout(700);
    assert.deepEqual((await calls(page)).map((entry) => entry.name), ["shot"]);
  } finally { await context.close(); }
});

test("standing in blackjack does not play a card until the dealer reveals one", { timeout: 60000 }, async () => {
  const context = await contextFor();
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/games/blackjack`, { waitUntil: "domcontentloaded" });
    await waitForDemo(page);
    await button(page, "100").click();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Deal" && !el.disabled));
    await page.evaluate(() => {
      let seed = 17;
      Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    });
    await instrument(page);
    await button(page, "Deal").click();
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((el) => el.textContent.trim() === "Stand" && !el.disabled), null, { timeout: 10000 });
    await clearCalls(page);
    await button(page, "Stand").click();
    await page.waitForTimeout(300);
    assert.equal((await calls(page)).filter((entry) => entry.name === "card").length, 0);
    await page.waitForFunction(() => window.__sfxCalls.some((entry) => entry.name === "card"), null, { timeout: 3000 });
  } finally { await context.close(); }
});
