import test from "node:test";
import assert from "node:assert/strict";
import {
  betKey,
  numberColor,
  parseBetKey,
  settleRoulette,
  settleRouletteBet,
} from "../src/lib/roulette.ts";

test("roulette colours and board keys follow the European layout", () => {
  assert.equal(numberColor(0), "green");
  assert.equal(numberColor(1), "red");
  assert.equal(numberColor(2), "black");
  assert.equal(numberColor(36), "red");
  assert.deepEqual(parseBetKey("straight:17"), { type: "straight", value: "17" });
  assert.deepEqual(parseBetKey("red"), { type: "red" });
  assert.equal(betKey({ type: "straight", value: "17" }), "straight:17");
  assert.equal(betKey({ type: "dozen2" }), "dozen2");
});

test("straight, even-money and dozen payouts include the returned stake", () => {
  const straight = settleRouletteBet({ type: "straight", value: "17", points: 25 }, 17);
  assert.equal(straight.won, true);
  assert.equal(straight.payout, 900);

  const red = settleRouletteBet({ type: "red", points: 50 }, 1);
  assert.equal(red.won, true);
  assert.equal(red.payout, 100);

  const dozen = settleRouletteBet({ type: "dozen2", points: 50 }, 13);
  assert.equal(dozen.won, true);
  assert.equal(dozen.payout, 150);

  const miss = settleRouletteBet({ type: "black", points: 50 }, 1);
  assert.equal(miss.won, false);
  assert.equal(miss.payout, 0);
});

test("zero only pays a straight-up zero and loses even-money bets", () => {
  const zero = settleRouletteBet({ type: "straight", value: "0", points: 10 }, 0);
  assert.equal(zero.won, true);
  assert.equal(zero.payout, 360);
  for (const type of ["red", "black", "odd", "even", "low", "high", "dozen1", "column1"]) {
    assert.equal(settleRouletteBet({ type, points: 10 }, 0).won, false, type);
  }
});

test("multi-bet settlement reports total stake, payout and net", () => {
  const result = settleRoulette(
    [
      { type: "red", points: 100 },
      { type: "straight", value: "7", points: 10 },
      { type: "black", points: 100 },
    ],
    7,
  );
  assert.equal(result.stake, 210);
  assert.equal(result.payout, 560);
  assert.equal(result.net, 350);
  assert.equal(result.won, true);
});