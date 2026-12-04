import assert from "node:assert/strict";
import test from "node:test";
import { simulateDemoPulls, type PackDemoTier, type PackPoolCard } from "../src/lib/pack-demo";

const card = (id: string, tier: string, imageStatus = "ready"): PackPoolCard => ({
  id, name: id, local_id: id, rarity: null, rarity_tier: tier,
  image_small: "/small.webp", image_large: "/large.webp", image_status: imageStatus, set_id: "set",
});
const tiers: PackDemoTier[] = [
  { tier: "common", weight: 90, name_th: "คอมมอน", name_en: "Common", color: "#aaaaaa" },
  { tier: "rare", weight: 10, name_th: "แรร์", name_en: "Rare", color: "#0000ff" },
];

test("demo pulls are local display-only cards with unique reveal IDs, never prices or vault IDs", () => {
  const pool = [card("common-1", "common"), card("rare-1", "rare")];
  const pulls = simulateDemoPulls(pool, tiers, 2, 3, 1, () => 0);
  assert.equal(pulls.length, 6);
  assert.equal(new Set(pulls.map((pull) => pull.reveal_id)).size, 6);
  assert.deepEqual(pulls.map((pull) => pull.tier), ["common", "common", "rare", "common", "common", "rare"]);
  for (const pull of pulls) {
    assert.equal(pull.mode, "demo");
    assert.ok(pool.some((item) => item.id === pull.card_id));
    assert.equal("vault_item_id" in pull, false);
    assert.equal("buyback_points" in pull, false);
    assert.equal("market_price_thb" in pull, false);
    assert.equal("balance" in pull, false);
  }
});

test("uses public tier weights, prefers available scans and falls back safely", () => {
  const pool = [card("no-scan", "common", "missing"), card("scan", "common"), card("rare", "rare")];
  assert.equal(simulateDemoPulls(pool, tiers, 1, 1, 0, () => 0)[0].card_id, "scan");
  assert.equal(simulateDemoPulls(pool, tiers, 1, 1, 0, () => 0.99)[0].card_id, "rare");
  // A weighted tier with no eligible card falls back to the actual public pool.
  assert.ok(pool.some((item) => item.id === simulateDemoPulls(pool, [{ ...tiers[0], tier: "secret" }], 1, 1, 0, () => 0)[0].card_id));
  assert.throws(() => simulateDemoPulls(pool, [], 1, 1, 0, () => 0), /rates are unavailable/);
  assert.throws(() => simulateDemoPulls(pool, [{ ...tiers[0], weight: 0 }], 1, 1), /rates are unavailable/);
  assert.deepEqual(simulateDemoPulls([], tiers, 1, 10), []);
});

test("clamps invalid or excessive quantities and still creates distinct cards when sampling duplicates", () => {
  const pool = [card("only", "common")];
  assert.equal(simulateDemoPulls(pool, tiers, 500, 2, 0, () => 0).length, 100);
  assert.equal(simulateDemoPulls(pool, tiers, -10, 0, 0, () => 0).length, 1);
  assert.equal(simulateDemoPulls(pool, tiers, Number.NaN, Number.NaN, 0, () => 0).length, 1);
  const repeated = simulateDemoPulls(pool, tiers, 1, 10, 0, () => 1);
  assert.equal(new Set(repeated.map((pull) => pull.reveal_id)).size, 10);
});
