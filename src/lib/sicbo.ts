/** Sic Bo: three-dice board, shared bet keys and demo-only settlement. */

export type SicBoBetType =
  | "small" | "big" | "total" | "any_triple" | "triple" | "double" | "combo" | "single";

export type SicBoBet = {
  type: SicBoBetType;
  value?: string;
  points: number;
};

export type SettledSicBoBet = SicBoBet & {
  multiplier: number;
  won: boolean;
  payout: number;
};

/** Total return (stake included) for a specific three-dice sum. */
export const TOTAL_RETURN: Record<number, number> = {
  4: 61, 5: 31, 6: 18, 7: 13, 8: 9, 9: 7, 10: 7,
  11: 7, 12: 7, 13: 9, 14: 13, 15: 18, 16: 31, 17: 61,
};

export type SicBoPayouts = {
  smallBig: number;
  total4_17: number;
  total5_16: number;
  total6_15: number;
  total7_14: number;
  total8_13: number;
  total9_12: number;
  anyTriple: number;
  triple: number;
  double: number;
  combo: number;
  single1: number;
  single2: number;
  single3: number;
};

export const DEFAULT_SICBO_PAYOUTS: SicBoPayouts = {
  smallBig: 2,
  total4_17: 61,
  total5_16: 31,
  total6_15: 18,
  total7_14: 13,
  total8_13: 9,
  total9_12: 7,
  anyTriple: 31,
  triple: 181,
  double: 11,
  combo: 6,
  single1: 2,
  single2: 3,
  single3: 4,
};

function totalPayout(sum: number, p: SicBoPayouts): number {
  if (sum === 4 || sum === 17) return p.total4_17;
  if (sum === 5 || sum === 16) return p.total5_16;
  if (sum === 6 || sum === 15) return p.total6_15;
  if (sum === 7 || sum === 14) return p.total7_14;
  if (sum === 8 || sum === 13) return p.total8_13;
  if (sum >= 9 && sum <= 12) return p.total9_12;
  return 0;
}

export function betKey(bet: Pick<SicBoBet, "type" | "value">): string {
  return bet.value ? `${bet.type}:${bet.value}` : bet.type;
}

export function parseBetKey(key: string): Pick<SicBoBet, "type" | "value"> {
  const index = key.indexOf(":");
  if (index < 0) return { type: key as SicBoBetType };
  return { type: key.slice(0, index) as SicBoBetType, value: key.slice(index + 1) };
}

export function diceSum(dice: number[]): number {
  return dice.reduce((sum, n) => sum + n, 0);
}

/** Settle one bet. Used only by the local demo wallet — real rounds settle in PostgreSQL. */
export function settleSicBoBet(
  bet: SicBoBet,
  dice: number[],
  payouts: SicBoPayouts = DEFAULT_SICBO_PAYOUTS,
): SettledSicBoBet {
  const sum = diceSum(dice);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const n of dice) counts[n] += 1;
  const triple = counts.some((count) => count === 3);
  let multiplier = 0;
  let won = false;

  switch (bet.type) {
    case "small":
      won = !triple && sum >= 4 && sum <= 10;
      multiplier = won ? payouts.smallBig : 0;
      break;
    case "big":
      won = !triple && sum >= 11 && sum <= 17;
      multiplier = won ? payouts.smallBig : 0;
      break;
    case "total":
      won = sum === Number(bet.value);
      multiplier = won ? totalPayout(sum, payouts) : 0;
      break;
    case "any_triple":
      won = triple;
      multiplier = won ? payouts.anyTriple : 0;
      break;
    case "triple":
      won = triple && counts[Number(bet.value)] === 3;
      multiplier = won ? payouts.triple : 0;
      break;
    case "double":
      won = counts[Number(bet.value)] >= 2;
      multiplier = won ? payouts.double : 0;
      break;
    case "combo": {
      const [a, b] = String(bet.value).split("-").map(Number);
      won = a !== b && counts[a] > 0 && counts[b] > 0;
      multiplier = won ? payouts.combo : 0;
      break;
    }
    case "single": {
      const hits = counts[Number(bet.value)] ?? 0;
      won = hits > 0;
      multiplier = won
        ? hits === 1
          ? payouts.single1
          : hits === 2
            ? payouts.single2
            : payouts.single3
        : 0;
      break;
    }
  }

  return { ...bet, multiplier, won, payout: won ? bet.points * multiplier : 0 };
}

export function settleSicBo(
  bets: SicBoBet[],
  dice: number[],
  payouts: SicBoPayouts = DEFAULT_SICBO_PAYOUTS,
) {
  const settled = bets.map((bet) => settleSicBoBet(bet, dice, payouts));
  const stake = bets.reduce((sum, bet) => sum + bet.points, 0);
  const payout = settled.reduce((sum, bet) => sum + bet.payout, 0);
  return { settled, stake, payout, net: payout - stake, won: payout > stake };
}