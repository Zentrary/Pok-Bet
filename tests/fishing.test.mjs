import test from "node:test";
import assert from "node:assert/strict";
import {
  FISH_BY_ID,
  FISH_RTP,
  FISH_SPECIES,
  expectedReturn,
  fishName,
  pickFishSpecies,
  resolveFishShot,
} from "../src/lib/fishing.ts";

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("catalogue covers eight species and every shot is priced to 96% return", () => {
  assert.equal(FISH_SPECIES.length, 8);
  assert.equal(FISH_RTP, 0.96);
  assert.equal(new Set(FISH_SPECIES.map((fish) => fish.id)).size, 8);
  for (const fish of FISH_SPECIES) {
    assert.ok(fish.multiplier >= 2);
    assert.ok(fish.chanceBp > 0 && fish.chanceBp <= 10000);
    assert.equal(expectedReturn(fish), 0.96, `${fish.id} EV`);
    assert.ok(fish.nameTh.length > 0 && fish.nameEn.length > 0);
    assert.ok(fish.weight > 0 && fish.size > 0 && fish.speed > 0);
  }
});

test("the highest rarity is the 100x sea dragon with a 0.96% catch", () => {
  const dragon = FISH_BY_ID.dragon;
  assert.equal(dragon.multiplier, 100);
  assert.equal(dragon.chanceBp, 96);
  assert.equal(dragon.rarity, "legendary");
  assert.equal(FISH_BY_ID.sardine.chanceBp, 4800);
});

test("roll boundary matches the SQL 1..10000 convention", () => {
  const shark = FISH_BY_ID.shark; // chance 384
  assert.equal(resolveFishShot(shark, 10, () => 0).roll, 1);
  assert.equal(resolveFishShot(shark, 10, () => 0).hit, true);
  assert.equal(resolveFishShot(shark, 10, () => 383.5 / 10000).roll, 384);
  assert.equal(resolveFishShot(shark, 10, () => 383.5 / 10000).hit, true);
  assert.equal(resolveFishShot(shark, 10, () => 384.5 / 10000).roll, 385);
  assert.equal(resolveFishShot(shark, 10, () => 384.5 / 10000).hit, false);
  assert.equal(resolveFishShot(shark, 10, () => 0.999999).roll, 10000);
  assert.equal(resolveFishShot(shark, 10, () => 0.999999).hit, false);
});

test("a catch returns stake times multiplier and a miss returns zero", () => {
  const ray = FISH_BY_ID.ray;
  const hit = resolveFishShot(ray, 25, () => 0);
  assert.deepEqual(
    { hit: hit.hit, multiplier: hit.multiplier, payout: hit.payout },
    { hit: true, multiplier: 12, payout: 300 },
  );
  const miss = resolveFishShot(ray, 25, () => 0.99);
  assert.deepEqual(
    { hit: miss.hit, multiplier: miss.multiplier, payout: miss.payout },
    { hit: false, multiplier: 0, payout: 0 },
  );
});

test("the cosmetic spawner can produce every species", () => {
  const seen = new Set();
  const rng = seeded(77);
  for (let i = 0; i < 2000; i++) seen.add(pickFishSpecies(rng).id);
  assert.deepEqual([...seen].sort(), FISH_SPECIES.map((fish) => fish.id).sort());
});

test("simulated return across all species stays near 96%", () => {
  const rng = seeded(20261203);
  for (const fish of FISH_SPECIES) {
    let staked = 0;
    let returned = 0;
    const rounds = 60000;
    for (let i = 0; i < rounds; i++) {
      const result = resolveFishShot(fish, 10, rng);
      staked += 10;
      returned += result.payout;
    }
    const rtp = returned / staked;
    assert.ok(rtp > 0.9 && rtp < 1.02, `${fishName(fish, false)} RTP ${rtp}`);
  }
});
