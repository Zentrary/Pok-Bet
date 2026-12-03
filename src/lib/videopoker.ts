/**
 * Video Poker — Jacks or Better, five-card draw.
 *
 * Card codes are 0..51: suit = floor(code / 13), rank = code % 13 + 2
 * (2..14, 14 = Ace). The server deals five cards at stake time, the player
 * holds any subset, and one draw replaces the rest. The final hand is paid by
 * the published total-return table below.
 *
 * Paytable: 7/5 Jacks or Better. With standard hold strategy the published
 * table returns roughly 96% over time; no outcome is decided in the browser.
 */

export const VIDEO_POKER_PAYTABLE = [
  { key: "royal", multiplier: 250 },
  { key: "straightFlush", multiplier: 50 },
  { key: "quads", multiplier: 25 },
  { key: "fullHouse", multiplier: 7 },
  { key: "flush", multiplier: 5 },
  { key: "straight", multiplier: 4 },
  { key: "trips", multiplier: 3 },
  { key: "twoPair", multiplier: 2 },
  { key: "jacks", multiplier: 1 },
  { key: "none", multiplier: 0 },
] as const;

export type VideoPokerHandKey = (typeof VIDEO_POKER_PAYTABLE)[number]["key"];

export type VideoPokerPaytable = Record<VideoPokerHandKey, number>;

export const DEFAULT_VIDEO_POKER_PAYTABLE: VideoPokerPaytable = {
  royal: 250,
  straightFlush: 50,
  quads: 25,
  fullHouse: 7,
  flush: 5,
  straight: 4,
  trips: 3,
  twoPair: 2,
  jacks: 1,
  none: 0,
};

export type VideoPokerHand = {
  key: VideoPokerHandKey;
  multiplier: number;
};

export type VideoPokerSettled = {
  hand: VideoPokerHand;
  stake: number;
  payout: number;
  net: number;
};

export function vpRank(code: number) {
  return (code % 13) + 2;
}

export function vpSuit(code: number) {
  return Math.floor(code / 13) % 4;
}

function isStraightRanks(ranks: number[]) {
  const unique = [...new Set(ranks)].sort((a, b) => a - b);
  if (unique.length !== 5) return false;
  if (unique[4] - unique[0] === 4) return true;
  // Wheel: A-2-3-4-5.
  return unique[0] === 2 && unique[1] === 3 && unique[2] === 4 && unique[3] === 5 && unique[4] === 14;
}

/** Evaluate a five-card hand. Higher table entries win over lower ones. */
export function videoPokerHand(
  cards: number[],
  paytable: VideoPokerPaytable = DEFAULT_VIDEO_POKER_PAYTABLE,
): VideoPokerHand {
  if (cards.length !== 5) return { key: "none", multiplier: 0 };
  const ranks = cards.map(vpRank);
  const suits = cards.map(vpSuit);
  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = suits.every((suit) => suit === suits[0]);
  const straight = isStraightRanks(ranks);
  const royal = flush && [10, 11, 12, 13, 14].every((rank) => ranks.includes(rank));

  let key: VideoPokerHandKey = "none";
  if (royal) key = "royal";
  else if (flush && straight) key = "straightFlush";
  else if (groups[0][1] === 4) key = "quads";
  else if (groups[0][1] === 3 && groups[1]?.[1] === 2) key = "fullHouse";
  else if (flush) key = "flush";
  else if (straight) key = "straight";
  else if (groups[0][1] === 3) key = "trips";
  else if (groups[0][1] === 2 && groups[1]?.[1] === 2) key = "twoPair";
  else if (groups[0][1] === 2 && groups[0][0] >= 11) key = "jacks";

  const multiplier = paytable[key] ?? 0;
  return { key, multiplier };
}

export function settleVideoPoker(
  cards: number[],
  stake: number,
  paytable: VideoPokerPaytable = DEFAULT_VIDEO_POKER_PAYTABLE,
): VideoPokerSettled {
  const hand = videoPokerHand(cards, paytable);
  const payout = stake * hand.multiplier;
  return { hand, stake, payout, net: payout - stake };
}

/** Demo draw: replace every card whose index is not held. */
export function drawVideoPoker(deck: number[], hand: number[], holds: number[]) {
  const held = new Set(holds);
  let pos = 5;
  const next = hand.map((code, index) => {
    if (held.has(index)) return code;
    const replacement = deck[pos];
    pos += 1;
    return replacement;
  });
  return { hand: next, pos };
}