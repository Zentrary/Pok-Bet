/**
 * Bingo 75 — buy up to four cards and draw 40 balls.
 *
 * Each card is a standard 5x5: B 1-15, I 16-30, N 31-45, G 46-60, O 61-75,
 * with a free centre. A card scores when any row, column or diagonal is fully
 * marked. The payout depends on how many balls the first line needed:
 *
 *   1-20 balls  17x total return
 *   21-25        5x
 *   26-30        2x
 *   31-35        1x (stake back)
 *   36-40        0.5x
 *   no line      0
 *
 * A 200,000-card simulation of the first-line distribution puts this table at
 * about 96% expected return. Every card is independent and uses the same
 * server-drawn ball sequence.
 */

export const BINGO_BALL_LIMIT = 40;
export const BINGO_MAX_CARDS = 4;
export const BINGO_STAKE_UNIT = 2;
export type BingoPaytableRow = {
  maxBall: number;
  multiplier: number;
  key: string;
};

export const BINGO_PAYTABLE: readonly BingoPaytableRow[] = [
  { maxBall: 20, multiplier: 17, key: "lightning" },
  { maxBall: 25, multiplier: 5, key: "fast" },
  { maxBall: 30, multiplier: 2, key: "quick" },
  { maxBall: 35, multiplier: 1, key: "line" },
  { maxBall: 40, multiplier: 0.5, key: "late" },
];

export type BingoCard = number[]; // 25 cells, row-major, centre 0 = free
export type BingoCardResult = {
  card: BingoCard;
  lineBall: number; // 0 when no line within the drawn balls
  multiplier: number;
  payout: number;
};
export type BingoSettled = {
  cards: BingoCardResult[];
  draws: number[];
  stakePerCard: number;
  totalStake: number;
  payout: number;
  net: number;
};

const LINES: number[][] = [
  ...Array.from({ length: 5 }, (_, r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c)),
  ...Array.from({ length: 5 }, (_, c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c)),
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

/** One standard 75-ball card, generated column by column. */
export function generateBingoCard(rng: () => number = Math.random): BingoCard {
  const columns: number[][] = [];
  for (let c = 0; c < 5; c++) {
    const pool = Array.from({ length: 15 }, (_, i) => c * 15 + i + 1);
    const picked: number[] = [];
    for (let i = 0; i < 5; i++) {
      const index = Math.floor(rng() * pool.length);
      picked.push(pool.splice(index, 1)[0]);
    }
    columns.push(picked);
  }
  const card: BingoCard = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) card.push(r === 2 && c === 2 ? 0 : columns[c][r]);
  }
  return card;
}

export function shuffledBalls(rng: () => number = Math.random) {
  const balls = Array.from({ length: 75 }, (_, i) => i + 1);
  for (let i = balls.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [balls[i], balls[j]] = [balls[j], balls[i]];
  }
  return balls;
}

/** Ball count when the first line completes, or 0 if it does not within `draws`. */
export function bingoFirstLine(card: BingoCard, draws: number[]) {
  const position = new Map<number, number>();
  draws.forEach((ball, index) => position.set(ball, index + 1));
  let best = Number.POSITIVE_INFINITY;
  for (const line of LINES) {
    let completeAt = 0;
    for (const cell of line) {
      const value = card[cell];
      if (value === 0) continue; // free centre
      const at = position.get(value);
      if (at === undefined) {
        completeAt = Number.POSITIVE_INFINITY;
        break;
      }
      completeAt = Math.max(completeAt, at);
    }
    best = Math.min(best, completeAt);
  }
  return Number.isFinite(best) ? best : 0;
}

export function bingoMultiplier(lineBall: number, paytable: readonly BingoPaytableRow[] = BINGO_PAYTABLE) {
  if (lineBall <= 0) return 0;
  const row = paytable.find((entry) => lineBall <= entry.maxBall);
  return row?.multiplier ?? 0;
}

export function settleBingo(
  cards: BingoCard[],
  draws: number[],
  stakePerCard: number,
  paytable: readonly BingoPaytableRow[] = BINGO_PAYTABLE,
): BingoSettled {
  const results = cards.map((card) => {
    const lineBall = bingoFirstLine(card, draws);
    const multiplier = bingoMultiplier(lineBall, paytable);
    // Integer/one-decimal multipliers use the same floor rule as the server ledger.
    return { card, lineBall, multiplier, payout: Math.floor(stakePerCard * multiplier + 1e-9) };
  });
  const payout = results.reduce((sum, result) => sum + result.payout, 0);
  const totalStake = stakePerCard * cards.length;
  return {
    cards: results,
    draws,
    stakePerCard,
    totalStake,
    payout,
    net: payout - totalStake,
  };
}

/** Every cell that has been called by the current reveal count. */
export function markedCells(card: BingoCard, draws: number[], revealCount: number) {
  const called = new Set(draws.slice(0, revealCount));
  return card.map((value) => value === 0 || called.has(value));
}

export function winningLineCells(card: BingoCard, draws: number[], lineBall: number) {
  if (lineBall <= 0) return new Set<number>();
  const called = new Set(draws.slice(0, lineBall));
  const line = LINES.find((cells) => cells.every((cell) => card[cell] === 0 || called.has(card[cell])));
  return new Set(line ?? []);
}