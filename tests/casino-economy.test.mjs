import test from "node:test";
import assert from "node:assert/strict";
import { casinoChips } from "../src/lib/casino-chips.ts";
import { settleRoulette } from "../src/lib/roulette.ts";
import { settleSicBo } from "../src/lib/sicbo.ts";
import { settleUpDown } from "../src/lib/updown.ts";
import { DEFAULT_POKDENG_ECONOMY, settlePokDeng } from "../src/lib/pokdeng.ts";
import { DEFAULT_VIDEO_POKER_PAYTABLE, settleVideoPoker } from "../src/lib/videopoker.ts";
import { bingoMultiplier } from "../src/lib/bingo.ts";
import { FISH_BY_ID, resolveFishShot } from "../src/lib/fishing.ts";

const STANDARD = [10, 25, 50, 100, 250, 500];
const FINE = [1, 5, 10, 25, 50, 100, 250, 500];

test("chip ladders always expose a legal minimum chip", () => {
  assert.deepEqual(casinoChips(10, 100000, STANDARD, FINE), STANDARD);
  assert.deepEqual(casinoChips(1, 100000, STANDARD, FINE), FINE);
  assert.deepEqual(casinoChips(25, 100000, STANDARD, FINE), [25, 50, 100, 250, 500]);
  assert.deepEqual(casinoChips(30, 100000, STANDARD, FINE), [30, 50, 100, 250, 500]);
  assert.deepEqual(casinoChips(1000, 5000, STANDARD, FINE), [1000]);
});

test("roulette custom payouts drive demo settlement", () => {
  const result = settleRoulette(
    [{ type: "straight", value: "7", points: 10 }],
    7,
    { straight: 40, dozen: 4, even: 3 },
  );
  assert.equal(result.payout, 400);
  assert.equal(result.net, 390);
});

test("sic bo custom total and single-hit payouts drive settlement", () => {
  const total = settleSicBo([{ type: "total", value: "9", points: 10 }], [2, 3, 4], {
    smallBig: 2,
    total4_17: 61,
    total5_16: 31,
    total6_15: 18,
    total7_14: 13,
    total8_13: 9,
    total9_12: 10,
    anyTriple: 31,
    triple: 181,
    double: 11,
    combo: 6,
    single1: 2,
    single2: 5,
    single3: 9,
  });
  assert.equal(total.payout, 100);
  const singles = settleSicBo([{ type: "single", value: "4", points: 10 }], [4, 4, 4], {
    smallBig: 2,
    total4_17: 61,
    total5_16: 31,
    total6_15: 18,
    total7_14: 13,
    total8_13: 9,
    total9_12: 7,
    anyTriple: 31,
    triple: 181,
    double: 11,
    combo: 6,
    single1: 2,
    single2: 5,
    single3: 9,
  });
  assert.equal(singles.payout, 90);
});

test("7 Up 7 Down custom decimal multipliers drive settlement", () => {
  const result = settleUpDown([{ type: "seven", points: 10 }], [3, 4], { down: 2.2, seven: 6.5, up: 2.2 });
  assert.equal(result.payout, 65);
  assert.equal(result.settled[0].multiplier, 6.5);
});

test("pok deng economy honours custom profit, multipliers and true zero", () => {
  const card = (rankIndex, suit) => suit * 13 + rankIndex;
  const player = [card(8, 0), card(4, 1)]; // 4
  const dealer = [card(7, 0), card(2, 1)]; // 0
  const custom = {
    winProfitPercent: 100,
    dealerDrawMax: 4,
    multipliers: { ...DEFAULT_POKDENG_ECONOMY.multipliers, normal: 2 },
  };
  assert.equal(settlePokDeng(player, dealer, 10, custom).profit, 20);

  const zero = {
    winProfitPercent: 0,
    dealerDrawMax: 4,
    multipliers: { ...DEFAULT_POKDENG_ECONOMY.multipliers },
  };
  assert.equal(settlePokDeng(player, dealer, 10, zero).profit, 0);

  const onePoint = settlePokDeng(player, dealer, 1, DEFAULT_POKDENG_ECONOMY);
  assert.equal(onePoint.result, "win");
  assert.equal(onePoint.profit, 1);
  assert.equal(onePoint.payout, 2);
});

test("video poker custom paytable drives settlement", () => {
  const card = (rank, suit) => suit * 13 + (rank - 2);
  const hand = [card(11, 0), card(11, 1), card(4, 2), card(7, 3), card(5, 0)];
  const paytable = { ...DEFAULT_VIDEO_POKER_PAYTABLE, jacks: 5 };
  const result = settleVideoPoker(hand, 10, paytable);
  assert.equal(result.hand.key, "jacks");
  assert.equal(result.payout, 50);
});

test("bingo custom tier boundaries and multipliers drive settlement", () => {
  const paytable = [
    { maxBall: 10, multiplier: 25, key: "t1" },
    { maxBall: 20, multiplier: 5, key: "t2" },
    { maxBall: 30, multiplier: 1, key: "t3" },
    { maxBall: 35, multiplier: 0.5, key: "t4" },
    { maxBall: 40, multiplier: 0, key: "t5" },
  ];
  assert.equal(bingoMultiplier(9, paytable), 25);
  assert.equal(bingoMultiplier(15, paytable), 5);
  assert.equal(bingoMultiplier(33, paytable), 0.5);
  assert.equal(bingoMultiplier(38, paytable), 0);
});

test("fish hunter uses the tuned species multiplier and chance", () => {
  const tuned = { ...FISH_BY_ID.sardine, multiplier: 7, chanceBp: 5000 };
  const hit = resolveFishShot(tuned, 10, () => 0);
  assert.equal(hit.hit, true);
  assert.equal(hit.payout, 70);
  const miss = resolveFishShot(tuned, 10, () => 0.9);
  assert.equal(miss.hit, false);
  assert.equal(miss.payout, 0);
});
test("wheel easing matches CSS endpoints and stays monotonic", async () => {
  const { cubicBezier } = await import("../src/lib/wheel-audio.ts");
  const ease = cubicBezier(0.12, 0.75, 0.06, 1);
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  let previous = 0;
  for (let i = 1; i <= 20; i++) {
    const value = ease(i / 20);
    assert.ok(value >= previous, `easing regressed at ${i}`);
    previous = value;
  }
});

test("spin ticker follows segment crossings and stops exactly once", async () => {
  const { spinTicker } = await import("../src/lib/wheel-audio.ts");
  const realWindow = globalThis.window;
  const realPerformance = globalThis.performance;
  let now = 0;
  let nextId = 1;
  const frames = new Map();
  const timers = new Map();
  globalThis.window = {
    requestAnimationFrame(cb) { const id = nextId++; frames.set(id, cb); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn, ms) { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } });
  try {
    let ticks = 0;
    let stops = 0;
    const stop = spinTicker({
      durationMs: 1000,
      positionAt: (t) => t * 5,
      onTick: () => { ticks += 1; },
      onStop: () => { stops += 1; },
    });
    for (let time = 0; time <= 1000; time += 100) {
      now = time;
      for (const [id, cb] of [...frames]) { frames.delete(id); cb(now); }
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) { timers.delete(id); timer.fn(); }
      }
    }
    assert.equal(ticks, 5);
    assert.equal(stops, 1);
    stop();
  } finally {
    globalThis.window = realWindow;
    Object.defineProperty(globalThis, "performance", { configurable: true, value: realPerformance });
  }
});

test("spin ticker latches the stop before a late animation frame", async () => {
  const { spinTicker } = await import("../src/lib/wheel-audio.ts");
  const realWindow = globalThis.window;
  const realPerformance = globalThis.performance;
  let now = 0;
  let nextId = 1;
  const frames = new Map();
  const timers = new Map();
  globalThis.window = {
    requestAnimationFrame(cb) { const id = nextId++; frames.set(id, cb); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn, ms) { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now } });
  try {
    let ticks = 0;
    let stops = 0;
    spinTicker({
      durationMs: 100,
      positionAt: (t) => t * 10,
      onTick: () => { ticks += 1; },
      onStop: () => { stops += 1; },
    });
    // Fire the stop timer first, then a late frame. The frame must be inert.
    now = 100;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) { timers.delete(id); timer.fn(); }
    }
    for (const [id, cb] of [...frames]) { frames.delete(id); cb(now); }
    assert.equal(stops, 1);
    assert.equal(ticks, 0);
  } finally {
    globalThis.window = realWindow;
    Object.defineProperty(globalThis, "performance", { configurable: true, value: realPerformance });
  }
});
