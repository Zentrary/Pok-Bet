import test from "node:test";
import assert from "node:assert/strict";
import {
  pokDengValue,
  pokDengHand,
  settlePokDeng,
  pokDengDealerDraws,
} from "../src/lib/pokdeng.ts";

// Card helper: suit 0..3, rank index 0=A..12=K.
const card = (rankIndex, suit) => suit * 13 + rankIndex;

test("hand values use the final digit and 9 is strongest", () => {
  assert.equal(pokDengValue([card(0, 0), card(7, 1)]), 9); // A + 8
  assert.equal(pokDengValue([card(9, 0), card(10, 1)]), 0); // 10 + J
  assert.equal(pokDengValue([card(4, 0), card(5, 1)]), 1); // 5 + 6 = 11
});

test("two-card special hands: pok, pair and deng all double winnings", () => {
  assert.equal(pokDengHand([card(0, 0), card(7, 1)]).key, "pok"); // A+8 = 9
  assert.equal(pokDengHand([card(0, 0), card(7, 1)]).multiplier, 2);
  assert.equal(pokDengHand([card(5, 0), card(5, 1)]).key, "pair");
  assert.equal(pokDengHand([card(2, 2), card(7, 2)]).key, "deng");
  assert.equal(pokDengHand([card(1, 0), card(7, 1)]).key, "normal");
});

test("three-card specials are ordered and multiplied", () => {
  assert.equal(pokDengHand([card(4, 0), card(5, 1), card(6, 2)]).key, "straight");
  assert.equal(pokDengHand([card(4, 0), card(5, 1), card(6, 2)]).multiplier, 3);
  assert.equal(pokDengHand([card(2, 0), card(7, 0), card(10, 0)]).key, "flush");
  assert.equal(pokDengHand([card(10, 0), card(11, 1), card(11, 2)]).key, "pictures");
  assert.equal(pokDengHand([card(4, 1), card(5, 1), card(6, 1)]).key, "straightFlush");
  assert.equal(pokDengHand([card(4, 1), card(5, 1), card(6, 1)]).multiplier, 8);
  assert.equal(pokDengHand([card(6, 0), card(6, 1), card(6, 2)]).key, "trips");
  assert.equal(pokDengHand([card(6, 0), card(6, 1), card(6, 2)]).multiplier, 15);
});

test("ace straights work low and high, but not around the corner", () => {
  assert.equal(pokDengHand([card(0, 0), card(1, 1), card(2, 2)]).key, "straight"); // A-2-3
  assert.equal(pokDengHand([card(11, 0), card(12, 1), card(0, 2)]).key, "straight"); // Q-K-A
  assert.equal(pokDengHand([card(12, 0), card(0, 1), card(1, 2)]).key, "normal"); // K-A-2
});

test("settlement pays 3:5 profit times the winner's special multiplier", () => {
  const normal = settlePokDeng([card(8, 0), card(4, 1)], [card(7, 0), card(2, 1)], 100);
  assert.equal(normal.result, "win");
  assert.equal(normal.profit, 60);
  assert.equal(normal.payout, 160);

  const pok = settlePokDeng([card(0, 0), card(7, 1)], [card(8, 0), card(1, 1)], 100);
  assert.equal(pok.player.key, "pok");
  assert.equal(pok.profit, 120);
  assert.equal(pok.payout, 220);

  const tie = settlePokDeng([card(0, 0), card(7, 1)], [card(0, 2), card(7, 3)], 100);
  assert.equal(tie.result, "push");
  assert.equal(tie.payout, 100);

  const lose = settlePokDeng([card(1, 0), card(2, 1)], [card(8, 0), card(7, 1)], 100);
  assert.equal(lose.result, "lose");
  assert.equal(lose.payout, 0);
});

test("dealer draws on 0-4 and stands on 5-9", () => {
  assert.equal(pokDengDealerDraws([card(0, 0), card(2, 1)]), true); // A+3 = 4
  assert.equal(pokDengDealerDraws([card(1, 0), card(2, 1)]), false); // 2+3 = 5
  assert.equal(pokDengDealerDraws([card(9, 0), card(9, 1)]), true); // 0 draws too
});

test("simulated expected return stays below 100% for common strategies", () => {
  const strategies = {
    stand5: (value) => (value <= 4 ? "draw" : "stand"),
    stand6: (value) => (value <= 5 ? "draw" : "stand"),
    alwaysDraw: () => "draw",
    alwaysStand: () => "stand",
  };
  for (const [name, decide] of Object.entries(strategies)) {
    let returned = 0;
    const rounds = 40000;
    for (let n = 0; n < rounds; n++) {
      const deck = Array.from({ length: 52 }, (_, i) => i);
      for (let i = 51; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      const player = [deck[0], deck[2]];
      const dealer = [deck[1], deck[3]];
      let pos = 4;
      const pv = pokDengValue(player);
      const dv = pokDengValue(dealer);
      if (pv < 8 && dv < 8) {
        if (decide(pv) === "draw") player.push(deck[pos++]);
        if (pokDengDealerDraws(dealer)) dealer.push(deck[pos++]);
      }
      returned += settlePokDeng(player, dealer, 5).payout;
    }
    const rtp = returned / (rounds * 5);
    assert.ok(rtp < 0.99, `${name} RTP too high: ${rtp}`);
    assert.ok(rtp > 0.7, `${name} RTP implausibly low: ${rtp}`);
  }
});