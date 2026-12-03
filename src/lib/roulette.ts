/** European single-zero roulette: shared board geometry and demo-only settlement. */

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23,
  10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export type RouletteBetType =
  | "straight" | "red" | "black" | "odd" | "even" | "low" | "high"
  | "dozen1" | "dozen2" | "dozen3" | "column1" | "column2" | "column3";

export type RouletteBet = {
  type: RouletteBetType;
  value?: string;
  points: number;
};

export type SettledRouletteBet = RouletteBet & {
  multiplier: number;
  won: boolean;
  payout: number;
};

export function numberColor(n: number): "green" | "red" | "black" {
  if (n === 0) return "green";
  return RED_NUMBERS.has(n) ? "red" : "black";
}

export function betKey(bet: Pick<RouletteBet, "type" | "value">): string {
  return bet.type === "straight" ? `straight:${bet.value}` : bet.type;
}

export function parseBetKey(key: string): Pick<RouletteBet, "type" | "value"> {
  if (key.startsWith("straight:")) return { type: "straight", value: key.slice(9) };
  return { type: key as RouletteBetType };
}

export type RoulettePayouts = {
  /** Total return (stake included) for a straight-up number. */
  straight: number;
  /** Total return for dozens and columns. */
  dozen: number;
  /** Total return for red/black, odd/even and low/high. */
  even: number;
};

export const DEFAULT_ROULETTE_PAYOUTS: RoulettePayouts = { straight: 36, dozen: 3, even: 2 };

export function multiplierFor(type: RouletteBetType, payouts: RoulettePayouts = DEFAULT_ROULETTE_PAYOUTS): number {
  if (type === "straight") return payouts.straight;
  if (type.startsWith("dozen") || type.startsWith("column")) return payouts.dozen;
  return payouts.even;
}

/** Settle one bet. Used only by the local demo wallet — real rounds settle in PostgreSQL. */
export function settleRouletteBet(
  bet: RouletteBet,
  result: number,
  payouts: RoulettePayouts = DEFAULT_ROULETTE_PAYOUTS,
): SettledRouletteBet {
  const color = numberColor(result);
  const parity = result === 0 ? "zero" : result % 2 === 0 ? "even" : "odd";
  const range = result === 0 ? "zero" : result <= 18 ? "low" : "high";
  const dozen = result >= 1 && result <= 12 ? "dozen1" : result >= 13 && result <= 24 ? "dozen2" : result >= 25 ? "dozen3" : "zero";
  const column = result === 0 ? "zero" : `column${((result - 1) % 3) + 1}`;

  let won = false;
  switch (bet.type) {
    case "straight": won = Number(bet.value) === result; break;
    case "red": won = color === "red"; break;
    case "black": won = color === "black"; break;
    case "odd": won = parity === "odd"; break;
    case "even": won = parity === "even"; break;
    case "low": won = range === "low"; break;
    case "high": won = range === "high"; break;
    case "dozen1": case "dozen2": case "dozen3": won = dozen === bet.type; break;
    case "column1": case "column2": case "column3": won = column === bet.type; break;
  }
  const multiplier = multiplierFor(bet.type, payouts);
  return { ...bet, multiplier, won, payout: won ? bet.points * multiplier : 0 };
}

export function settleRoulette(
  bets: RouletteBet[],
  result: number,
  payouts: RoulettePayouts = DEFAULT_ROULETTE_PAYOUTS,
) {
  const settled = bets.map((bet) => settleRouletteBet(bet, result, payouts));
  const stake = bets.reduce((sum, bet) => sum + bet.points, 0);
  const payout = settled.reduce((sum, bet) => sum + bet.payout, 0);
  return { settled, stake, payout, net: payout - stake, won: payout > stake };
}