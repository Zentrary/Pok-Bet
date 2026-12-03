import test from "node:test";
import assert from "node:assert/strict";
import {
  VIDEO_POKER_PAYTABLE,
  videoPokerHand,
  settleVideoPoker,
  drawVideoPoker,
} from "../src/lib/videopoker.ts";

// code = suit * 13 + (rank - 2), suits 0=♠ 1=♥ 2=♦ 3=♣
const card = (rank, suit) => suit * 13 + (rank - 2);

const hand = (entries) => entries.map(([rank, suit]) => card(rank, suit));

test("published paytable is ordered from royal flush to jacks or better", () => {
  const keys = VIDEO_POKER_PAYTABLE.map((row) => row.key);
  assert.deepEqual(keys, ["royal", "straightFlush", "quads", "fullHouse", "flush", "straight", "trips", "twoPair", "jacks", "none"]);
  assert.equal(VIDEO_POKER_PAYTABLE[0].multiplier, 250);
  assert.equal(VIDEO_POKER_PAYTABLE.at(-1).multiplier, 0);
});

test("royal flush and straight flush are recognized", () => {
  const royal = videoPokerHand(hand([[10, 0], [11, 0], [12, 0], [13, 0], [14, 0]]));
  assert.equal(royal.key, "royal");
  assert.equal(royal.multiplier, 250);
  const steel = videoPokerHand(hand([[5, 1], [6, 1], [7, 1], [8, 1], [9, 1]]));
  assert.equal(steel.key, "straightFlush");
  assert.equal(steel.multiplier, 50);
});

test("quads, full house, flush, straight and wheel are recognized", () => {
  assert.equal(videoPokerHand(hand([[9, 0], [9, 1], [9, 2], [9, 3], [4, 0]])).key, "quads");
  assert.equal(videoPokerHand(hand([[7, 0], [7, 1], [7, 2], [4, 3], [4, 0]])).key, "fullHouse");
  assert.equal(videoPokerHand(hand([[2, 2], [5, 2], [8, 2], [11, 2], [13, 2]])).key, "flush");
  assert.equal(videoPokerHand(hand([[6, 0], [7, 1], [8, 2], [9, 3], [10, 0]])).key, "straight");
  assert.equal(videoPokerHand(hand([[14, 0], [2, 1], [3, 2], [4, 3], [5, 0]])).key, "straight");
});

test("trips, two pair, jacks-or-better and low pairs are separated", () => {
  assert.equal(videoPokerHand(hand([[8, 0], [8, 1], [8, 2], [3, 3], [5, 0]])).key, "trips");
  assert.equal(videoPokerHand(hand([[8, 0], [8, 1], [4, 2], [4, 3], [5, 0]])).key, "twoPair");
  assert.equal(videoPokerHand(hand([[11, 0], [11, 1], [4, 2], [7, 3], [5, 0]])).key, "jacks");
  assert.equal(videoPokerHand(hand([[10, 0], [10, 1], [4, 2], [7, 3], [5, 0]])).key, "none");
  assert.equal(videoPokerHand(hand([[2, 0], [2, 1], [4, 2], [7, 3], [5, 0]])).key, "none");
});

test("settlement pays total return and reports net", () => {
  const win = settleVideoPoker(hand([[11, 0], [11, 1], [4, 2], [7, 3], [5, 0]]), 100);
  assert.equal(win.hand.key, "jacks");
  assert.equal(win.payout, 100);
  assert.equal(win.net, 0);
  const two = settleVideoPoker(hand([[8, 0], [8, 1], [4, 2], [4, 3], [5, 0]]), 100);
  assert.equal(two.payout, 200);
  assert.equal(two.net, 100);
  const lose = settleVideoPoker(hand([[2, 0], [5, 1], [8, 2], [11, 3], [13, 0]]), 100);
  assert.equal(lose.payout, 0);
  assert.equal(lose.net, -100);
});

test("draw replaces only unheld cards and preserves positions", () => {
  const deck = [card(2, 0), card(3, 0), card(4, 0), card(5, 0), card(6, 0), card(7, 1), card(8, 1), card(9, 1)];
  const original = deck.slice(0, 5);
  const { hand: next, pos } = drawVideoPoker(deck, original, [0, 2, 4]);
  assert.deepEqual(next, [deck[0], deck[5], deck[2], deck[6], deck[4]]);
  assert.equal(pos, 7);
});