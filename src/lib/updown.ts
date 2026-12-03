/** Seven Up Seven Down: two dice, three outcomes, shared rules for demo and server parity. */

export type UpDownBetType = "down" | "seven" | "up";

export type UpDownBet = {
  type: UpDownBetType;
  points: number;
};

export type SettledUpDownBet = UpDownBet & {
  /** Total return multiplier, including the winning stake (2.3× / 5.7×). */
  multiplier: number;
  won: boolean;
  payout: number;
};

/**
 * Payouts are expressed in tenths so both the browser and PostgreSQL settle exact integers:
 * down/up return 23/10 of the stake, seven returns 57/10. Stakes use 10-point units.
 * Expected return: down/up 2.3 × 15/36 = 95.83%, seven 5.7 × 6/36 = 95.00%.
 */
export const UPDOWN_RETURN_TENTHS: Record<UpDownBetType, number> = {
  down: 23,
  seven: 57,
  up: 23,
};

export const UPDOWN_STAKE_UNIT = 10;

export type UpDownPayouts = {
  down: number;
  seven: number;
  up: number;
};

export const DEFAULT_UPDOWN_PAYOUTS: UpDownPayouts = { down: 2.3, seven: 5.7, up: 2.3 };

export type UpDownOutcome = "down" | "seven" | "up";

export function outcomeForSum(sum: number): UpDownOutcome {
  if (sum === 7) return "seven";
  return sum < 7 ? "down" : "up";
}

export function diceSum(dice: number[]): number {
  return dice.reduce((sum, n) => sum + n, 0);
}

/** Demo-only settlement; real rounds use the matching PostgreSQL implementation. */
export function settleUpDownBet(
  bet: UpDownBet,
  dice: number[],
  payouts: UpDownPayouts = DEFAULT_UPDOWN_PAYOUTS,
): SettledUpDownBet {
  const outcome = outcomeForSum(diceSum(dice));
  const won = bet.type === outcome;
  const multiplier = won ? payouts[bet.type] : 0;
  return {
    ...bet,
    multiplier,
    won,
    // Decimal odds such as 2.3 are binary floats; nudge the exact integer cases
    // (100 × 2.3 = 230) back onto the same value as PostgreSQL numeric math.
    payout: won ? Math.floor(bet.points * multiplier + 1e-9) : 0,
  };
}

export function settleUpDown(
  bets: UpDownBet[],
  dice: number[],
  payouts: UpDownPayouts = DEFAULT_UPDOWN_PAYOUTS,
) {
  const settled = bets.map((bet) => settleUpDownBet(bet, dice, payouts));
  const stake = bets.reduce((sum, bet) => sum + bet.points, 0);
  const payout = settled.reduce((sum, bet) => sum + bet.payout, 0);
  return {
    settled,
    stake,
    payout,
    net: payout - stake,
    won: payout > stake,
    outcome: outcomeForSum(diceSum(dice)),
  };
}