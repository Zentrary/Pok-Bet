/**
 * Pok Deng (ป๊อกเด้ง) — two-card Thai showdown with an optional third card.
 *
 * Card codes are 0..51: suit = floor(code / 13) (0..3), rank index = code % 13
 * (0 = Ace, 1 = 2 … 12 = King). Hand value is the last digit of the pip sum;
 * 9 is the strongest normal total.
 *
 * Economy: a normal win pays 3:5 profit on the stake (1.6x total return).
 * Special hands multiply that profit. A 1,000,000-hand simulation across common
 * draw strategies put this table at roughly 95–96% expected return with ties
 * pushing and the dealer drawing on 0–4 / standing on 5–9. Stakes use 5-point
 * units so every payout is an exact integer.
 */

export const POKDENG_STAKE_UNIT = 5;
export const POKDENG_WIN_NUM = 3; // normal profit = stake * 3 / 5 = 0.6x stake
export const POKDENG_WIN_DEN = 5;
export const POKDENG_MULTIPLIERS = {
  normal: 1,
  pok: 2,
  pair: 2,
  deng: 2,
  straight: 3,
  flush: 3,
  pictures: 3,
  straightFlush: 8,
  trips: 15,
} as const;

export type PokDengMultipliers = Record<PokDengHandKey, number>;

export type PokDengEconomy = {
  /** Normal win profit as a percentage of the stake (60 = 0.6× profit). */
  winProfitPercent: number;
  multipliers: PokDengMultipliers;
  /** Dealer draws while the two-card value is at or below this number. */
  dealerDrawMax: number;
};

export const DEFAULT_POKDENG_ECONOMY: PokDengEconomy = {
  winProfitPercent: 60,
  multipliers: { ...POKDENG_MULTIPLIERS },
  dealerDrawMax: 4,
};

export const POKDENG_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export const POKDENG_SUITS = ["♠", "♥", "♦", "♣"] as const;

export type PokDengCards = number[];
export type PokDengResult = "win" | "lose" | "push";
export type PokDengHandKey =
  | "normal"
  | "pok"
  | "pair"
  | "deng"
  | "straight"
  | "flush"
  | "pictures"
  | "straightFlush"
  | "trips";

export type PokDengHand = {
  cards: PokDengCards;
  value: number;
  multiplier: number;
  key: PokDengHandKey;
};

export type PokDengSettled = {
  result: PokDengResult;
  stake: number;
  payout: number;
  profit: number;
  player: PokDengHand;
  dealer: PokDengHand;
};

export function pokDengRankIndex(code: number) {
  return ((code % 13) + 13) % 13;
}

export function pokDengRank(code: number) {
  return pokDengRankIndex(code) + 1;
}

export function pokDengSuit(code: number) {
  return Math.floor(code / 13) % 4;
}

/** Ace = 1, 2..9 = face value, 10/J/Q/K = 0. */
export function pokDengCardValue(code: number) {
  const rank = pokDengRank(code);
  return rank >= 10 ? 0 : rank;
}

export function pokDengValue(cards: PokDengCards) {
  return cards.reduce((sum, code) => sum + pokDengCardValue(code), 0) % 10;
}

function isStraightRanks(ranks: number[]) {
  const unique = [...new Set(ranks)].sort((a, b) => a - b);
  if (unique.length !== 3) return false;
  if (unique[2] - unique[0] === 2) return true;
  // Ace may sit above the King: Q-K-A.
  const high = unique.map((rank) => (rank === 1 ? 14 : rank)).sort((a, b) => a - b);
  return high[2] - high[0] === 2 && new Set(high).size === 3;
}

export function pokDengHand(
  cards: PokDengCards,
  multipliers: PokDengMultipliers = DEFAULT_POKDENG_ECONOMY.multipliers,
): PokDengHand {
  const value = pokDengValue(cards);
  const ranks = cards.map(pokDengRank);
  const suits = cards.map(pokDengSuit);
  let key: PokDengHandKey = "normal";
  let multiplier: number = multipliers.normal;

  if (cards.length === 2) {
    if (ranks[0] === ranks[1]) {
      key = "pair";
      multiplier = multipliers.pair;
    } else if (suits[0] === suits[1]) {
      key = "deng";
      multiplier = multipliers.deng;
    } else if (value === 8 || value === 9) {
      key = "pok";
      multiplier = multipliers.pok;
    }
  } else if (cards.length === 3) {
    const counts = new Map<number, number>();
    for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
    const trips = [...counts.values()].some((count) => count === 3);
    const flush = suits.every((suit) => suit === suits[0]);
    const straight = isStraightRanks(ranks);
    const pictures = ranks.every((rank) => rank >= 11);

    if (trips) {
      key = "trips";
      multiplier = multipliers.trips;
    } else if (straight && flush) {
      key = "straightFlush";
      multiplier = multipliers.straightFlush;
    } else if (straight) {
      key = "straight";
      multiplier = multipliers.straight;
    } else if (flush) {
      key = "flush";
      multiplier = multipliers.flush;
    } else if (pictures) {
      key = "pictures";
      multiplier = multipliers.pictures;
    }
  }

  return { cards: [...cards], value, multiplier, key };
}

/** Settle one hand. Ties return the stake; losses return zero. */
export function settlePokDeng(
  playerCards: PokDengCards,
  dealerCards: PokDengCards,
  stake: number,
  economy: PokDengEconomy = DEFAULT_POKDENG_ECONOMY,
): PokDengSettled {
  const player = pokDengHand(playerCards, economy.multipliers);
  const dealer = pokDengHand(dealerCards, economy.multipliers);
  const result: PokDengResult = player.value > dealer.value ? "win" : player.value < dealer.value ? "lose" : "push";
  // Keep tiny 1-point wins meaningful: a winning hand always earns at least 1 point of profit.
  const rawProfit = Math.floor((stake * economy.winProfitPercent * player.multiplier) / 100);
  const profit =
    result === "win"
      ? economy.winProfitPercent > 0 && player.multiplier > 0
        ? Math.max(1, rawProfit)
        : 0
      : 0;
  const payout = result === "win" ? stake + profit : result === "push" ? stake : 0;
  return { result, stake, payout, profit, player, dealer };
}

/** Standard dealer tableau used by both the server and the demo. */
export function pokDengDealerDraws(
  dealerCards: PokDengCards,
  dealerDrawMax: number = DEFAULT_POKDENG_ECONOMY.dealerDrawMax,
) {
  return pokDengValue(dealerCards) <= dealerDrawMax;
}