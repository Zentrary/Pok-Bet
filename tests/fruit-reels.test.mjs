import test from "node:test";
import assert from "node:assert/strict";
import {
  FRUIT_BY_ID,
  FRUIT_LINES,
  FRUIT_RTP,
  FRUIT_SYMBOLS,
  fruitCell,
  fruitLineCells,
  fruitLinePoints,
} from "../src/lib/fruit-reels.ts";

const ids = FRUIT_SYMBOLS.map((symbol) => symbol.id);
const weights = {
  orange: 18,
  pear: 17,
  watermelon: 15,
  bar: 2,
  coconut: 13,
  seven: 8,
  bell: 11,
  cherry: 15,
};

/** Same left-to-right rule as tcg_fruit_eval; tests a deterministic line, not a random one. */
function lineMultiplier(line) {
  const [a, b, c] = line;
  if (a === "bar" && b === "bar" && c === "bar") return FRUIT_BY_ID.bar.pay3;

  let base = null;
  let count = 0;
  for (const symbol of line) {
    if (base === null && symbol !== "bar") base = symbol;
    if (base === null) count += 1;
    else if (symbol === base || symbol === "bar") count += 1;
    else break;
  }
  if (!base) return 0;
  const pay = FRUIT_BY_ID[base];
  if (base === "cherry") {
    if (count === 1) return pay.pay1;
    if (count === 2) return pay.pay2;
    return pay.pay3;
  }
  return count === 3 ? pay.pay3 : 0;
}

test("line geometry covers all three rows and the winning prefix", () => {
  assert.equal(FRUIT_LINES.length, 5);
  assert.deepEqual(FRUIT_LINES.map((line) => line.rows), [
    [1, 1, 1],
    [0, 0, 0],
    [2, 2, 2],
    [0, 1, 2],
    [2, 1, 0],
  ]);
  assert.deepEqual(fruitLineCells({ line: 4, count: 2 }), ["0-0", "1-1"]);
  assert.equal(fruitLinePoints(0), "50,105 150,105 250,105");
  const grid = ["orange", "pear", "watermelon", "bar", "seven", "bell", "cherry", "coconut", "orange"];
  assert.equal(fruitCell(grid, 2, 1), "coconut");
});

test("wild and cherry rules match the server examples", () => {
  assert.equal(lineMultiplier(["bar", "bar", "bar"]), 100);
  assert.equal(lineMultiplier(["orange", "orange", "bar"]), 9);
  assert.equal(lineMultiplier(["bar", "bar", "orange"]), 9);
  assert.equal(lineMultiplier(["bar", "orange", "pear"]), 0);
  assert.equal(lineMultiplier(["cherry", "orange", "bar"]), 2);
  assert.equal(lineMultiplier(["cherry", "cherry", "bar"]), 28);
  assert.equal(lineMultiplier(["cherry", "cherry", "orange"]), 7);
});

test("exact per-line RTP is 96.07399% for the published paytable/weights", () => {
  const totalWeight = Object.values(weights).reduce((sum, value) => sum + value, 0);
  let rtp = 0;
  let hitRate = 0;
  for (const a of ids) {
    for (const b of ids) {
      for (const c of ids) {
        const probability = (weights[a] * weights[b] * weights[c]) / totalWeight ** 3;
        const win = lineMultiplier([a, b, c]);
        rtp += probability * win;
        if (win > 0) hitRate += probability;
      }
    }
  }
  assert.ok(Math.abs(rtp - 0.9607399368648224) < 1e-12, `unexpected RTP ${rtp}`);
  assert.ok(Math.abs(FRUIT_RTP / 100 - rtp) < 0.00005, `metadata RTP ${FRUIT_RTP} drifted`);
  assert.ok(Math.abs(hitRate - 0.18174706971768506) < 1e-12, `unexpected hit rate ${hitRate}`);
});

test("server paytable values used by the UI are the tuned values", () => {
  assert.deepEqual(
    Object.fromEntries(FRUIT_SYMBOLS.map((symbol) => [symbol.id, [symbol.pay1 ?? 0, symbol.pay2 ?? 0, symbol.pay3]])),
    {
      orange: [0, 0, 9],
      pear: [0, 0, 12],
      watermelon: [0, 0, 14],
      bar: [0, 0, 100],
      coconut: [0, 0, 19],
      seven: [0, 0, 48],
      bell: [0, 0, 24],
      cherry: [2, 7, 28],
    },
  );
});