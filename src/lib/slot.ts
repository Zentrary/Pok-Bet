/**
 * "มังกรทองคำ" (Golden Dragon) slot — display metadata only.
 *
 * The maths lives in Postgres (see supabase/migrations/20261202001800_round78_slot_cascade.sql).
 * Nothing here decides an outcome: the browser draws the paytable, the ladder and the labels.
 *
 * Systems, matching what a modern provider cabinet ships:
 *   * 5×3, 20 fixed paylines, left-to-right
 *   * cascading reels — winners are removed, the rest drop, the grid is re-checked
 *   * multiplier ladder per chain: base ×1→×5, free spins ×2→×20 and it carries across spins
 *   * gold-framed symbols on reels 2–4 turn into wilds after they win (they stay, the win pays)
 *   * 3+ scatters → 10 free spins, +2 per extra scatter, retrigger +2 per extra scatter (cap 40)
 *   * buy the feature for 28× stake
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
  { code: "coin", image: "/slot/coin.webp", th: "เหรียญทอง", en: "Gold coin", pays: [0.167, 0.424, 1.257], tier: "low" },
  { code: "lantern", image: "/slot/lantern.webp", th: "โคมแดง", en: "Lantern", pays: [0.167, 0.424, 1.257], tier: "low" },
  { code: "fan", image: "/slot/fan.webp", th: "พัดหยก", en: "Jade fan", pays: [0.209, 0.505, 1.676], tier: "low" },
  { code: "cracker", image: "/slot/cracker.webp", th: "ประทัด", en: "Firecracker", pays: [0.252, 0.667, 2.096], tier: "low" },
  { code: "ingot", image: "/slot/ingot.webp", th: "ทองแท่ง", en: "Gold ingot", pays: [0.338, 0.838, 2.51], tier: "mid" },
  { code: "koi", image: "/slot/koi.webp", th: "ปลาโกย", en: "Koi", pays: [0.505, 1.257, 4.182], tier: "mid" },
  { code: "pagoda", image: "/slot/pagoda.webp", th: "เจดีย์", en: "Pagoda", pays: [0.838, 2.51, 8.374], tier: "mid" },
  { code: "dragon", image: "/slot/dragon.webp", th: "มังกรเขียว", en: "Dragon", pays: [1.257, 4.182, 16.738], tier: "high" },
  { code: "emperor", image: "/slot/emperor.webp", th: "มังกรจักรพรรดิ", en: "Emperor dragon", pays: [2.51, 8.374, 41.85], tier: "high" },
  { code: "wild", image: "/slot/wild.webp", th: "ไวลด์ทอง", en: "Golden wild", pays: [1.676, 6.697, 33.486], tier: "special" },
  { code: "gong", image: "/slot/gong.webp", th: "ฆ้องโชค", en: "Fortune gong", pays: [1.676, 8.374, 41.85], tier: "special" },
];

export const SLOT_BY_CODE: Record<string, SlotSymbol> = Object.fromEntries(
  SLOT_SYMBOLS.map((s) => [s.code, s]),
);

export const SLOT_META = {
  slug: "dragon-slot",
  game: "dragon-gold",
  nameTh: "มังกรทองคำ",
  nameEn: "Golden Dragon",
  rtp: 96.1,
  maxWinX: 5000,
  lines: 20,
  /** cascade ladder: base 1→5, free spins 2→20 and it carries between spins */
  ladder: { baseStart: 1, baseCap: 5, fsStart: 2, fsCap: 20 },
  /** gold-frame chance per symbol on reels 2, 3, 4 */
  frameChance: 0.12,
  buyCostX: 28,
  minStake: 10,
  maxStake: 5000,
  stakes: [10, 50, 100, 500, 1000],
  tiers: [
    { at: 100, th: "ชนะมหึมา", en: "EPIC WIN", accent: "#f472b6" },
    { at: 50, th: "ชนะใหญ่สุด", en: "MEGA WIN", accent: "#a78bfa" },
    { at: 20, th: "ชนะใหญ่", en: "BIG WIN", accent: "#f5c24b" },
  ],
} as const;

export type SlotLineHit = { line: number; symbol: string; count: number; win: number };

export type SlotStep = { grid: string[]; win: number; lines: SlotLineHit[]; mult: number };

export type SlotBaseResult = {
  steps: SlotStep[];
  win: number;
  scatter: number;
  cascades?: number;
  transformed?: number;
};

export type SlotFreeSpin = {
  grid: string[];
  steps: SlotStep[];
  win: number;
  mult: number;
  end_mult?: number;
  scatter: number;
  cascades?: number;
  transformed?: number;
};

export type SlotSpinResult = {
  ok: true;
  game: "slot";
  slug: string;
  stake: number;
  cost: number;
  buy: boolean;
  base_grid: string[];
  base: SlotBaseResult;
  free_spins: SlotFreeSpin[];
  fs_multiplier: number;
  ladder?: { base_start: number; base_cap: number; fs_start: number; fs_cap: number };
  total_win: number;
  won: boolean;
  balance?: number;
  replayed?: boolean;
};

/** grid is reel-major; cells may carry a trailing `*` meaning "gold framed" */
export function cellAt(grid: string[], reel: number, row: number) {
  return grid[reel * 3 + row] ?? "coin";
}
export const symOf = (cell: string) => (cell.endsWith("*") ? cell.slice(0, -1) : cell);
export const isFramed = (cell: string) => cell.endsWith("*");

/** must match public.tcg_slot_lines() in Postgres */
export const SLOT_LINES = [
  "11111", "22222", "33333", "12121", "32323", "21212", "23232", "11211", "33233", "22122",
  "12221", "21312", "12321", "31313", "13131", "21112", "23332", "12221", "32223", "21232",
];

/** Which cells a win covers, as `reel-row` keys — used for the highlight and the line trace. */
export function lineCells(hit: SlotLineHit): string[] {
  const pattern = SLOT_LINES[hit.line - 1] ?? "11111";
  const out: string[] = [];
  for (let r = 0; r < Math.min(hit.count, 5); r++) out.push(`${r}-${Number(pattern[r] ?? "1") - 1}`);
  return out;
}
