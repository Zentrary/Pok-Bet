import test from "node:test";
import assert from "node:assert/strict";
import {
  BINGO_BALL_LIMIT,
  bingoFirstLine,
  bingoMultiplier,
  generateBingoCard,
  markedCells,
  settleBingo,
  shuffledBalls,
  winningLineCells,
} from "../src/lib/bingo.ts";

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test("a generated card has standard 75-ball columns, 24 unique numbers and a free centre", () => {
  const card = generateBingoCard(seeded(42));
  assert.equal(card.length, 25);
  assert.equal(card[12], 0);
  const numbers = card.filter((n) => n !== 0);
  assert.equal(numbers.length, 24);
  assert.equal(new Set(numbers).size, 24);
  for (let c = 0; c < 5; c++) {
    for (let r = 0; r < 5; r++) {
      if (r === 2 && c === 2) continue;
      const value = card[r * 5 + c];
      assert.ok(value >= c * 15 + 1 && value <= c * 15 + 15, `column ${c} value ${value}`);
    }
  }
});

test("first line detects rows, columns, diagonals and the free centre", () => {
  // Top row 1,16,31,46,61 then the rest of the card is irrelevant.
  const card = Array(25).fill(0).map((_, i) => i + 1);
  card[0] = 1; card[1] = 16; card[2] = 31; card[3] = 46; card[4] = 61;
  const draws = [70, 71, 72, 73, 74, 61, 46, 31, 16, 1];
  assert.equal(bingoFirstLine(card, draws), 10);

  const diagonal = Array(25).fill(0).map((_, i) => i + 1);
  diagonal[0] = 1; diagonal[6] = 17; diagonal[12] = 0; diagonal[18] = 48; diagonal[24] = 63;
  const diagDraws = [1, 17, 48, 63, 9, 8];
  assert.equal(bingoFirstLine(diagonal, diagDraws), 4);

  const none = bingoFirstLine(card, [2, 3, 4, 5, 6]);
  assert.equal(none, 0);
});

test("payout table boundaries and multipliers", () => {
  assert.equal(BINGO_BALL_LIMIT, 40);
  assert.equal(bingoMultiplier(4), 17);
  assert.equal(bingoMultiplier(20), 17);
  assert.equal(bingoMultiplier(21), 5);
  assert.equal(bingoMultiplier(25), 5);
  assert.equal(bingoMultiplier(26), 2);
  assert.equal(bingoMultiplier(30), 2);
  assert.equal(bingoMultiplier(31), 1);
  assert.equal(bingoMultiplier(35), 1);
  assert.equal(bingoMultiplier(36), 0.5);
  assert.equal(bingoMultiplier(40), 0.5);
  assert.equal(bingoMultiplier(0), 0);
  assert.equal(bingoMultiplier(41), 0);
});

test("settlement sums independent cards and handles the half-stake late line", () => {
  const card = Array(25).fill(0).map((_, i) => i + 1);
  card[0] = 1; card[1] = 16; card[2] = 31; card[3] = 46; card[4] = 61;
  const draws = [70, 71, 72, 73, 74, 61, 46, 31, 16, 1];
  const settled = settleBingo([card, card], draws, 100);
  assert.equal(settled.cards.length, 2);
  assert.equal(settled.cards[0].lineBall, 10);
  assert.equal(settled.cards[0].payout, 1700);
  assert.equal(settled.totalStake, 200);
  assert.equal(settled.payout, 3400);
  assert.equal(settled.net, 3200);

  const late = Array(25).fill(0).map((_, i) => i + 1);
  late[0] = 1; late[1] = 16; late[2] = 31; late[3] = 46; late[4] = 61;
  const lateDraws = Array.from({ length: 40 }, (_, i) => (i < 39 ? 70 - i : 1));
  // The last ball completes the row at 40, so the late-line payout is half.
  lateDraws[35] = 61; lateDraws[36] = 46; lateDraws[37] = 31; lateDraws[38] = 16; lateDraws[39] = 1;
  const lateSettled = settleBingo([late], lateDraws, 100);
  assert.equal(lateSettled.cards[0].lineBall, 40);
  assert.equal(lateSettled.cards[0].payout, 50);
});

test("marked cells and winning line highlight follow the reveal count", () => {
  const card = generateBingoCard(seeded(7));
  const draws = shuffledBalls(seeded(8)).slice(0, 40);
  const marked = markedCells(card, draws, 10);
  assert.equal(marked.length, 25);
  assert.equal(marked[12], true);
  const lineBall = bingoFirstLine(card, draws);
  const line = winningLineCells(card, draws, lineBall);
  assert.ok(line.size === 0 || line.size === 5);
});

test("simulated return stays near the published 96% target", () => {
  const rng = seeded(20261203);
  let staked = 0;
  let returned = 0;
  const rounds = 12000;
  for (let i = 0; i < rounds; i++) {
    const card = generateBingoCard(rng);
    const draws = shuffledBalls(rng).slice(0, BINGO_BALL_LIMIT);
    const settled = settleBingo([card], draws, 10);
    staked += 10;
    returned += settled.payout;
  }
  const rtp = returned / staked;
  assert.ok(rtp > 0.9 && rtp < 1.02, `RTP out of range: ${rtp}`);
});