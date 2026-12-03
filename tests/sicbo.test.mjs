import test from "node:test";
import assert from "node:assert/strict";
import { betKey, parseBetKey, settleSicBo, settleSicBoBet } from "../src/lib/sicbo.ts";

test("sic bo bet keys round-trip", () => {
  assert.deepEqual(parseBetKey("total:12"), { type: "total", value: "12" });
  assert.deepEqual(parseBetKey("combo:1-2"), { type: "combo", value: "1-2" });
  assert.deepEqual(parseBetKey("big"), { type: "big" });
  assert.equal(betKey({ type: "single", value: "6" }), "single:6");
});

test("big/small lose on any triple and follow the sum", () => {
  assert.equal(settleSicBoBet({ type: "small", points: 100 }, [1, 2, 3]).won, true);
  assert.equal(settleSicBoBet({ type: "big", points: 100 }, [4, 5, 6]).won, true);
  assert.equal(settleSicBoBet({ type: "small", points: 100 }, [2, 2, 2]).won, false);
  assert.equal(settleSicBoBet({ type: "big", points: 100 }, [6, 6, 6]).won, false);
  assert.equal(settleSicBoBet({ type: "small", points: 100 }, [2, 3, 4]).payout, 200);
});

test("totals, triples, doubles, combos and singles use the published paytable", () => {
  assert.equal(settleSicBoBet({ type: "total", value: "4", points: 10 }, [1, 1, 2]).payout, 610);
  assert.equal(settleSicBoBet({ type: "total", value: "9", points: 10 }, [2, 3, 4]).payout, 70);
  assert.equal(settleSicBoBet({ type: "any_triple", points: 10 }, [3, 3, 3]).payout, 310);
  assert.equal(settleSicBoBet({ type: "triple", value: "5", points: 10 }, [5, 5, 5]).payout, 1810);
  assert.equal(settleSicBoBet({ type: "triple", value: "4", points: 10 }, [5, 5, 5]).won, false);
  assert.equal(settleSicBoBet({ type: "double", value: "2", points: 10 }, [2, 2, 5]).payout, 110);
  assert.equal(settleSicBoBet({ type: "combo", value: "1-6", points: 10 }, [1, 3, 6]).payout, 60);
  assert.equal(settleSicBoBet({ type: "single", value: "4", points: 10 }, [4, 4, 2]).payout, 30);
  assert.equal(settleSicBoBet({ type: "single", value: "4", points: 10 }, [4, 4, 4]).payout, 40);
  assert.equal(settleSicBoBet({ type: "single", value: "4", points: 10 }, [1, 2, 3]).payout, 0);
});

test("multi-bet settlement reports stake, payout and net", () => {
  const result = settleSicBo(
    [
      { type: "big", points: 100 },
      { type: "total", value: "12", points: 10 },
      { type: "single", value: "6", points: 10 },
    ],
    [4, 4, 4],
  );
  assert.equal(result.stake, 120);
  assert.equal(result.payout, 70);
  assert.equal(result.net, -50);
  assert.equal(result.won, false);
});