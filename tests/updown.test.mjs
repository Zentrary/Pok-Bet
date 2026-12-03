import test from "node:test";
import assert from "node:assert/strict";
import {
  diceSum,
  outcomeForSum,
  settleUpDown,
  settleUpDownBet,
  UPDOWN_RETURN_TENTHS,
} from "../src/lib/updown.ts";

test("two-dice sums map to down, seven and up", () => {
  assert.equal(diceSum([1, 1]), 2);
  assert.equal(outcomeForSum(2), "down");
  assert.equal(outcomeForSum(6), "down");
  assert.equal(outcomeForSum(7), "seven");
  assert.equal(outcomeForSum(8), "up");
  assert.equal(outcomeForSum(12), "up");
});

test("down and up pay 2.3x total return, seven pays 5.7x", () => {
  const down = settleUpDownBet({ type: "down", points: 100 }, [2, 3]);
  assert.equal(down.won, true);
  assert.equal(down.payout, 230);
  assert.equal(down.multiplier, 2.3);

  const up = settleUpDownBet({ type: "up", points: 100 }, [6, 6]);
  assert.equal(up.won, true);
  assert.equal(up.payout, 230);

  const seven = settleUpDownBet({ type: "seven", points: 100 }, [3, 4]);
  assert.equal(seven.won, true);
  assert.equal(seven.payout, 570);
  assert.equal(seven.multiplier, 5.7);

  assert.equal(settleUpDownBet({ type: "down", points: 100 }, [3, 4]).won, false);
  assert.equal(settleUpDownBet({ type: "up", points: 100 }, [3, 4]).won, false);
  assert.equal(settleUpDownBet({ type: "seven", points: 100 }, [6, 6]).won, false);
});

test("multi-outcome settlement reports stake, payout and net", () => {
  const result = settleUpDown(
    [
      { type: "down", points: 100 },
      { type: "up", points: 100 },
      { type: "seven", points: 100 },
    ],
    [3, 4],
  );
  assert.equal(result.stake, 300);
  assert.equal(result.payout, 570);
  assert.equal(result.net, 270);
  assert.equal(result.won, true);
  assert.equal(result.outcome, "seven");
});

test("published payout table keeps a positive house edge", () => {
  assert.equal(UPDOWN_RETURN_TENTHS.down, 23);
  assert.equal(UPDOWN_RETURN_TENTHS.up, 23);
  assert.equal(UPDOWN_RETURN_TENTHS.seven, 57);
  assert.ok((2.3 * 15) / 36 < 1);
  assert.ok((5.7 * 6) / 36 < 1);
});