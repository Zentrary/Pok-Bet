import test from "node:test";
import assert from "node:assert/strict";
import { games } from "../src/lib/games.ts";
import { gameGuide } from "../src/lib/game-guide.ts";

test("the player handbook includes every catalogue game and its matching route", () => {
  const byId = new Map(gameGuide.map((entry) => [entry.id, entry]));
  for (const game of games) {
    const guideEntry = byId.get(game.id);
    assert.ok(guideEntry, `missing guide entry for ${game.id}`);
    assert.equal(guideEntry.href, game.href, `wrong route for ${game.id}`);
  }
  assert.equal(byId.get("lootbox")?.href, "/games/lootbox");
  assert.equal(new Set(gameGuide.map((entry) => entry.id)).size, gameGuide.length, "guide IDs should be unique");
});

test("every handbook entry has short Thai and English instructions", () => {
  for (const entry of gameGuide) {
    assert.ok(entry.summary[0].length > 0 && entry.summary[1].length > 0, `${entry.id}: summary`);
    assert.ok(entry.steps[0].length > 0 && entry.steps[1].length > 0, `${entry.id}: steps`);
    assert.ok(entry.note[0].length > 0 && entry.note[1].length > 0, `${entry.id}: note`);
  }
});
