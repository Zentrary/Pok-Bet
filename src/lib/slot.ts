/**
 * "มังกรทองคำ" (Golden Dragon) slot — display metadata only.
 *
 * The maths (weights, paylines, payouts, free spins) lives in Postgres: see
 * `supabase/migrations/20261202001500_round76_dragon_slot_math.sql`. Nothing here decides an
 * outcome — the numbers below are what the browser needs to draw the paytable and the labels.
 * If the server paytable is ever retuned, this file must be updated in the same commit
 * (tcg_slot_simulate() is the audit that proves which numbers are live).
 */
export type SlotSymbol = {
  code: string;
  image: string;
  th: string;
  en: string;
  /** multiplier of the stake for 3 / 4 / 5 on a line (scatter pays anywhere) */
  pays: [number, number, number];
  tier: "low" | "mid" | "high" | "special";
};

export const SLOT_SYMBOLS: SlotSymbol[] = [
  { code: "coin", image: "/slot/coin.webp", th: "เหรียญทอง", en: "Gold coin", pays: [0.35, 0.89, 2.64], tier: "low" },
  { code: "lantern", image: "/slot/lantern.webp", th: "โคมแดง", en: "Lantern", pays: [0.35, 0.89, 2.64], tier: "low" },
  { code: "fan", image: "/slot/fan.webp", th: "พัดหยก", en: "Jade fan", pays: [0.44, 1.06, 3.52], tier: "low" },
  { code: "cracker", image: "/slot/cracker.webp", th: "ประทัด", en: "Firecracker", pays: [0.53, 1.4, 4.4], tier: "low" },
  { code: "ingot", image: "/slot/ingot.webp", th: "ทองแท่ง", en: "Gold ingot", pays: [0.71, 1.76, 5.27], tier: "mid" },
  { code: "koi", image: "/slot/koi.webp", th: "ปลาโกย", en: "Koi", pays: [1.06, 2.64, 8.78], tier: "mid" },
  { code: "pagoda", image: "/slot/pagoda.webp", th: "เจดีย์", en: "Pagoda", pays: [1.76, 5.27, 17.58], tier: "mid" },
  { code: "dragon", image: "/slot/dragon.webp", th: "มังกรเขียว", en: "Dragon", pays: [2.64, 8.78, 35.14], tier: "high" },
  { code: "emperor", image: "/slot/emperor.webp", th: "มังกรจักรพรรดิ", en: "Emperor dragon", pays: [5.27, 17.58, 87.86], tier: "high" },
  { code: "wild", image: "/slot/wild.webp", th: "ไวลด์ทอง", en: "Golden wild", pays: [3.52, 14.06, 70.3], tier: "special" },
  { code: "gong", image: "/slot/gong.webp", th: "ฆ้องโชค", en: "Fortune gong", pays: [3.52, 17.58, 87.86], tier: "special" },
];

export const SLOT_BY_CODE: Record<string, SlotSymbol> = Object.fromEntries(
  SLOT_SYMBOLS.map((s) => [s.code, s]),
);

export const SLOT_META = {
  slug: "dragon-slot",
  nameTh: "มังกรทองคำ",
  nameEn: "Golden Dragon",
  rtp: 96.0,
  maxWinX: 5000,
  lines: 20,
  fsMultiplier: 3,
  buyCostX: 31,
  minStake: 10,
  maxStake: 5000,
  stakes: [10, 50, 100, 500, 1000],
};

export type SlotFreeSpin = {
  grid: string[];
  win: number;
  scatter: number;
  lines: { line: number; symbol: string; count: number; win: number }[];
};

export type SlotSpinResult = {
  ok: true;
  game: "slot";
  slug: string;
  stake: number;
  cost: number;
  buy: boolean;
  base_grid: string[];
  base: { win: number; scatter: number; lines: { line: number; symbol: string; count: number; win: number }[] };
  free_spins: SlotFreeSpin[];
  fs_multiplier: number;
  total_win: number;
  won: boolean;
  balance?: number;
  replayed?: boolean;
};

/** grid is reel-major: index r*3+c */
export function cellAt(grid: string[], reel: number, row: number) {
  return grid[reel * 3 + row] ?? "coin";
}
